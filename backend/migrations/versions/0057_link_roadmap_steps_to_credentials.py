"""Link public certification roadmap steps to in-app credentials."""

from alembic import op
import sqlalchemy as sa


revision = "0057_roadmap_credential_link"
down_revision = "0056_optional_foundation"
branch_labels = None
depends_on = None


def upgrade():
    op.add_column(
        "certification_journey_steps",
        sa.Column("credential_id", sa.Uuid(), nullable=True),
    )
    op.create_index(
        "ix_certification_journey_steps_credential_id",
        "certification_journey_steps",
        ["credential_id"],
    )
    op.create_foreign_key(
        "fk_certification_journey_steps_credential_id_credentials",
        "certification_journey_steps",
        "credentials",
        ["credential_id"],
        ["id"],
        ondelete="SET NULL",
    )
    bind = op.get_bind()
    bind.execute(sa.text("""
        UPDATE certification_journey_steps AS step
        SET credential_id = credential.id
        FROM certification_journeys AS journey,
             credentials AS credential,
             credential_categories AS category
        WHERE journey.id = step.journey_id
          AND category.provider_id = journey.provider_id
          AND credential.category_id = category.id
          AND (
            (step.exam <> '' AND lower(regexp_replace(step.exam, '[^a-zA-Z0-9]', '', 'g')) =
                                  lower(regexp_replace(coalesce(credential.code, ''), '[^a-zA-Z0-9]', '', 'g')))
            OR lower(regexp_replace(step.name, '[^a-zA-Z0-9]', '', 'g')) =
               lower(regexp_replace(credential.name, '[^a-zA-Z0-9]', '', 'g'))
          )
    """))


def downgrade():
    op.drop_constraint(
        "fk_certification_journey_steps_credential_id_credentials",
        "certification_journey_steps",
        type_="foreignkey",
    )
    op.drop_index(
        "ix_certification_journey_steps_credential_id",
        table_name="certification_journey_steps",
    )
    op.drop_column("certification_journey_steps", "credential_id")
