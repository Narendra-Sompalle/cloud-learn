"""Store exam answer checkpoints and submission deadlines."""
import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects.postgresql import JSONB

revision = "0063_exam_sessions"
down_revision = "0062_subscription_payment_mode"
branch_labels = None
depends_on = None


def upgrade():
    op.create_table(
        "exam_sessions",
        sa.Column("attempt_id", sa.Uuid(), primary_key=True),
        sa.Column("kind", sa.String(8), primary_key=True),
        sa.Column("learner_id", sa.Uuid(), sa.ForeignKey("learners.id", ondelete="CASCADE"), nullable=False),
        sa.Column("answers", JSONB(), nullable=False),
        sa.Column("expires_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("deadline_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("closed", sa.Boolean(), nullable=False),
        sa.Column("auto_submitted", sa.Boolean(), nullable=False),
        sa.CheckConstraint("kind in ('practice', 'final')", name="ck_exam_sessions_kind"),
    )
    op.create_index("ix_exam_sessions_closed_expires", "exam_sessions", ["closed", "expires_at"])


def downgrade():
    op.drop_table("exam_sessions")
