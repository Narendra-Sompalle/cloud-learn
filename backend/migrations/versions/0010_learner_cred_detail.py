"""Extend existing earned credentials for external self-reported certifications."""

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql


revision = "0010_learner_cred_detail"
down_revision = "0009_credential_roadmaps"
branch_labels = None
depends_on = None


def upgrade():
    op.add_column("learner_credentials", sa.Column("expires_at", sa.Date(), nullable=True))
    op.add_column("learner_credentials", sa.Column("provider_id", sa.Text(), nullable=True))
    op.add_column("learner_credentials", sa.Column("provider", sa.Text(), nullable=True))
    op.add_column("learner_credentials", sa.Column("credential_name", sa.Text(), nullable=True))
    op.add_column("learner_credentials", sa.Column("exam_code", sa.Text(), nullable=True))
    op.create_foreign_key(
        "fk_learner_credentials_provider", "learner_credentials", "providers",
        ["provider_id"], ["id"], ondelete="SET NULL",
    )
    op.drop_constraint(
        "learner_credentials_credential_id_fkey", "learner_credentials", type_="foreignkey"
    )
    op.alter_column(
        "learner_credentials", "credential_id",
        existing_type=postgresql.UUID(as_uuid=True), nullable=True,
    )
    op.create_foreign_key(
        "fk_learner_credentials_credential", "learner_credentials", "credentials",
        ["credential_id"], ["id"], ondelete="RESTRICT",
    )
    op.drop_constraint("uq_learner_credential", "learner_credentials", type_="unique")
    op.create_unique_constraint(
        "uq_learner_credential_earned", "learner_credentials",
        ["learner_id", "credential_id", "earned_at"],
    )
    op.create_unique_constraint(
        "uq_learner_provider_certification", "learner_credentials",
        ["learner_id", "provider", "exam_code", "earned_at"],
    )
    op.create_check_constraint(
        "ck_learner_credential_has_identity", "learner_credentials",
        "credential_id is not null or "
        "(provider is not null and credential_name is not null and exam_code is not null)",
    )
    op.create_index(
        "ix_learner_credentials_provider_id", "learner_credentials", ["provider_id"]
    )


def downgrade():
    op.execute("DELETE FROM learner_credentials WHERE credential_id IS NULL")
    op.drop_index("ix_learner_credentials_provider_id", table_name="learner_credentials")
    op.drop_constraint("ck_learner_credential_has_identity", "learner_credentials", type_="check")
    op.drop_constraint("uq_learner_provider_certification", "learner_credentials", type_="unique")
    op.drop_constraint("uq_learner_credential_earned", "learner_credentials", type_="unique")
    op.create_unique_constraint(
        "uq_learner_credential", "learner_credentials", ["learner_id", "credential_id"]
    )
    op.drop_constraint("fk_learner_credentials_credential", "learner_credentials", type_="foreignkey")
    op.alter_column(
        "learner_credentials", "credential_id",
        existing_type=postgresql.UUID(as_uuid=True), nullable=False,
    )
    op.create_foreign_key(
        "learner_credentials_credential_id_fkey", "learner_credentials", "credentials",
        ["credential_id"], ["id"], ondelete="RESTRICT",
    )
    op.drop_constraint("fk_learner_credentials_provider", "learner_credentials", type_="foreignkey")
    op.drop_column("learner_credentials", "exam_code")
    op.drop_column("learner_credentials", "credential_name")
    op.drop_column("learner_credentials", "provider")
    op.drop_column("learner_credentials", "provider_id")
    op.drop_column("learner_credentials", "expires_at")
