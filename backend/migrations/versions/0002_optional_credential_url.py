"""Allow imported credentials with no source URL."""

from alembic import op
import sqlalchemy as sa

revision = "0002_optional_credential_url"
down_revision = "0001_initial_schema"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.alter_column(
        "credentials",
        "url",
        existing_type=sa.Text(),
        nullable=True,
    )


def downgrade() -> None:
    null_count = (
        op.get_bind()
        .execute(sa.text("SELECT count(*) FROM credentials WHERE url IS NULL"))
        .scalar_one()
    )
    if null_count:
        raise RuntimeError(
            "Cannot require credential URLs while imported rows have no source URL."
        )
    op.alter_column(
        "credentials",
        "url",
        existing_type=sa.Text(),
        nullable=False,
    )
