"""Create the original Cloud Learning tables from frozen DDL."""

from pathlib import Path

from alembic import op

revision = "0001_initial_schema"
down_revision = None
branch_labels = None
depends_on = None

_TABLES = (
    "ai_agents",
    "learners",
    "providers",
    "topics",
    "blog_posts",
    "certification_journeys",
    "certification_paths",
    "credential_categories",
    "credential_pathways",
    "documentation_links",
    "learner_topic_insights",
    "saved_topics",
    "topic_terms",
    "blog_post_versions",
    "certification_assets",
    "certification_journey_steps",
    "credential_pathway_steps",
    "credentials",
    "learner_paths",
    "learning_activity",
    "path_topics",
    "ai_generation_runs",
    "topic_progress",
    "quizzes",
    "questions",
    "quiz_attempts",
    "question_options",
    "quiz_attempt_answers",
)


def upgrade():
    schema = Path(__file__).with_suffix(".sql").read_text(encoding="utf-8")
    for statement in schema.split(";"):
        if statement.strip():
            op.execute(statement)


def downgrade():
    for table in reversed(_TABLES):
        op.drop_table(table)
