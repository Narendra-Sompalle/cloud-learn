"""Add prerequisite edges and certificate onboarding idempotency receipts."""
from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

revision = "0021_certificate_onboarding"
down_revision = "0020_admin_accounts"
branch_labels = None
depends_on = None


def upgrade():
    op.create_table(
        "credential_prerequisites",
        sa.Column("credential_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("credentials.id", ondelete="CASCADE"), primary_key=True),
        sa.Column("prerequisite_credential_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("credentials.id", ondelete="CASCADE"), primary_key=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
        sa.CheckConstraint("credential_id <> prerequisite_credential_id", name="ck_credential_prerequisite_not_self"),
    )
    op.create_index("ix_credential_prerequisites_prerequisite", "credential_prerequisites", ["prerequisite_credential_id"])
    op.create_table(
        "certificate_onboarding_requests",
        sa.Column("idempotency_key", sa.String(160), primary_key=True),
        sa.Column("request_hash", sa.String(64), nullable=False),
        sa.Column("credential_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("credentials.id", ondelete="RESTRICT"), nullable=False),
        sa.Column("response_json", postgresql.JSONB(astext_type=sa.Text()), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
    )
    op.create_index("ix_certificate_onboarding_requests_credential_id", "certificate_onboarding_requests", ["credential_id"])


def downgrade():
    op.drop_index("ix_certificate_onboarding_requests_credential_id", table_name="certificate_onboarding_requests")
    op.drop_table("certificate_onboarding_requests")
    op.drop_index("ix_credential_prerequisites_prerequisite", table_name="credential_prerequisites")
    op.drop_table("credential_prerequisites")
