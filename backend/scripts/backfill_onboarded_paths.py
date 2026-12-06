"""Create learner-facing paths for onboarding certificates that predate path creation."""

from __future__ import annotations

import argparse

from sqlalchemy import func, select

from app import models as m
from app.database.session import SessionLocal


def repair_missing_paths(db) -> list[tuple[str, str, str]]:
    credentials = db.scalars(
        select(m.Credential)
        .join(m.CertificateOnboardingRequest,
              m.CertificateOnboardingRequest.credential_id == m.Credential.id)
        .where(
            ~select(m.PathCredential.path_id)
            .where(m.PathCredential.credential_id == m.Credential.id)
            .exists()
        )
        .order_by(m.Credential.name, m.Credential.id)
        .distinct()
    ).all()

    created: list[tuple[str, str, str]] = []
    for credential in credentials:
        path_id = f"onboarded-{credential.id.hex}"
        path = db.get(m.CertificationPath, path_id)
        topics = []
        receipts = db.scalars(
            select(m.CertificateOnboardingRequest)
            .where(m.CertificateOnboardingRequest.credential_id == credential.id)
            .order_by(m.CertificateOnboardingRequest.created_at)
        ).all()
        seen_topic_ids = set()
        for receipt in receipts:
            payload = receipt.response_json if isinstance(receipt.response_json, dict) else {}
            for item in payload.get("topic_ids", []):
                topic_id = item.get("id") if isinstance(item, dict) else None
                topic = db.get(m.Topic, topic_id) if topic_id else None
                if topic is not None and topic.id not in seen_topic_ids:
                    seen_topic_ids.add(topic.id)
                    topics.append(topic)

        if path is None:
            category = credential.category
            max_position = db.scalar(
                select(func.max(m.CertificationPath.position)).where(
                    m.CertificationPath.provider_id == category.provider_id
                )
            )
            total_minutes = sum(topic.duration_minutes for topic in topics)
            path = m.CertificationPath(
                id=path_id,
                slug=path_id,
                provider_id=category.provider_id,
                name=credential.name,
                level=category.level,
                description=f"Prepare for {credential.name} by studying the included topics.",
                estimated_hours=max(1, (total_minutes + 59) // 60),
                position=(max_position if max_position is not None else -1) + 1,
                is_published=True,
            )
            db.add(path)
            db.flush()

        if db.scalar(select(m.PathCredential.path_id).where(
            m.PathCredential.path_id == path_id,
            m.PathCredential.credential_id == credential.id,
        )) is None:
            db.add(m.PathCredential(
                path_id=path_id,
                credential_id=credential.id,
                position=0,
                is_primary=True,
            ))

        linked_topic_ids = set(db.scalars(
            select(m.PathTopic.topic_id).where(m.PathTopic.path_id == path_id)
        ).all())
        next_position = max((
            position for position in db.scalars(
                select(m.PathTopic.position).where(m.PathTopic.path_id == path_id)
            ).all()
        ), default=-1) + 1
        for topic in topics:
            if topic.id in linked_topic_ids:
                continue
            db.add(m.PathTopic(
                path_id=path_id,
                topic_id=topic.id,
                position=next_position,
                is_required=True,
            ))
            linked_topic_ids.add(topic.id)
            next_position += 1

        created.append((str(credential.id), credential.name, path_id))
    return created


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--apply",
        action="store_true",
        help="commit the missing learner paths; without this flag the script rolls back",
    )
    args = parser.parse_args()

    db = SessionLocal()
    try:
        rows = repair_missing_paths(db)
        if args.apply:
            db.commit()
            action = "Created or repaired"
        else:
            db.rollback()
            action = "Would create or repair"
        for _credential_id, name, path_id in rows:
            print(f"{action} path for {name}: {path_id}")
        print(f"{action} {len(rows)} path(s)." + ("" if args.apply else " Run again with --apply to save."))
    except Exception:
        db.rollback()
        raise
    finally:
        db.close()


if __name__ == "__main__":
    main()
