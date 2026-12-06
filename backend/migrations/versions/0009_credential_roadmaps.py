"""Add path credential links, learner-earned credentials, and roadmap data."""

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

revision = "0009_credential_roadmaps"
down_revision = "0008_activity_event_dedupe"
branch_labels = None
depends_on = None


def upgrade():
    op.add_column("learner_paths", sa.Column("status", sa.String(20), nullable=True))
    op.add_column("learner_paths", sa.Column("last_activity_at", sa.DateTime(timezone=True), nullable=True))
    op.execute("UPDATE learner_paths SET status = CASE WHEN completed_at IS NULL THEN 'in_progress' ELSE 'completed' END")
    op.execute("UPDATE learner_paths SET last_activity_at = COALESCE((SELECT MAX(occurred_at) FROM learning_activity WHERE learning_activity.learner_id = learner_paths.learner_id AND learning_activity.path_id = learner_paths.path_id), completed_at, started_at)")
    op.alter_column("learner_paths", "status", nullable=False, server_default="in_progress")
    op.create_check_constraint("ck_learner_paths_status", "learner_paths", "status in ('in_progress','completed')")

    op.create_table(
        "path_credentials",
        sa.Column("path_id", sa.Text(), nullable=False),
        sa.Column("credential_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("position", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("is_primary", sa.Boolean(), nullable=False, server_default=sa.false()),
        sa.ForeignKeyConstraint(["path_id"], ["certification_paths.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["credential_id"], ["credentials.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("path_id", "credential_id"),
        sa.UniqueConstraint("path_id", "position", name="uq_path_credentials_position"),
        sa.CheckConstraint("position >= 0", name="ck_path_credentials_position"),
    )
    op.create_table(
        "learner_credentials",
        sa.Column("id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("learner_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("credential_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("earned_at", sa.Date(), nullable=False),
        sa.Column("verification_status", sa.String(20), nullable=False, server_default="unverified"),
        sa.Column("source", sa.String(40), nullable=False, server_default="learner_reported"),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.ForeignKeyConstraint(["learner_id"], ["learners.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["credential_id"], ["credentials.id"], ondelete="RESTRICT"),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("learner_id", "credential_id", name="uq_learner_credential"),
        sa.CheckConstraint("verification_status in ('unverified','pending','verified','rejected')", name="ck_learner_credentials_verification_status"),
    )
    op.create_index("ix_learner_credentials_learner_id", "learner_credentials", ["learner_id"])
    op.create_table(
        "credential_recommendations",
        sa.Column("id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("source_credential_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("recommended_credential_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("position", sa.Integer(), nullable=False),
        sa.Column("rationale", sa.Text(), nullable=False),
        sa.ForeignKeyConstraint(["source_credential_id"], ["credentials.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["recommended_credential_id"], ["credentials.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("source_credential_id", "recommended_credential_id", name="uq_credential_recommendation_pair"),
        sa.UniqueConstraint("source_credential_id", "position", name="uq_credential_recommendation_position"),
        sa.CheckConstraint("source_credential_id <> recommended_credential_id", name="ck_credential_recommendation_not_self"),
        sa.CheckConstraint("position >= 0", name="ck_credential_recommendation_position"),
    )
    op.create_index("ix_credential_recommendations_source_credential_id", "credential_recommendations", ["source_credential_id"])
    op.create_index("ix_credential_recommendations_recommended_credential_id", "credential_recommendations", ["recommended_credential_id"])


def downgrade():
    op.drop_index("ix_credential_recommendations_recommended_credential_id", table_name="credential_recommendations")
    op.drop_index("ix_credential_recommendations_source_credential_id", table_name="credential_recommendations")
    op.drop_table("credential_recommendations")
    op.drop_index("ix_learner_credentials_learner_id", table_name="learner_credentials")
    op.drop_table("learner_credentials")
    op.drop_table("path_credentials")
    op.drop_constraint("ck_learner_paths_status", "learner_paths", type_="check")
    op.drop_column("learner_paths", "last_activity_at")
    op.drop_column("learner_paths", "status")
