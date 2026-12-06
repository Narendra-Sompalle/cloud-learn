"""Gemini ADK agent for quizzes grounded in published source text."""

import asyncio
import json
import os
import unicodedata
from collections.abc import Callable

from pydantic import ValidationError

from app.core.config import settings
from app.schemas.ai import GEMINI_GENERATED_QUIZ_SCHEMA, GeneratedQuiz


class InsufficientSource(Exception):
    """Raised when the published source cannot support a quiz."""


async def generate_from_blog(
    source: str, topic: dict, model_id: str | None = None,
    on_usage: Callable[[int, int], None] | None = None,
) -> GeneratedQuiz:
    if len(source.strip()) < 300:
        raise InsufficientSource("Published blog source is too short for a grounded quiz.")
    if not settings.google_api_key:
        raise RuntimeError("Set GOOGLE_API_KEY to enable Gemini quiz generation.")

    # Use Gemini Developer API credentials only; Vertex AI is not configured here.
    os.environ["GOOGLE_API_KEY"] = settings.google_api_key
    os.environ["GOOGLE_GENAI_USE_VERTEXAI"] = "false"

    from google.adk.agents import LlmAgent
    from google.adk.runners import Runner
    from google.adk.sessions import InMemorySessionService
    from google.genai import types

    instruction = (
        "Create a quiz using ONLY the supplied published Markdown source and topic metadata. "
        "Return JSON matching the schema. Each question must include kind, prompt, explanation, "
        "concept, difficulty, source_excerpt, options, and correct_index. Use no outside knowledge. "
        "For source_excerpt, copy one complete sentence exactly from the supplied source, "
        "including its words and punctuation. Do not paraphrase, shorten, or add quotation marks."
    )
    agent = LlmAgent(
        name="cloudpath_grounded_quiz",
        model=model_id or settings.gemini_model_id,
        instruction=instruction,
        output_schema=GEMINI_GENERATED_QUIZ_SCHEMA,
        output_key="quiz",
    )
    sessions = InMemorySessionService()
    await sessions.create_session(
        app_name="cloudpath", user_id="anonymous-run", session_id="run"
    )
    runner = Runner(agent=agent, app_name="cloudpath", session_service=sessions)
    prompt = json.dumps(
        {"topic": topic, "published_source_markdown": source}, ensure_ascii=False
    )

    async def collect_result() -> str | None:
        result = None
        async for event in runner.run_async(
            user_id="anonymous-run",
            session_id="run",
            new_message=types.Content(
                role="user", parts=[types.Part(text=prompt)]
            ),
        ):
            usage = getattr(event, "usage_metadata", None)
            if usage is not None and on_usage is not None:
                input_count = getattr(usage, "prompt_token_count", 0) or 0
                output_count = getattr(usage, "candidates_token_count", 0) or 0
                on_usage(input_count, output_count)
            if event.is_final_response() and event.content:
                result = "".join(part.text or "" for part in event.content.parts)
        return result

    result = await asyncio.wait_for(
        collect_result(), timeout=settings.ai_timeout_seconds
    )
    if not result:
        raise ValueError("Gemini did not return a quiz.")

    try:
        parsed = GeneratedQuiz.model_validate_json(result)
        normalized_source = " ".join(
            unicodedata.normalize("NFKC", source).split()
        )
        for question in parsed.questions:
            normalized_excerpt = " ".join(
                unicodedata.normalize("NFKC", question.source_excerpt).split()
            )
            if normalized_excerpt not in normalized_source:
                raise ValueError(
                    "source excerpt is not present verbatim in the supplied blog: "
                    f"{question.source_excerpt[:160]!r}"
                )
        return parsed
    except (ValidationError, ValueError) as exc:
        raise ValueError(f"Gemini output failed grounded quiz validation: {exc}") from exc
