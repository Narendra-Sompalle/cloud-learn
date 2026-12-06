"""Preserve graded topic quiz details and cache paid assessment explanations."""
import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision = "0061_premium_learning"
down_revision = "0060_razorpay_subscriptions"
branch_labels = None
depends_on = None


def upgrade():
    # Current metadata or a separate table owner may already have added the
    # column. PostgreSQL checks ownership even for ADD COLUMN IF NOT EXISTS.
    op.execute("""
        DO $$
        BEGIN
            IF NOT EXISTS (
                SELECT 1 FROM pg_attribute
                WHERE attrelid = 'quiz_attempts'::regclass
                  AND attname = 'review_snapshot' AND NOT attisdropped
            ) THEN
                ALTER TABLE quiz_attempts ADD COLUMN IF NOT EXISTS review_snapshot jsonb;
            END IF;
        END;
        $$;
    """)
    op.create_table(
        "assessment_explanations",
        sa.Column("learner_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("learners.id", ondelete="CASCADE"), primary_key=True),
        sa.Column("kind", sa.String(16), primary_key=True),
        sa.Column("attempt_id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column("question_id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column("answer", sa.Text()),
        sa.Column("request_id", postgresql.UUID(as_uuid=True)),
        sa.Column("lease_until", sa.DateTime(timezone=True)),
    )


def downgrade():
    op.drop_table("assessment_explanations")
    op.drop_column("quiz_attempts", "review_snapshot")
