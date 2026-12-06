"""Synchronize the supported exam catalog without generating question banks."""

from __future__ import annotations

import json
import os
import re
import subprocess
import tempfile
from pathlib import Path

from sqlalchemy import select

from app import models as m
from app.database.session import SessionLocal


PROVIDERS = {
    "AWS": ("aws", "aws", "Amazon Web Services"),
    "Microsoft Azure": ("azure", "microsoft-azure", "Microsoft Azure"),
    "Google Cloud": ("google-cloud", "google-cloud", "Google Cloud"),
}
RETIRED_CODES = {
    "AZ-600", "MS-720", "DP-203", "PL-100", "MB-910", "MB-920",
    "MS-900", "DP-100", "AI-102", "AI-900", "MB-240", "MB-280",
    "MB-700", "PL-200", "PL-500", "PL-600", "AZ-204", "AZ-500",
    "AZ-800", "AZ-801",
}
RETIRING_CODES = {"MS-102", "SAP-C02"}


def find_frontend() -> Path:
    configured = os.getenv("FRONTEND_SOURCE")
    if configured:
        return Path(configured).resolve()
    for candidate in (
        Path(__file__).resolve().parents[2] / "frontend",
        Path(__file__).resolve().parents[3] / "certification",
        Path(__file__).resolve().parents[2] / "certification",
    ):
        if (candidate / "src/awsCredentials.ts").exists():
            return candidate
    raise SystemExit("Could not locate frontend source; set FRONTEND_SOURCE.")


def export_frontend_catalog() -> dict:
    frontend = find_frontend()
    esbuild = frontend / "node_modules/.bin/esbuild"
    exporter = Path(__file__).with_name("export_frontend.mjs")
    if not esbuild.exists():
        raise SystemExit(f"Frontend esbuild not found: {esbuild}")
    with tempfile.TemporaryDirectory() as temp:
        modules = []
        for name, source in (
            ("data", "src/data.ts"),
            ("journeys", "src/pathData.ts"),
            ("aws", "src/awsCredentials.ts"),
            ("microsoft", "src/microsoftCredentials.ts"),
        ):
            target = Path(temp) / f"{name}.mjs"
            subprocess.run(
                [str(esbuild), str(frontend / source), "--bundle", "--platform=node", "--format=esm", f"--outfile={target}"],
                cwd=frontend,
                check=True,
            )
            modules.append(str(target))
        output = subprocess.check_output(["node", str(exporter), *modules], text=True)
    return json.loads(output)


def exam_catalog(source: dict) -> list[dict]:
    exams: dict[tuple[str, str], dict] = {}

    def put(provider_name: str, code: str | None, name: str, level: str, status: str | None = None):
        if provider_name not in PROVIDERS or not code or not name:
            return
        provider_id, _, _ = PROVIDERS[provider_name]
        code = code.strip().rstrip("*").strip()
        availability = "retired" if status == "Retired" or code in RETIRED_CODES else (
            "retiring" if status == "Retiring" or code in RETIRING_CODES else "available"
        )
        exams[(provider_id, code)] = {
            "provider_id": provider_id,
            "exam_code": code,
            "catalog_key": code.lower(),
            "name": name.strip(),
            "level": (level or "Other").strip(),
            "availability": availability,
        }

    for group in source.get("awsCredentialGroups", []):
        for item in group.get("items", []):
            put("AWS", item.get("code"), item["name"], group["level"], item.get("status"))
    for item in source.get("retiredAwsCredentials", []):
        put("AWS", item.get("code"), item["name"], "Retired", "Retired")

    for area in source.get("microsoftCredentialGroups", []):
        for level in area.get("levels", []):
            for item in level.get("items", []):
                if item.get("kind") in ("Training", "Applied skill"):
                    continue
                code = item.get("code")
                if not code:
                    continue
                status = "Retired" if code in RETIRED_CODES else (
                    "Retiring" if code in RETIRING_CODES else None
                )
                put("Microsoft Azure", code, item["name"], level["name"], status)

    # Microsoft Learn's current Azure catalog includes exams added after the
    # frontend's credential snapshot. Keep retired Azure-adjacent exams visible.
    microsoft_current = [
        ("AI-500", "Designing and Implementing Multi-Agent AI Solutions", "Advanced", None),
        ("AI-901", "Microsoft Azure AI Fundamentals", "Beginner", None),
        ("AI-103", "Azure AI Apps and Agents Developer Associate", "Associate", None),
        ("AI-200", "Azure AI Cloud Developer Associate", "Associate", None),
        ("AI-300", "Operationalizing Machine Learning and Generative AI Solutions", "Advanced", None),
        ("AZ-802", "Administering Windows Server", "Intermediate", None),
        ("DP-600", "Implementing Analytics Solutions Using Microsoft Fabric", "Associate", None),
        ("DP-700", "Microsoft Certified: Fabric Data Engineer Associate", "Associate", None),
        ("AZ-800", "Administering Windows Server Hybrid Core Infrastructure", "Associate", "Retired"),
        ("AZ-801", "Configuring Windows Server Hybrid Advanced Services", "Associate", "Retired"),
        ("MB-335", "Dynamics 365 Supply Chain Management Functional Consultant Expert", "Expert", "Retired"),
    ]
    for code, name, level, status in microsoft_current:
        put("Microsoft Azure", code, name, level, status)

    # Make every code used by an Azure learning-path journey available to the
    # practice-test catalog, including newer codes absent from the UI snapshot.
    for journey in source.get("journeys", []):
        if journey.get("provider") != "Microsoft Azure":
            continue
        for step in journey.get("steps", []):
            code = step.get("exam", "").strip()
            if not re.fullmatch(r"[A-Z]{2,}-[0-9]{3}", code):
                continue
            if ("azure", code) not in exams:
                put("Microsoft Azure", code, step["name"], "Azure Learning Path")

    # AWS's business beta is absent from the older UI source. SAP-C03 is
    # published but registration has not opened yet, so list it as unavailable.
    put("AWS", "AIB-C01", "AWS Certified AI Business Strategist", "Business")
    exams[("aws", "SAP-C03")] = {
        "provider_id": "aws", "exam_code": "SAP-C03", "catalog_key": "sap-c03",
        "name": "AWS Certified Solutions Architect – Professional (SAP-C03)",
        "level": "Professional", "availability": "unavailable",
    }

    # Google Cloud certification exams do not have official numeric codes.
    # Keep an internal stable key and leave exam_code null instead of inventing
    # a GCP-* exam code from a learning-path label.
    google_catalog = [
        ("cloud-digital-leader", "Cloud Digital Leader", "Foundational"),
        ("generative-ai-leader", "Generative AI Leader", "Foundational"),
        ("associate-cloud-engineer", "Associate Cloud Engineer", "Associate"),
        ("associate-google-workspace-administrator", "Associate Google Workspace Administrator", "Associate"),
        ("associate-data-practitioner", "Associate Data Practitioner", "Associate"),
        ("professional-cloud-architect", "Professional Cloud Architect", "Professional"),
        ("professional-cloud-database-engineer", "Professional Cloud Database Engineer", "Professional"),
        ("professional-cloud-developer", "Professional Cloud Developer", "Professional"),
        ("professional-data-engineer", "Professional Data Engineer", "Professional"),
        ("professional-cloud-devops-engineer", "Professional Cloud DevOps Engineer", "Professional"),
        ("professional-cloud-security-engineer", "Professional Cloud Security Engineer", "Professional"),
        ("professional-cloud-network-engineer", "Professional Cloud Network Engineer", "Professional"),
        ("professional-machine-learning-engineer", "Professional Machine Learning Engineer", "Professional"),
        ("professional-security-operations-engineer", "Professional Security Operations Engineer", "Professional"),
    ]
    for key, name, level in google_catalog:
        exams[("google-cloud", key)] = {
            "provider_id": "google-cloud", "exam_code": None,
            "catalog_key": key, "name": name, "level": level,
            "availability": "available",
        }
    return list(exams.values())


def seed(provider_ids: set[str] | None = None) -> None:
    source = export_frontend_catalog()
    exams = exam_catalog(source)
    if provider_ids is not None:
        exams = [record for record in exams if record["provider_id"] in provider_ids]
    if not exams:
        raise SystemExit("No supported exam records were found in frontend catalogs.")
    db = SessionLocal()
    try:
        for _, (provider_id, slug, name) in PROVIDERS.items():
            if db.get(m.Provider, provider_id) is None:
                db.add(m.Provider(id=provider_id, slug=slug, name=name))
        db.flush()

        exam_rows = []
        for record in exams:
            row = db.scalar(select(m.CertificationExam).where(
                m.CertificationExam.provider_id == record["provider_id"],
                m.CertificationExam.catalog_key == record["catalog_key"],
            ))
            if row is None and record["exam_code"] is None:
                # Adopt existing synthetic Google keys by matching the displayed
                # official title; this is an update, not a delete/reinsert.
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
            exam_rows.append(row)
        db.flush()

        # Demo exam rows are never part of the supported catalog.
        for row in db.scalars(select(m.CertificationExam).where(
            m.CertificationExam.exam_code.in_({"SYNTH-MOCK-001", "SYNTH-DEMO-001"})
        )).all():
            row.availability = "unavailable"

        # Retain obsolete fabricated Google exam identifiers for audit/history,
        # but do not present them as current catalog entries.
        official_google_keys = {record["catalog_key"] for record in exams
                                if record["provider_id"] == "google-cloud"}
        for row in db.scalars(select(m.CertificationExam).where(
            m.CertificationExam.provider_id == "google-cloud"
        )).all():
            if row.catalog_key not in official_google_keys:
                row.availability = "unavailable"

        db.commit()
        print(f"Synchronized {len(exams)} exam catalog entries. No questions or question banks were generated.")
    except Exception:
        db.rollback()
        raise
    finally:
        db.close()


if __name__ == "__main__":
    seed()
