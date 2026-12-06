"""Structured output contract used to validate generated quiz content."""

from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, model_validator


# Keep provider-facing JSON Schema to the portable subset accepted by both
# Gemini Developer API. Pydantic enforces the stricter limits
# after generation; SDK-generated schemas can contain unsupported keywords.
GEMINI_GENERATED_QUIZ_SCHEMA = {
    "type": "object",
    "properties": {
        "title": {"type": "string"},
        "questions": {
            "type": "array",
            "items": {
                "type": "object",
                "properties": {
                    "kind": {
                        "type": "string",
                        "enum": ["multiple_choice", "scenario"],
                    },
                    "prompt": {"type": "string"},
                    "explanation": {"type": "string"},
                    "concept": {"type": "string"},
                    "difficulty": {"type": "string"},
                    "source_excerpt": {"type": "string"},
                    "options": {"type": "array", "items": {"type": "string"}},
                    "correct_index": {"type": "integer"},
                },
                "required": [
                    "kind",
                    "prompt",
                    "explanation",
                    "concept",
                    "source_excerpt",
                    "options",
                    "correct_index",
                ],
            },
        },
    },
    "required": ["title", "questions"],
}


class GeneratedQuestion(BaseModel):
    # The provider schema above intentionally stays portable; Pydantic applies
    # these strict constraints to the returned JSON.
    model_config = ConfigDict(str_strip_whitespace=True)

    kind: Literal["multiple_choice", "scenario"]
    prompt: str = Field(min_length=5, max_length=1500)
    explanation: str = Field(min_length=5, max_length=3000)
    concept: str = Field(min_length=1, max_length=200)
    difficulty: str | None = Field(default=None, max_length=50)
    source_excerpt: str = Field(min_length=10, max_length=500)
    options: list[str] = Field(min_length=2, max_length=6)
    correct_index: int = Field(ge=0)

    @model_validator(mode="before")
    @classmethod
    def reject_unknown_fields(cls, value):
        allowed = {
            "kind",
            "prompt",
            "explanation",
            "concept",
            "difficulty",
            "source_excerpt",
            "options",
            "correct_index",
        }
        if isinstance(value, dict) and (extra := value.keys() - allowed):
            raise ValueError(f"unexpected question fields: {', '.join(sorted(extra))}")
        return value

    @model_validator(mode="after")
    def validate_answer_options(self):
        if self.correct_index >= len(self.options):
            raise ValueError("correct_index must identify one of the options")
        if any(not option.strip() or len(option) > 500 for option in self.options):
            raise ValueError("each option must contain 1 to 500 characters")
        if len({option.strip().casefold() for option in self.options}) != len(self.options):
            raise ValueError("answer options must be unique")
        return self


class GeneratedQuiz(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)

    title: str = Field(min_length=2, max_length=200)
    questions: list[GeneratedQuestion] = Field(min_length=1, max_length=20)

    @model_validator(mode="before")
    @classmethod
    def reject_unknown_fields(cls, value):
        allowed = {"title", "questions"}
        if isinstance(value, dict) and (extra := value.keys() - allowed):
            raise ValueError(f"unexpected quiz fields: {', '.join(sorted(extra))}")
        return value


GEMINI_TOPIC_EXPLANATION_SCHEMA = {
    "type": "object",
    "properties": {
        "explanation": {"type": "string"},
        "analogy": {"type": "string"},
        "example": {"type": "string"},
        "key_takeaways": {"type": "array", "items": {"type": "string"}},
    },
    "required": ["explanation", "analogy", "example", "key_takeaways"],
}


class TopicExplanationRequest(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)

    focus: str | None = Field(default=None, min_length=1, max_length=500)


class GeneratedTopicExplanation(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True, extra="forbid")

    explanation: str = Field(min_length=20, max_length=3000)
    analogy: str = Field(min_length=10, max_length=1500)
    example: str = Field(min_length=10, max_length=2000)
    key_takeaways: list[str] = Field(min_length=2, max_length=5)

    @model_validator(mode="after")
    def validate_takeaways(self):
        if any(not item.strip() or len(item) > 300 for item in self.key_takeaways):
            raise ValueError("each key takeaway must contain 1 to 300 characters")
        return self
