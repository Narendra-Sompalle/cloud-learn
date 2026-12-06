"""Request/response contracts for atomic certificate onboarding."""
from typing import Literal
from uuid import UUID

from pydantic import Field, HttpUrl, field_validator, model_validator

from app.schemas.common import RequestModel


class OnboardCertificateFields(RequestModel):
    provider_id: str = Field(min_length=1, max_length=50)
    name: str = Field(min_length=1, max_length=250)
    code: str | None = Field(default=None, max_length=120)
    area: str = Field(min_length=1, max_length=200)
    level: str = Field(min_length=1, max_length=100)
    url: HttpUrl | None = None
    status: Literal["check_availability", "current", "retiring", "retired"] = "current"
    note: str | None = Field(default=None, max_length=2000)


class OnboardPdfSource(RequestModel):
    topic_title: str = Field(min_length=1, max_length=200)
    title: str = Field(min_length=1, max_length=250)
    slug: str = Field(min_length=1, max_length=180)
    file_part: str = Field(min_length=1, max_length=100)
    summary: str | None = Field(default=None, max_length=2000)
    duration_minutes: int = Field(default=60, gt=0, le=100000)
    example: str | None = Field(default=None, max_length=10000)
    simple_explanation: str | None = Field(default=None, max_length=10000)
    simple_example: str | None = Field(default=None, max_length=10000)


class OnboardLearningTopic(RequestModel):
    topic_id: str | None = Field(default=None, max_length=100)
    topic_title: str = Field(min_length=1, max_length=200)
    title: str = Field(min_length=1, max_length=250)
    slug: str = Field(min_length=1, max_length=180)
    file_part: str = Field(min_length=1, max_length=100)
    summary: str | None = Field(default=None, max_length=2000)
    duration_minutes: int = Field(default=60, gt=0, le=100000)
    example: str | None = Field(default=None, max_length=10000)
    simple_explanation: str | None = Field(default=None, max_length=10000)
    simple_example: str | None = Field(default=None, max_length=10000)


class OnboardQuizOption(RequestModel):
    text: str = Field(min_length=1, max_length=2000)
    is_correct: bool = False


class OnboardQuizQuestion(RequestModel):
    question_id: UUID | None = None
    topic_title: str = Field(min_length=1, max_length=200)
    # Omit quiz_id to have onboarding reuse the topic's only existing quiz or
    # create a quiz for a newly onboarded topic.
    quiz_id: UUID | None = None
    prompt: str = Field(min_length=1, max_length=10000)
    concept: str = Field(min_length=1, max_length=500)
    explanation: str = Field(min_length=1, max_length=10000)
    options: list[OnboardQuizOption] = Field(min_length=2, max_length=10)

    @model_validator(mode="after")
    def validate_options(self):
        if any(not option.text.strip() for option in self.options):
            raise ValueError("Options must not be empty")
        if sum(option.is_correct for option in self.options) != 1:
            raise ValueError("Exactly one option must be correct")
        if len({option.text.strip().casefold() for option in self.options}) != len(self.options):
            raise ValueError("Options must be unique")
        return self


class OnboardPracticeOption(RequestModel):
    id: str = Field(min_length=1, max_length=100)
    label: str = Field(min_length=1, max_length=2000)
    choice_label: str | None = Field(default=None, max_length=20)
    position: int = Field(ge=0, le=1000)


class OnboardPracticeQuestion(RequestModel):
    question_id: UUID | None = None
    question_type: Literal["single_choice", "multiple_select", "yes_no_statements", "dropdown", "drag_drop_match", "drag_drop_workflow", "image_choice", "hotspot"] = "single_choice"
    prompt: str = Field(default="", max_length=10000)
    question_html: str | None = Field(default=None, max_length=2000000)
    concept: str = Field(min_length=1, max_length=500)
    domain: str | None = Field(default=None, max_length=200)
    difficulty: Literal["easy", "medium", "hard"]
    options: list[OnboardPracticeOption] = Field(default_factory=list, max_length=100)
    answer_key: str | list[str] | dict = Field(min_length=1)
    content: dict = Field(default_factory=dict)
    instructions: str | None = Field(default=None, max_length=10000)
    note: str | None = Field(default=None, max_length=10000)
    explanation: str | None = Field(default=None, max_length=10000)
    # Accepted for old clients; full-exam questions are saved without a topic.
    topic_title: str | None = Field(default=None, max_length=200)
    source_page: int | None = Field(default=None, ge=1)
    source_question_number: int | None = Field(default=None, ge=1)

    @model_validator(mode="after")
    def validate_answer_key_and_options(self):
        if self.question_html:
            if not isinstance(self.answer_key, dict) or not self.answer_key:
                raise ValueError("HTML questions require a non-empty object answer_key")
            if not self.prompt and not self.question_html.strip():
                raise ValueError("Question HTML must not be empty")
            return self
        if any(not option.label.strip() for option in self.options):
            raise ValueError("Option labels must not be empty")
        if self.question_type == "yes_no_statements":
            statements = self.content.get("statements")
            responses = self.answer_key.get("responses") if isinstance(self.answer_key, dict) else None
            if not isinstance(statements, list) or not statements:
                raise ValueError("yes_no_statements questions need content.statements")
            statement_ids = [
                str(statement.get("id", "")).strip()
                for statement in statements
                if isinstance(statement, dict) and str(statement.get("text", "")).strip()
            ]
            if len(statement_ids) != len(statements) or not all(statement_ids) or len(set(statement_ids)) != len(statement_ids):
                raise ValueError("Each Yes/No statement needs unique ID and non-empty text")
            if not isinstance(responses, dict) or set(responses) != set(statement_ids):
                raise ValueError("answer_key.responses must contain an answer for every statement")
            if any(str(value).strip().lower() not in {"yes", "no"} for value in responses.values()):
                raise ValueError("Yes/No answers must be 'yes' or 'no'")
            return self
        if self.question_type == "dropdown":
            dropdowns = self.content.get("responses")
            responses = self.answer_key.get("responses") if isinstance(self.answer_key, dict) else None
            if not isinstance(dropdowns, list) or not dropdowns:
                raise ValueError("dropdown questions need content.responses")
            response_ids = []
            valid_values = {}
            for dropdown in dropdowns:
                if not isinstance(dropdown, dict) or not str(dropdown.get("id", "")).strip():
                    raise ValueError("Each dropdown needs a unique response ID")
                response_id = str(dropdown["id"]).strip()
                choices = dropdown.get("options")
                if not isinstance(choices, list) or not choices:
                    raise ValueError("Each dropdown needs at least one option")
                choice_ids = [str(choice.get("id", "")).strip() for choice in choices if isinstance(choice, dict)]
                if (len(choice_ids) != len(choices) or not all(choice_ids) or len(set(choice_ids)) != len(choice_ids)
                        or any(not str(choice.get("text", "")).strip() for choice in choices if isinstance(choice, dict))):
                    raise ValueError("Dropdown options need unique IDs and non-empty text")
                response_ids.append(response_id)
                valid_values[response_id] = set(choice_ids)
            if len(set(response_ids)) != len(response_ids):
                raise ValueError("Dropdown response IDs must be unique")
            if not isinstance(responses, dict) or set(responses) != set(response_ids):
                raise ValueError("answer_key.responses must contain an answer for every dropdown")
            if any(str(responses[key]) not in valid_values[key] for key in response_ids):
                raise ValueError("Dropdown answer keys must reference an available option")
            return self
        if self.question_type in {"hotspot", "drag_drop_match", "drag_drop_workflow"}:
            responses = self.answer_key.get("responses") if isinstance(self.answer_key, dict) else None
            matches = self.answer_key.get("matches") if isinstance(self.answer_key, dict) else None
            if responses is None and isinstance(matches, dict) and matches:
                responses = matches
            if not isinstance(responses, dict) or not responses or any(not str(key).strip() or not str(value).strip() for key, value in responses.items()):
                raise ValueError("Interactive questions need a complete answer_key.responses mapping")
            if self.question_type == "hotspot" and not (
                self.content.get("statements") or self.content.get("sentence_completion")
                or (self.content.get("image") and self.content.get("hotspots"))
            ):
                raise ValueError("Hotspot questions need statements, a sentence completion, or an image with hotspots")
            if self.question_type in {"drag_drop_match", "drag_drop_workflow"} and not (
                (self.content.get("items") or self.content.get("modules"))
                and (self.content.get("answer_areas") or self.content.get("workflow_nodes"))
            ):
                raise ValueError("Matching questions need items and answer areas")
            if self.question_type in {"drag_drop_match", "drag_drop_workflow"}:
                items = self.content.get("items", self.content.get("modules", []))
                areas = self.content.get("answer_areas", self.content.get("workflow_nodes", []))
                if self.question_type == "drag_drop_workflow" and isinstance(areas, list):
                    areas = [area for area in areas if isinstance(area, dict) and area.get("kind") == "answer_slot"]
                item_ids = {str(item.get("id", "")).strip() for item in items if isinstance(item, dict)} if isinstance(items, list) else set()
                target_ids = {str(area.get("id", area.get("target_id", ""))).strip() for area in areas if isinstance(area, dict)} if isinstance(areas, list) else set()
                if (not item_ids or not target_ids or len(item_ids) != len(items) or len(target_ids) != len(areas)
                        or set(responses) != target_ids or not set(responses.values()).issubset(item_ids)):
                    raise ValueError("Each matching target needs an answer that references an available item")
                if self.content.get("reuse_items") is not True and len(set(responses.values())) != len(responses):
                    raise ValueError("Matching items can only be reused when content.reuse_items is true")
            return self
        ids = [option.id for option in self.options]
        positions = [option.position for option in self.options]
        if len(ids) != len(set(ids)):
            raise ValueError("Option IDs must be unique")
        if len(positions) != len(set(positions)):
            raise ValueError("Option positions must be unique")
        if isinstance(self.answer_key, dict):
            raise ValueError("Non-interactive questions need an option ID answer_key")
        answer_ids = [self.answer_key] if isinstance(self.answer_key, str) else self.answer_key
        if not answer_ids or len(answer_ids) != len(set(answer_ids)) or any(answer_id not in ids for answer_id in answer_ids):
            raise ValueError("answer_key must contain valid option IDs")
        if self.question_type in {"single_choice", "image_choice"} and len(answer_ids) != 1:
            raise ValueError(f"{self.question_type} questions must have exactly one correct option")
        if self.question_type == "image_choice" and not self.content.get("image"):
            raise ValueError("image_choice questions need content.image")
        return self


class OnboardPracticeBank(RequestModel):
    exam_id: UUID | None = None
    question_set_id: UUID | None = None
    version: int = Field(default=1, ge=1, le=100000)
    questions: list[OnboardPracticeQuestion] = Field(default_factory=list, max_length=500)


class CertificateOnboardMetadata(RequestModel):
    certificate: OnboardCertificateFields
    journey_step_id: UUID | None = None
    replace_related_content: bool = False
    prerequisite_credential_id: UUID | None = None
    course_path_id: str | None = Field(default=None, min_length=1, max_length=100)
    cover_image_file_part: str | None = Field(default=None, min_length=1, max_length=100)
    cover_image_mime_type: Literal["image/png", "image/jpeg", "image/webp"] | None = None
    cover_image_alt: str | None = Field(default=None, max_length=500)
    pdf_sources: list[OnboardPdfSource] = Field(default_factory=list, max_length=50)
    learning_topics: list[OnboardLearningTopic] = Field(default_factory=list, max_length=50)
    quiz_questions: list[OnboardQuizQuestion] = Field(default_factory=list, max_length=500)
    practice_bank: OnboardPracticeBank | None = None

    @field_validator("course_path_id", mode="before")
    @classmethod
    def empty_course_path_means_standalone(cls, value):
        if isinstance(value, str):
            value = value.strip()
            return value or None
        return value

    @model_validator(mode="after")
    def validate_unique_source_names(self):
        if self.practice_bank is not None and not self.practice_bank.questions:
            self.practice_bank = None
        parts = [source.file_part for source in [*self.pdf_sources, *self.learning_topics]]
        if self.cover_image_file_part:
            parts.append(self.cover_image_file_part)
        slugs = [source.slug.casefold() for source in self.pdf_sources]
        topic_slugs = [source.slug.casefold() for source in self.learning_topics]
        topic_titles = [" ".join(source.topic_title.split()).casefold() for source in self.learning_topics]
        if len(parts) != len(set(parts)):
            raise ValueError("Each uploaded content file must use a unique file_part")
        if bool(self.cover_image_file_part) != bool(self.cover_image_mime_type):
            raise ValueError("A cover image file part and MIME type must be supplied together")
        if len(slugs) != len(set(slugs)):
            raise ValueError("PDF source slugs must be unique")
        if len(topic_slugs) != len(set(topic_slugs)):
            raise ValueError("Learning topic slugs must be unique")
        if len(topic_titles) != len(set(topic_titles)):
            raise ValueError("Upload one HTML file per topic")
        return self


class OnboardTopicResult(RequestModel):
    id: str
    title: str
    created: bool


class OnboardPdfResult(RequestModel):
    id: UUID
    topic_id: str
    title: str
    slug: str
    status: Literal["draft"]
    preview: str


class OnboardPracticeResult(RequestModel):
    exam_id: UUID
    question_set_id: UUID
    version: int
    status: Literal["draft", "reviewed", "published", "archived"]
    created: bool = True


class OnboardQuizResult(RequestModel):
    id: UUID
    topic_id: str
    title: str
    created: bool
    status: Literal["draft", "published"] = "published"


class OnboardLearningTopicResult(RequestModel):
    id: str
    title: str
    slug: str
    content_html: str
    status: Literal["draft", "published"]


class CertificateOnboardResponse(RequestModel):
    certificate_id: UUID
    path_id: str | None = None
    prerequisite_credential_id: UUID | None = None
    topic_ids: list[OnboardTopicResult]
    pdf_sources: list[OnboardPdfResult]
    learning_topics: list[OnboardLearningTopicResult] = Field(default_factory=list)
    quizzes: list[OnboardQuizResult] = Field(default_factory=list)
    quiz_question_ids: list[UUID]
    practice_bank: OnboardPracticeResult | None = None
