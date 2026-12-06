"""Idempotently seed certification journeys from the frontend's pathData.ts."""

import json
import subprocess
import tempfile
from pathlib import Path

from sqlalchemy import delete

from app import models as m
from app.database.session import SessionLocal
from scripts.import_frontend import ESBUILD, FRONTEND


PROVIDERS = {
    "AWS": ("aws", "aws"),
    "Microsoft Azure": ("azure", "microsoft-azure"),
    "Google Cloud": ("google-cloud", "google-cloud"),
}


def load_journeys():
    source = FRONTEND / "src/pathData.ts"
    exporter = Path(__file__).with_name("export_journeys.mjs")
    if not source.exists() or not ESBUILD.exists():
        raise SystemExit(f"Frontend journey source or esbuild not found: {FRONTEND}")

    with tempfile.TemporaryDirectory() as temp:
        bundled = Path(temp) / "journeys.mjs"
        subprocess.run(
            [str(ESBUILD), str(source), "--bundle", "--platform=node", "--format=esm", f"--outfile={bundled}"],
            check=True,
            cwd=FRONTEND,
            capture_output=True,
            text=True,
        )
        raw = subprocess.check_output(["node", str(exporter), str(bundled)], text=True)
    journeys = json.loads(raw)
    if not isinstance(journeys, list) or not journeys:
        raise SystemExit("Frontend journey source contains no journeys")
    return journeys


def main():
    journeys = load_journeys()
    seen = set()
    for journey in journeys:
        if journey.get("provider") not in PROVIDERS:
            raise SystemExit(f"Unknown provider in journey {journey.get('id')!r}")
        if not journey.get("id") or journey["id"] in seen:
            raise SystemExit(f"Missing or duplicate journey ID: {journey.get('id')!r}")
        seen.add(journey["id"])
        if not all(journey.get(field) for field in ("role", "title", "summary")):
            raise SystemExit(f"Journey {journey['id']!r} is missing role, title, or summary")
        if not journey.get("steps"):
            raise SystemExit(f"Journey {journey['id']!r} has no steps")
        for step in journey["steps"]:
            if not all(step.get(field) for field in ("name", "exam", "note", "url")):
                raise SystemExit(f"Journey {journey['id']!r} has a step missing name, exam, note, or url")

    db = SessionLocal()
    try:
        for name, (provider_id, slug) in PROVIDERS.items():
            provider = db.get(m.Provider, provider_id)
            if provider is None:
                db.add(m.Provider(id=provider_id, slug=slug, name=name))
            else:
                provider.slug = slug
                provider.name = name
        db.flush()

        for journey in journeys:
            provider_id = PROVIDERS[journey["provider"]][0]
            row = db.get(m.CertificationJourney, journey["id"])
            if row is None:
                row = m.CertificationJourney(id=journey["id"], provider_id=provider_id)
                db.add(row)
            row.provider_id = provider_id
            row.area = journey.get("area")
            row.role = journey["role"]
            row.title = journey["title"]
            row.summary = journey["summary"]
            db.flush()
            db.execute(
                delete(m.CertificationJourneyStep).where(
                    m.CertificationJourneyStep.journey_id == journey["id"]
                )
            )
            for position, step in enumerate(journey["steps"]):
                db.add(
                    m.CertificationJourneyStep(
                        journey_id=journey["id"],
                        position=position,
                        name=step["name"],
                        exam=step["exam"],
                        note=step["note"],
                        url=step["url"],
                        is_optional=bool(step.get("optional", False)),
                        is_required=bool(step.get("required", False)),
                    )
                )
        db.commit()
        counts = {}
        for name, (provider_id, _) in PROVIDERS.items():
            counts[name] = sum(1 for journey in journeys if PROVIDERS[journey["provider"]][0] == provider_id)
        print(f"Seeded {len(journeys)} journeys from {FRONTEND / 'src/pathData.ts'}")
        for name, count in counts.items():
            print(f"  {name} ({PROVIDERS[name][0]}): {count} journeys")
    except Exception:
        db.rollback()
        raise
    finally:
        db.close()


if __name__ == "__main__":
    main()
