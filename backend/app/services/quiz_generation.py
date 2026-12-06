"""Database-backed use case for generating grounded topic quizzes."""
from datetime import datetime, timezone
from fastapi import HTTPException
from fastapi.responses import JSONResponse
from sqlalchemy import select
from sqlalchemy.orm import Session
from app import models as m
from app.core.config import settings
from app.agents.grounded_quiz import InsufficientSource, generate_from_blog
from app.schemas.responses import AIInsufficientSourceResponse
from app.services.ai_usage import reserve_usage, settle_usage
from app.models.learners import Learner


async def generate_quiz_for_topic(db: Session, topic_id: str, learner: Learner):
    if not settings.ai_generation_enabled:
        raise HTTPException(503, "AI generation is disabled")
    topic = db.get(m.Topic, topic_id)
    if not topic:
        raise HTTPException(404, "Topic not found")
    blog = db.scalar(
        select(m.BlogPost)
        .where(m.BlogPost.topic_id == topic_id, m.BlogPost.status == "published")
        .order_by(m.BlogPost.published_at.desc())
    )
    if not blog:
        run = m.AIGenerationRun(
            topic_id=topic_id,
            model_id=settings.gemini_model_id,
            run_type="quiz",
            input_snapshot={"reason": "no_published_source"},
            status="insufficient_source",
            error_message="No published blog source exists.",
            finished_at=datetime.now(timezone.utc),
        )
        db.add(run)
        db.commit()
        error_response = AIInsufficientSourceResponse(
            status="insufficient_source",
            run_id=run.id,
            message="No published blog source exists for this topic.",
        )
        return JSONResponse(status_code=422, content=error_response.model_dump(mode="json"))
    estimated_tokens = max(2500, (len(blog.body) + 3) // 4 + 2500)
    event = reserve_usage(
        db, learner, "quiz_generation", estimated_tokens,
        required_tokens=estimated_tokens,
    )
    version = db.scalar(
        select(m.BlogPostVersion).where(
            m.BlogPostVersion.blog_post_id == blog.id,
            m.BlogPostVersion.version == blog.version,
        )
    )
    if version is None:
        version = m.BlogPostVersion(
            blog_post_id=blog.id, version=blog.version, body=blog.body
        )
        db.add(version)
        db.flush()
    agent = db.scalar(
        select(m.AIAgent).where(m.AIAgent.name == "Cloudpath grounded quiz generator")
    )
    if agent is None:
        agent = m.AIAgent(
            name="Cloudpath grounded quiz generator",
            purpose="Generate quiz questions grounded only in a published topic blog.",
            provider="google_gemini",
            model_id=settings.gemini_model_id,
            instructions="Use only the supplied published blog source and topic metadata; do not use external knowledge.",
            is_active=True,
        )
        db.add(agent)
        db.flush()
    else:
        agent.model_id = settings.gemini_model_id
    run = m.AIGenerationRun(
        agent_id=agent.id,
        topic_id=topic_id,
        blog_post_version_id=version.id,
        model_id=settings.gemini_model_id,
        run_type="quiz",
        input_snapshot={
            "blog_id": str(blog.id),
            "version": blog.version,
            "body": blog.body,
        },
        status="running",
    )
    db.add(run)
    db.commit()
    try:
        provider_usage = {"input": 0, "output": 0}
        generated = await generate_from_blog(
            version.body,
            {"id": topic.id, "title": topic.title, "summary": topic.summary},
            settings.gemini_model_id,
            on_usage=lambda input_count, output_count: provider_usage.update(input=input_count, output=output_count),
        )
        quiz = m.Quiz(
            topic_id=topic_id,
            generation_run_id=run.id,
            title=generated.title,
            status="draft",
            version=1,
        )
        db.add(quiz)
        db.flush()
        for pos, q in enumerate(generated.questions):
            question = m.Question(
                quiz_id=quiz.id,
                topic_id=topic_id,
                generation_run_id=run.id,
                kind=q.kind,
                prompt=q.prompt,
                explanation=q.explanation,
                concept=q.concept,
                difficulty=q.difficulty,
                source_excerpt=q.source_excerpt,
                status="draft",
                position=pos,
            )
            db.add(question)
            db.flush()
            for i, text in enumerate(q.options):
                db.add(
                    m.QuestionOption(
                        question_id=question.id,
                        option_text=text,
                        position=i,
                        is_correct=(i == q.correct_index),
                    )
                )
        run.status = "succeeded"
        run.output_snapshot = generated.model_dump()
        run.finished_at = datetime.now(timezone.utc)
        db.commit()
        output_chars = len(generated.model_dump_json())
        settle_usage(db, event, provider_usage["input"] or (len(version.body) + 3) // 4, provider_usage["output"] or (output_chars + 3) // 4, settings.gemini_model_id, True)
        return {
            "run_id": str(run.id),
            "quiz_id": str(quiz.id),
            "status": "succeeded",
            "title": generated.title,
            "questions_count": len(generated.questions),
        }
    except InsufficientSource as exc:
        settle_usage(db, event, 0, 0, settings.gemini_model_id, False)
        run.status = "insufficient_source"
        run.error_message = str(exc)
        run.finished_at = datetime.now(timezone.utc)
        db.commit()
        return {"run_id": str(run.id), "status": run.status, "message": str(exc)}
    except Exception as exc:
        settle_usage(db, event, 0, 0, settings.gemini_model_id, False)
        run.status = "failed"
        run.error_message = f"{type(exc).__name__}: {exc}"[:1000]
        run.finished_at = datetime.now(timezone.utc)
        db.commit()
        raise HTTPException(502, "Gemini quiz generation failed; see generation run")
