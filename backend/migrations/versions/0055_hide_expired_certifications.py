"""Mark known retired cloud certifications as expired catalog records."""

from datetime import date

from alembic import op
import sqlalchemy as sa


revision = "0055_hide_expired_certs"
down_revision = "0054_complete_catalogs"
branch_labels = None
depends_on = None


# Provider and exam code are stored in the credential catalog, so public API
# filters can hide retired entries without keeping retirement rules in the UI.
RETIRED_EXAMS = {
    "Microsoft Azure": {
        "AZ-600": date(2023, 7, 31),
        "MS-720": date(2023, 6, 30),
        "DP-203": date(2025, 3, 31),
        "PL-100": date(2024, 6, 30),
        "MB-910": date(2025, 12, 31),
        "MB-920": date(2025, 12, 31),
        "MS-900": date(2026, 3, 31),
        "DP-100": date(2026, 6, 1),
        "AI-102": date(2026, 6, 30),
        "AI-900": date(2026, 6, 30),
        "MB-240": date(2026, 6, 30),
        "MB-280": date(2026, 7, 31),
        "MB-700": date(2026, 6, 30),
        "PL-200": date(2026, 8, 31),
        "PL-400": date(2026, 10, 30),
        "PL-500": date(2026, 6, 30),
        "PL-600": date(2026, 6, 30),
        "AZ-204": date(2026, 7, 31),
        "AZ-500": date(2026, 8, 31),
        "AZ-800": date(2026, 9, 30),
        "AZ-801": date(2026, 9, 30),
    },
    "AWS": {
        "SAP-C02": date(2026, 11, 16),
        "MLS-C01": date(2026, 3, 31),
    },
}


def upgrade():
    bind = op.get_bind()
    for provider_name, exams in RETIRED_EXAMS.items():
        for code, retired_at in exams.items():
            bind.execute(sa.text("""
                UPDATE credentials
                SET status = 'retired',
                    status_effective_at = :retired_at,
                    status_note = :status_note
                WHERE code = :code
                  AND category_id IN (
                    SELECT cc.id
                    FROM credential_categories cc
                    JOIN providers p ON p.id = cc.provider_id
                    WHERE p.name = :provider_name
                  )
            """), {
                "code": code,
                "provider_name": provider_name,
                "retired_at": retired_at,
                "status_note": f"Retired on {retired_at.isoformat()}",
            })

    # Keep the Azure DevOps route's prerequisite actionable now that only one
    # of its two formerly suggested credentials is still available.
    bind.execute(sa.text("""
        UPDATE certification_journey_steps
        SET name = 'Azure Administrator Associate',
            exam = 'AZ-104',
            note = 'Complete the current Azure administrator certification prerequisite before the expert exam.'
        WHERE journey_id = 'azure-devops' AND position = 1
    """))


def downgrade():
    # Keep retirement facts in the catalog rather than re-exposing expired exams.
    pass
