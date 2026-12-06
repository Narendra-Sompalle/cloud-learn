"""Apply backend-owned current catalog additions/statuses without frontend tools.

Run after ``alembic upgrade head``. Existing catalog rows are retained and
updated in place; this script never deletes exam or question-bank data.
"""

from sqlalchemy import select

from app import models as m
from app.database.session import SessionLocal
from scripts.seed_practice_tests import RETIRED_CODES, RETIRING_CODES, exam_catalog


PROVIDERS = {
    "aws": ("aws", "Amazon Web Services"),
    "azure": ("microsoft-azure", "Microsoft Azure"),
    "google-cloud": ("google-cloud", "Google Cloud"),
}


def sync() -> None:
    # Empty source intentionally yields only records added by the backend's
    # current-catalog override set. The original imported catalog stays intact.
    additions = exam_catalog({})
    db = SessionLocal()
    try:
        for provider_id, (slug, name) in PROVIDERS.items():
            if db.get(m.Provider, provider_id) is None:
                db.add(m.Provider(id=provider_id, slug=slug, name=name))
        db.flush()

        for record in additions:
            row = db.scalar(select(m.CertificationExam).where(
                m.CertificationExam.provider_id == record["provider_id"],
                m.CertificationExam.catalog_key == record["catalog_key"],
            ))
            if row is None and record["exam_code"] is None:
                row = db.scalar(select(m.CertificationExam).where(
                    m.CertificationExam.provider_id == record["provider_id"],
                    m.CertificationExam.name == record["name"],
                ))
            if row is None:
                row = m.CertificationExam(**record)
                db.add(row)
            else:
                row.exam_code = record["exam_code"]
                row.catalog_key = record["catalog_key"]
                row.name = record["name"]
                row.level = record["level"]
                row.availability = record["availability"]

        for row in db.scalars(select(m.CertificationExam)).all():
            if row.exam_code in RETIRED_CODES:
                row.availability = "retired"
            elif row.exam_code in RETIRING_CODES:
                row.availability = "retiring"
            elif row.exam_code in {"SYNTH-MOCK-001", "SYNTH-DEMO-001"}:
                row.availability = "unavailable"
            elif row.provider_id == "google-cloud" and row.catalog_key.startswith("gcp-"):
                # Legacy fake Google exam codes are preserved for history.
                row.availability = "unavailable"

        db.commit()
        print("Current exam catalog additions and availability statuses synchronized.")
    except Exception:
        db.rollback()
        raise
    finally:
        db.close()


if __name__ == "__main__":
    sync()
