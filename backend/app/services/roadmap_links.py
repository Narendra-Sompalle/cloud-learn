"""Optional roadmap-to-credential FK helpers during rolling schema upgrades."""

from sqlalchemy import inspect, text
from sqlalchemy.orm import Session


def roadmap_credential_link_available(db: Session) -> bool:
    return any(
        column["name"] == "credential_id"
        for column in inspect(db.get_bind()).get_columns("certification_journey_steps")
    )


def roadmap_step_credential_id(db: Session, step_id):
    if not roadmap_credential_link_available(db):
        return None
    return db.execute(
        text("SELECT credential_id FROM certification_journey_steps WHERE id = :id"),
        {"id": step_id},
    ).scalar_one_or_none()


def link_roadmap_step(db: Session, step_id, credential_id) -> None:
    if roadmap_credential_link_available(db):
        db.execute(
            text("UPDATE certification_journey_steps SET credential_id = :credential_id WHERE id = :id"),
            {"credential_id": credential_id, "id": step_id},
        )


def roadmap_step_id_for_credential(db: Session, credential_id):
    if not roadmap_credential_link_available(db):
        return None
    return db.execute(
        text("""
            SELECT id FROM certification_journey_steps
            WHERE credential_id = :credential_id
            ORDER BY position LIMIT 1
        """),
        {"credential_id": credential_id},
    ).scalar_one_or_none()
