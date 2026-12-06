"""Add sanitized HTML lesson content and review status to topics."""
from alembic import op
import sqlalchemy as sa

revision = "0022_topic_html_lessons"
down_revision = "0021_certificate_onboarding"
branch_labels = None
depends_on = None


def upgrade():
    op.add_column("topics", sa.Column("content_html", sa.Text(), nullable=True))
    op.add_column(
        "topics",
        sa.Column(
            "content_status", sa.String(length=20), nullable=False,
            server_default="published",
        ),
    )
    op.create_check_constraint(
        "ck_topics_content_status",
        "topics",
        "content_status in ('draft','reviewed','published','archived')",
    )


def downgrade():
    op.drop_constraint("ck_topics_content_status", "topics", type_="check")
    op.drop_column("topics", "content_status")
    op.drop_column("topics", "content_html")
