"""Persisted use case for generating plain-language topic explanations."""

import asyncio
from datetime import datetime, timezone
from collections.abc import Callable

from fastapi import HTTPException
from sqlalchemy import select
from sqlalchemy.orm import Session

from app import models as m
from app.agents.topic_explainer import InsufficientTopicSource, explain_topic
from app.core.config import settings


AGENT_NAME = "Cloudpath plain-language topic explainer"


async def explain_topic_for_page(
    db: Session,
    topic_id: str,
    focus: str | None = None,
    on_delta: Callable[[str], None] | None = None,
):
    if not settings.ai_generation_enabled:
        raise HTTPException(503, "AI generation is disabled")
    topic = db.get(m.Topic, topic_id)
    if topic is None:
        raise HTTPException(404, "Topic not found")

    blog = db.scalar(
        select(m.BlogPost)
        .where(m.BlogPost.topic_id == topic_id, m.BlogPost.status == "published")
        .order_by(m.BlogPost.published_at.desc())
    )
    blog_version = None
    if blog is not None:
        blog_version = db.scalar(
            select(m.BlogPostVersion).where(
                m.BlogPostVersion.blog_post_id == blog.id,
                m.BlogPostVersion.version == blog.version,
            )
        )
        if blog_version is None:
            blog_version = m.BlogPostVersion(
                blog_post_id=blog.id,
                version=blog.version,
                body=blog.body,
            )
            db.add(blog_version)
            db.flush()

    terms = db.scalars(
        select(m.TopicTerm.term)
        .where(m.TopicTerm.topic_id == topic_id)
        .order_by(m.TopicTerm.position)
    ).all()
    source = {
        "topic_id": topic.id,
        "title": topic.title,
        "summary": topic.summary,
        "example": topic.example,
        "simple_explanation": topic.simple_explanation,
        "simple_example": topic.simple_example,
        "terms": list(terms),
        "published_source": blog.body if blog is not None else None,
    }
    agent = db.scalar(select(m.AIAgent).where(m.AIAgent.name == AGENT_NAME))
    if agent is None:
        agent = m.AIAgent(
            name=AGENT_NAME,
            purpose="Explain the current lesson topic in clear beginner-friendly English.",
            provider="google_gemini",
            model_id=settings.gemini_model_id,
            instructions=(
                "Use the topic's curated fields and latest published source as grounding. "
                "Write simply, give an everyday analogy and a practical example, and do not invent facts."
            ),
            is_active=True,
        )
        db.add(agent)
        db.flush()
    else:
        agent.model_id = settings.gemini_model_id
        agent.instructions = (
            "Use the topic's curated fields and latest published source as grounding. "
            "Write simply, give an everyday analogy and a practical example, and do not invent facts."
        )
        agent.is_active = True

    run = m.AIGenerationRun(
        agent_id=agent.id,
        topic_id=topic_id,
        blog_post_version_id=blog_version.id if blog_version is not None else None,
        model_id=settings.gemini_model_id,
        run_type="topic_explanation",
        input_snapshot={"topic": source, "focus": focus},
        status="running",
    )
    db.add(run)
    db.commit()

    try:
        if on_delta is None:
            generated = await explain_topic(source, focus, settings.gemini_model_id)
        else:
            generated = await explain_topic(
                source, focus, settings.gemini_model_id, on_delta=on_delta
            )
        output = generated.model_dump()
        run.output_snapshot = output
        run.status = "succeeded"
        run.finished_at = datetime.now(timezone.utc)
        db.commit()
        return {
            "run_id": run.id,
            "topic_id": topic_id,
            "status": "succeeded",
            **output,
        }
    except asyncio.CancelledError:
        db.rollback()
        cancelled_run = db.get(m.AIGenerationRun, run.id)
        if cancelled_run is not None:
            cancelled_run.status = "failed"
            cancelled_run.error_message = "Client disconnected before the explanation completed."
            cancelled_run.finished_at = datetime.now(timezone.utc)
            db.commit()
        raise
    except InsufficientTopicSource as exc:
        run.status = "insufficient_source"
        run.error_message = str(exc)
        run.finished_at = datetime.now(timezone.utc)
        db.commit()
        raise HTTPException(422, str(exc)) from exc
    except Exception as exc:
        db.rollback()
        failed_run = db.get(m.AIGenerationRun, run.id)
        if failed_run is not None:
            failed_run.status = "failed"
            failed_run.error_message = f"{type(exc).__name__}: {exc}"[:1000]
            failed_run.finished_at = datetime.now(timezone.utc)
            db.commit()
        raise HTTPException(502, "Topic explanation generation failed; see generation run") from exc
