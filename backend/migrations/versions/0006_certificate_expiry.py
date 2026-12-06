"""Add one-calendar-year expiry to existing and future certificates."""

from datetime import datetime

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects.postgresql import UUID

revision = "0006_certificate_expiry"
down_revision = "0005_course_final_certs"
branch_labels = None
depends_on = None


def add_calendar_year(value: datetime) -> datetime:
    try:
        return value.replace(year=value.year + 1)
    except ValueError:
        return value.replace(year=value.year + 1, month=2, day=28)


def upgrade():
    op.add_column(
        "learner_certificates",
        sa.Column("expires_at", sa.DateTime(timezone=True), nullable=True),
    )
    certificates = sa.table(
        "learner_certificates",
        sa.column("id", UUID(as_uuid=True)),
        sa.column("issued_at", sa.DateTime(timezone=True)),
        sa.column("expires_at", sa.DateTime(timezone=True)),
    )
    bind = op.get_bind()
    if bind.dialect.name == "postgresql":
        bind.execute(sa.text(
            "UPDATE learner_certificates "
            "SET expires_at = ((issued_at AT TIME ZONE 'UTC') "
            "+ INTERVAL '1 year') AT TIME ZONE 'UTC'"
        ))
    else:
        rows = bind.execute(sa.select(certificates.c.id, certificates.c.issued_at)).all()
        for certificate_id, issued_at in rows:
            bind.execute(
                certificates.update()
                .where(certificates.c.id == certificate_id)
                .values(expires_at=add_calendar_year(issued_at))
            )
    with op.batch_alter_table("learner_certificates") as batch_op:
        batch_op.alter_column("expires_at", nullable=False)


def downgrade():
    op.drop_column("learner_certificates", "expires_at")
