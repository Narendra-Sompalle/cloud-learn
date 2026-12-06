"""Store topic video assets in the database."""
from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql


revision = "0023_topic_video_media"
down_revision = "0022_topic_html_lessons"
branch_labels = None
depends_on = None


def upgrade():
    op.create_table(
        "topic_media",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True, nullable=False),
        sa.Column("topic_id", sa.Text(), sa.ForeignKey("topics.id", ondelete="CASCADE"), nullable=False),
        sa.Column("mime_type", sa.String(length=40), nullable=False),
        sa.Column("content", sa.LargeBinary(), nullable=False),
        sa.Column("position", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
        sa.CheckConstraint("position >= 0", name="ck_topic_media_position"),
        sa.UniqueConstraint("topic_id", "position", name="uq_topic_media_position"),
    )
    op.create_index("ix_topic_media_topic_id", "topic_media", ["topic_id"])


def downgrade():
    op.drop_index("ix_topic_media_topic_id", table_name="topic_media")
    op.drop_table("topic_media")
