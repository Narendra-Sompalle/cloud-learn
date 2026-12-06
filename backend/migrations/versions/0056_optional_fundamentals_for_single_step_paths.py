"""Add an optional foundation before single-certificate journeys."""

import uuid
from datetime import datetime, timezone

from alembic import op
import sqlalchemy as sa


revision = "0056_optional_foundation"
down_revision = "0055_hide_expired_certs"
branch_labels = None
depends_on = None


def upgrade():
    bind = op.get_bind()
    as_of = datetime.now(timezone.utc).date()
    journeys = bind.execute(sa.text("""
        SELECT id, provider_id
        FROM certification_journeys
        ORDER BY id
    """)).all()

    for journey_id, provider_id in journeys:
        steps = bind.execute(sa.text("""
            SELECT name, exam FROM certification_journey_steps
            WHERE journey_id = :journey_id
            ORDER BY position
        """), {"journey_id": journey_id}).all()
        if len(steps) != 1:
            continue

        foundation = bind.execute(sa.text("""
            SELECT c.id, c.code, c.name, c.url
            FROM credentials c
            JOIN credential_categories cc ON cc.id = c.category_id
            WHERE cc.provider_id = :provider_id
              AND lower(cc.level) IN ('foundational', 'fundamentals')
              AND c.status <> 'retired'
              AND NOT (
                c.status = 'retiring'
                AND c.status_effective_at IS NOT NULL
                AND c.status_effective_at <= :as_of
              )
            ORDER BY cc.position, c.position
            LIMIT 1
        """), {"provider_id": provider_id, "as_of": as_of}).first()
        if foundation is None:
            continue

        normalize = lambda value: "".join(char for char in (value or "").upper() if char.isalnum())
        current_name, current_exam = steps[0]
        code_matches = foundation.code and normalize(foundation.code) in normalize(current_exam)
        name_matches = normalize(foundation.name) in normalize(current_name)
        if code_matches or name_matches:
            continue

        # Free the existing unique position before inserting the foundation.
        bind.execute(sa.text("""
            UPDATE certification_journey_steps
            SET position = 1 WHERE journey_id = :journey_id
        """), {"journey_id": journey_id})
        bind.execute(sa.text("""
            INSERT INTO certification_journey_steps
                (id, journey_id, position, name, exam, note, url, is_optional, is_required)
            VALUES
                (:id, :journey_id, 0, :name, :exam, :note, :url, TRUE, FALSE)
        """), {
            "id": uuid.uuid4(),
            "journey_id": journey_id,
            "name": foundation.name,
            "exam": foundation.code or "Foundational",
            "note": "Optional foundation for learners who are new to this provider.",
            "url": foundation.url or "",
        })


def downgrade():
    # The inserted step is valid roadmap content and may have been edited later.
    pass
