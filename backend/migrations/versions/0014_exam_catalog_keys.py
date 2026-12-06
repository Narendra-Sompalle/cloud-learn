"""Add stable catalog keys and allow providers without exam codes."""

from alembic import op
import sqlalchemy as sa


revision = "0014_exam_catalog_keys"
down_revision = "0013_journey_area"
branch_labels = None
depends_on = None


def upgrade():
    op.add_column(
        "certification_exams",
        sa.Column("catalog_key", sa.String(length=160), nullable=True),
    )
    op.execute(
        "UPDATE certification_exams "
        "SET catalog_key = lower(regexp_replace(exam_code, '[^a-zA-Z0-9]+', '-', 'g')) "
        "WHERE catalog_key IS NULL"
    )
    op.alter_column("certification_exams", "catalog_key", nullable=False)
    op.alter_column("certification_exams", "exam_code", nullable=True)
    op.drop_constraint("ck_cert_exam_code_nonempty", "certification_exams", type_="check")
    op.create_unique_constraint(
        "uq_cert_exam_provider_catalog_key",
        "certification_exams",
        ["provider_id", "catalog_key"],
    )
    op.create_check_constraint(
        "ck_cert_exam_code_nonempty",
        "certification_exams",
        "exam_code is null or length(trim(exam_code)) > 0",
    )


def downgrade():
    # Refuse to lose the distinction for code-less provider exams.
    op.execute(
        "DO $$ BEGIN IF EXISTS (SELECT 1 FROM certification_exams "
        "WHERE exam_code IS NULL) THEN RAISE EXCEPTION "
        "'Cannot downgrade: code-less catalog records exist'; END IF; END $$"
    )
    op.drop_constraint("ck_cert_exam_code_nonempty", "certification_exams", type_="check")
    op.drop_constraint(
        "uq_cert_exam_provider_catalog_key", "certification_exams", type_="unique"
    )
    op.alter_column("certification_exams", "exam_code", nullable=False)
    op.drop_column("certification_exams", "catalog_key")
