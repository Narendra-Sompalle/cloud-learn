"""Add idempotency IDs to learner activity events."""

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql


revision = "0008_activity_event_dedupe"
down_revision = "0007_user_authentication"
branch_labels = None
depends_on = None


def upgrade():
    op.add_column(
        "learning_activity",
        sa.Column("event_id", postgresql.UUID(as_uuid=True), nullable=True),
    )
    op.create_unique_constraint(
        "uq_learning_activity_learner_event",
        "learning_activity",
        ["learner_id", "event_id"],
    )


def downgrade():
    op.drop_constraint(
        "uq_learning_activity_learner_event", "learning_activity", type_="unique"
    )
    op.drop_column("learning_activity", "event_id")
