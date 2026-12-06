"""Add study planning, resume, feedback, sharing and learner support flows."""
from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

revision = "0018_learner_profile_flows"
down_revision = "0017_seed_ai_topup_package"
branch_labels = None
depends_on = None


def upgrade():
    op.alter_column("questions", "explanation", existing_type=sa.Text(), nullable=True)
    op.add_column("question_options", sa.Column("explanation", sa.Text(), nullable=True))
    op.create_table("learner_study_goals",
        sa.Column("learner_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("learners.id", ondelete="CASCADE"), primary_key=True),
        sa.Column("weekly_minutes", sa.Integer(), nullable=False, server_default="300"),
        sa.Column("timezone", sa.String(80), nullable=False, server_default="UTC"),
        sa.Column("reminders_enabled", sa.Boolean(), nullable=False, server_default=sa.false()),
        sa.Column("reminder_time", sa.Time()), sa.Column("reminder_channel", sa.String(40)),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
        sa.CheckConstraint("weekly_minutes between 1 and 10080", name="ck_learner_study_goal_minutes"))
    op.create_table("learner_study_plans",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column("learner_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("learners.id", ondelete="CASCADE"), nullable=False, unique=True),
        sa.Column("path_id", sa.Text(), sa.ForeignKey("certification_paths.id", ondelete="RESTRICT"), nullable=False),
        sa.Column("target_date", sa.Date(), nullable=False), sa.Column("weekly_minutes", sa.Integer(), nullable=False),
        sa.Column("available_days", postgresql.JSONB(), nullable=False), sa.Column("items", postgresql.JSONB(), nullable=False, server_default="[]"),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
        sa.CheckConstraint("weekly_minutes between 1 and 10080", name="ck_learner_study_plan_minutes"))
    op.create_index("ix_learner_study_plans_target", "learner_study_plans", ["learner_id", "target_date"])
    op.create_table("learner_resumes",
        sa.Column("learner_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("learners.id", ondelete="CASCADE"), primary_key=True),
        sa.Column("path_id", sa.Text(), sa.ForeignKey("certification_paths.id", ondelete="SET NULL")),
        sa.Column("topic_id", sa.Text(), sa.ForeignKey("topics.id", ondelete="SET NULL")),
        sa.Column("activity_type", sa.String(30), nullable=False),
        sa.Column("quiz_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("quizzes.id", ondelete="SET NULL")),
        sa.Column("attempt_id", postgresql.UUID(as_uuid=True)), sa.Column("question_index", sa.Integer()),
        sa.Column("saved_answers", postgresql.JSONB(), nullable=False, server_default="[]"),
        sa.Column("state", sa.String(20), nullable=False, server_default="in_progress"),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
        sa.CheckConstraint("activity_type in ('lesson','quiz','practice_test','final_exam')", name="ck_learner_resume_activity"),
        sa.CheckConstraint("state in ('in_progress','submitted','abandoned')", name="ck_learner_resume_state"),
        sa.CheckConstraint("question_index is null or question_index >= 0", name="ck_learner_resume_question_index"))
    op.create_table("learner_feedback",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column("learner_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("learners.id", ondelete="CASCADE"), nullable=False),
        sa.Column("target_type", sa.String(10), nullable=False), sa.Column("target_id", sa.String(100), nullable=False),
        sa.Column("rating", sa.Integer(), nullable=False), sa.Column("comment", sa.Text()),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
        sa.UniqueConstraint("learner_id", "target_type", "target_id", name="uq_learner_feedback_target"),
        sa.CheckConstraint("target_type in ('course','exam')", name="ck_learner_feedback_type"),
        sa.CheckConstraint("rating between 1 and 5", name="ck_learner_feedback_rating"))
    op.create_index("ix_learner_feedback_target", "learner_feedback", ["target_type", "target_id"])
    op.create_table("progress_shares",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column("learner_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("learners.id", ondelete="CASCADE"), nullable=False),
        sa.Column("certificate_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("learner_certificates.id", ondelete="CASCADE"), nullable=False),
        sa.Column("token_hash", sa.String(64), nullable=False, unique=True), sa.Column("fields", postgresql.JSONB(), nullable=False),
        sa.Column("snapshot", postgresql.JSONB(), nullable=False), sa.Column("expires_at", sa.DateTime(timezone=True)),
        sa.Column("revoked", sa.Boolean(), nullable=False, server_default=sa.false()),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()))
    op.create_index("ix_progress_shares_owner", "progress_shares", ["learner_id"])
    op.create_table("support_tickets",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column("learner_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("learners.id", ondelete="CASCADE"), nullable=False),
        sa.Column("category", sa.String(40), nullable=False), sa.Column("subject", sa.String(200), nullable=False),
        sa.Column("message", sa.Text(), nullable=False), sa.Column("status", sa.String(20), nullable=False, server_default="open"),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
        sa.CheckConstraint("status in ('open','in_progress','waiting','resolved','closed')", name="ck_support_ticket_status"))
    op.create_index("ix_support_tickets_owner_created", "support_tickets", ["learner_id", "created_at"])
    op.create_table("support_ticket_replies",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column("ticket_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("support_tickets.id", ondelete="CASCADE"), nullable=False),
        sa.Column("body", sa.Text(), nullable=False), sa.Column("author_type", sa.String(20), nullable=False, server_default="support"),
        sa.Column("is_internal", sa.Boolean(), nullable=False, server_default=sa.false()),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()))
    op.create_index("ix_support_ticket_replies_ticket", "support_ticket_replies", ["ticket_id", "created_at"])


def downgrade():
    op.drop_index("ix_support_ticket_replies_ticket", table_name="support_ticket_replies")
    op.drop_table("support_ticket_replies")
    op.drop_index("ix_support_tickets_owner_created", table_name="support_tickets")
    op.drop_table("support_tickets")
    op.drop_index("ix_progress_shares_owner", table_name="progress_shares")
    op.drop_table("progress_shares")
    op.drop_index("ix_learner_feedback_target", table_name="learner_feedback")
    op.drop_table("learner_feedback")
    op.drop_table("learner_resumes")
    op.drop_index("ix_learner_study_plans_target", table_name="learner_study_plans")
    op.drop_table("learner_study_plans")
    op.drop_table("learner_study_goals")
    op.drop_column("question_options", "explanation")
    op.alter_column("questions", "explanation", existing_type=sa.Text(), nullable=False)
