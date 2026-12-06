"""Bootstrap the baseline frontend catalog and curated topic quiz records."""

import json, os, re, subprocess, tempfile
from datetime import datetime
from pathlib import Path
from urllib.parse import quote
from sqlalchemy import select, delete, func
from app.database.session import SessionLocal
from app import models as m


def find_frontend():
    configured = os.getenv("FRONTEND_SOURCE")
    if configured:
        return Path(configured).resolve()
    for candidate in (
        Path(__file__).resolve().parents[2] / "frontend",
        Path(__file__).resolve().parents[2].parent / "certification",
        Path(__file__).resolve().parents[2] / "certification",
    ):
        if (candidate / "src/data.ts").exists():
            return candidate
    return (Path(__file__).resolve().parents[2] / "certification").resolve()


FRONTEND = find_frontend()
ESBUILD = FRONTEND / "node_modules/.bin/esbuild"


def parse_status_date(value):
    if not value:
        return None
    match = re.search(r"([A-Z][a-z]+\s+\d{1,2},\s+\d{4})", value)
    if not match:
        return None
    for pattern in ("%B %d, %Y", "%b %d, %Y"):
        try:
            return datetime.strptime(match.group(1), pattern).date()
        except ValueError:
            continue
    return None


def bundle(source: Path, target: Path):
    subprocess.run(
        [
            str(ESBUILD),
            str(source),
            "--bundle",
            "--platform=node",
            "--format=esm",
            f"--outfile={target}",
        ],
        check=True,
        cwd=FRONTEND,
    )


def main():
    if not FRONTEND.exists() or not ESBUILD.exists():
        raise SystemExit(f"Frontend source or esbuild not found: {FRONTEND}")
    with tempfile.TemporaryDirectory() as temp:
        root = Path(temp)
        data = root / "data.mjs"
        journeys = root / "journeys.mjs"
        aws = root / "aws.mjs"
        microsoft = root / "microsoft.mjs"
        bundle(FRONTEND / "src/data.ts", data)
        bundle(FRONTEND / "src/pathData.ts", journeys)
        bundle(FRONTEND / "src/awsCredentials.ts", aws)
        bundle(FRONTEND / "src/microsoftCredentials.ts", microsoft)
        raw = subprocess.check_output(
            [
                "node",
                str(Path(__file__).with_name("export_frontend.mjs")),
                str(data),
                str(journeys),
                str(aws),
                str(microsoft),
            ],
            text=True,
        )
    source = json.loads(raw)
    db = SessionLocal()
    try:
        catalog_initialized = (
            db.scalar(select(m.CertificationPath.id).limit(1)) is not None
            or db.scalar(select(m.CredentialCategory.id).limit(1)) is not None
        )
        providers = {
            "AWS": ("aws", "aws"),
            "Microsoft Azure": ("azure", "microsoft-azure"),
            "Google Cloud": ("google-cloud", "google-cloud"),
        }
        for name, (pid, slug) in providers.items():
            if not db.get(m.Provider, pid):
                db.add(m.Provider(id=pid, slug=slug, name=name))
        db.flush()
        seen_topics = {}
        quiz_by_topic = {}
        # Keep the curated Azure lesson paths available even when the companion
        # frontend no longer carries its original static path catalog.
        azure_catalog = json.loads(
            (Path(__file__).with_name("azure_learning_paths.json")).read_text()
        )
        azure_topic_quizzes = json.loads(
            (Path(__file__).with_name("azure_topic_quizzes.json")).read_text()
        )
        missing_quizzes = []
        for path in azure_catalog:
            for topic in path["topics"]:
                topic["questions"] = azure_topic_quizzes.get(topic["id"], [])
                if not topic["questions"]:
                    missing_quizzes.append(topic["id"])
        if missing_quizzes:
            raise RuntimeError(
                "Azure catalog topics are missing quiz questions: "
                + ", ".join(missing_quizzes)
            )
        certifications = source.get("certifications") or []
        by_path_id = {path["id"]: path for path in certifications}
        by_path_id.update({path["id"]: path for path in azure_catalog})
        certifications = list(by_path_id.values())
        source["certifications"] = certifications
        for path_position, path in enumerate(certifications):
            provider_id = providers[path["provider"]][0]
            row = db.get(m.CertificationPath, path["id"])
            if row is None and catalog_initialized:
                # A deleted catalog path is an administrator decision. Do not
                # recreate it on a later import or application restart.
                continue
            if not row:
                row = m.CertificationPath(id=path["id"], slug=path["id"])
                db.add(row)
                row.is_published = True
            row.provider_id = provider_id
            row.name = path["name"]
            row.level = path["level"]
            row.description = path["description"]
            row.estimated_hours = path["hours"]
            row.position = path_position
            # Rebuild ordered links as a set so moving/replacing topics cannot
            # collide with the unique (path_id, position) constraint mid-flush.
            db.execute(
                delete(m.PathTopic).where(m.PathTopic.path_id == path["id"])
            )
            for pos, topic in enumerate(path["topics"]):
                tid = topic["id"]
                if tid not in seen_topics:
                    tr = db.get(m.Topic, tid)
                    if not tr:
                        tr = m.Topic(id=tid, slug=tid)
                        db.add(tr)
                    tr.title = topic["title"]
                    tr.duration_minutes = int(topic["duration"].split()[0])
                    tr.summary = topic["summary"]
                    tr.example = topic.get("example", topic["summary"])
                    tr.simple_explanation = topic.get("simple", topic["summary"])
                    tr.simple_example = topic.get("simpleExample", topic.get("example", topic["summary"]))
                    db.flush()
                    db.execute(delete(m.TopicTerm).where(m.TopicTerm.topic_id == tid))
                    db.execute(
                        delete(m.DocumentationLink).where(
                            m.DocumentationLink.topic_id == tid
                        )
                    )
                    for i, term in enumerate(topic.get("keyTerms", [])):
                        db.add(m.TopicTerm(topic_id=tid, term=term, position=i))
                    docs = topic.get("docs", [])
                    if isinstance(docs, str):
                        docs = [{"provider": "Microsoft Azure", "title": "Microsoft Learn", "topic": topic["title"], "url": docs, "sample": False}]
                    for i, link in enumerate(docs):
                        db.add(
                            m.DocumentationLink(
                                topic_id=tid,
                                provider_id=providers[link["provider"]][0],
                                title=link["title"],
                                topic_label=link["topic"],
                                url=link["url"],
                                is_sample=link["sample"],
                                position=i,
                            )
                        )
                    seen_topics[tid] = tr
                db.add(
                    m.PathTopic(
                        path_id=path["id"],
                        topic_id=tid,
                        position=pos,
                        is_required=True,
                    )
                )
                if tid not in quiz_by_topic:
                    quiz = db.scalar(
                        select(m.Quiz).where(
                            m.Quiz.topic_id == tid,
                            m.Quiz.title == f"{topic['title']} practice quiz",
                            m.Quiz.status == "published",
                        )
                    )
                    if quiz is None:
                        quiz = m.Quiz(
                            topic_id=tid,
                            title=f"{topic['title']} practice quiz",
                            status="published",
                            version=1,
                        )
                        db.add(quiz)
                        db.flush()
                    quiz_by_topic[tid] = quiz
                if not db.scalar(
                    select(m.Question.id)
                    .where(m.Question.quiz_id == quiz_by_topic[tid].id)
                    .limit(1)
                ):
                    quiz = quiz_by_topic[tid]
                    for qpos, q in enumerate(topic.get("questions", [])):
                        question = m.Question(
                            quiz_id=quiz.id,
                            topic_id=tid,
                            kind=(
                                "scenario"
                                if q["kind"] == "Scenario"
                                else "multiple_choice"
                            ),
                            prompt=q["prompt"],
                            explanation=q["explanation"],
                            concept=q["concept"],
                            status="published",
                            position=qpos,
                        )
                        db.add(question)
                        db.flush()
                        for opos, text in enumerate(q["options"]):
                            db.add(
                                m.QuestionOption(
                                    question_id=question.id,
                                    option_text=text,
                                    position=opos,
                                    is_correct=opos == q["answer"],
                                )
                            )
        for journey in source["journeys"]:
            provider_id = providers[journey["provider"]][0]
            row = db.get(m.CertificationJourney, journey["id"])
            if row is None:
                row = m.CertificationJourney(
                    id=journey["id"],
                    provider_id=provider_id,
                    area=journey.get("area"),
                    role=journey["role"],
                    title=journey["title"],
                    summary=journey["summary"],
                )
                db.add(row)
            else:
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
            for pos, step in enumerate(journey["steps"]):
                db.add(
                    m.CertificationJourneyStep(
                        journey_id=journey["id"],
                        position=pos,
                        name=step["name"],
                        exam=step["exam"],
                        note=step["note"],
                        url=step["url"],
                        is_optional=step.get("optional", False),
                        is_required=step.get("required", False),
                    )
                )
        categories = {}
        category_position = 0
        # Existing credential categories mark the catalog as initialized.
        # Missing credential rows after that point may have been deliberately
        # removed by an administrator, so imports must not recreate them.
        credential_catalog_initialized = db.scalar(
            select(m.CredentialCategory.id).limit(1)
        ) is not None

        def put_category(
            provider_id,
            area,
            level,
            items,
            status_map=None,
            retiring_map=None,
            retired_group=False,
        ):
            nonlocal category_position
            key = (provider_id, area, level)
            category = db.scalar(
                select(m.CredentialCategory).where(
                    m.CredentialCategory.provider_id == provider_id,
                    m.CredentialCategory.area == area,
                    m.CredentialCategory.level == level,
                )
            )
            if category is None:
                category = m.CredentialCategory(
                    provider_id=provider_id,
                    area=area,
                    level=level,
                    position=category_position,
                )
                db.add(category)
            category.position = category_position
            db.flush()
            category_position += 1
            existing_credentials = db.scalars(
                select(m.Credential).where(m.Credential.category_id == category.id)
            ).all()
            # Preserve credential UUIDs across imports. Path links, learner-earned
            # records, and curated roadmaps reference those IDs.
            by_identity = {}
            for existing in existing_credentials:
                by_identity.setdefault((existing.code, existing.name), []).append(existing)
            seen_ids = set()
            for pos, item in enumerate(items):
                code = item.get("code")
                status = (
                    "retired"
                    if retired_group
                    or item.get("status") == "Retired"
                    or (code and status_map and code in status_map)
                    else (
                        "retiring"
                        if item.get("status") == "Retiring"
                        or (code and retiring_map and code in retiring_map)
                        else "check_availability"
                    )
                )
                status_note = (
                    (status_map.get(code) if code and status_map else None)
                    or (retiring_map.get(code) if code and retiring_map else None)
                    or item.get("status")
                    or None
                )
                # Keep absent source URLs NULL; do not invent provider links.
                matches = by_identity.get((code, item["name"]), [])
                if not matches and credential_catalog_initialized:
                    continue
                credential = matches.pop(0) if matches else m.Credential(
                    category_id=category.id, code=code, name=item["name"],
                    position=pos,
                )
                credential.category_id = category.id
                credential.code = code
                credential.name = item["name"]
                credential.url = item.get("url")
                credential.note = item.get("note")
                credential.kind = item.get("kind")
                credential.status = status
                credential.status_note = status_note
                credential.status_effective_at = (
                    parse_status_date(status_note) or parse_status_date(item.get("note"))
                )
                credential.position = pos
                seen_ids.add(credential.id)
                db.add(credential)
            # Keep old catalog identities for learner histories and mark them
            # retired rather than deleting referenced credentials.
            for existing in existing_credentials:
                if existing.id not in seen_ids:
                    existing.status = "retired"
                    existing.status_note = "No longer present in the imported catalog"

        for position, group in enumerate(source["awsCredentialGroups"]):
            put_category("aws", group["level"], "", group["items"])
        put_category(
            "aws",
            "Retired exam · reference only",
            "",
            source["retiredAwsCredentials"],
            retired_group=True,
        )
        for area in source["microsoftCredentialGroups"]:
            for level in area["levels"]:
                put_category(
                    "azure",
                    area["area"],
                    level["name"],
                    level["items"],
                    source["retiredMicrosoftExams"],
                    source["retiringMicrosoftExams"],
                )

        # Attach the exam credentials to the Azure learning paths themselves.
        # Journey steps are useful guidance, but the path API's `credentials`
        # array is backed by path_credentials and needs its own links.
        path_exam_links = {
            "azure-fundamentals": ("azure", "AZ-900", "Azure Fundamentals", "https://learn.microsoft.com/en-us/credentials/certifications/azure-fundamentals/"),
            "azure-administrator": ("azure", "AZ-104", "Azure Administrator Associate", "https://learn.microsoft.com/en-us/credentials/certifications/azure-administrator/"),
            "azure-solutions-architect": ("azure", "AZ-305", "Azure Solutions Architect Expert", "https://learn.microsoft.com/en-us/credentials/certifications/azure-solutions-architect/"),
            "azure-data-engineer": ("azure", "DP-750", "Azure Databricks Data Engineer Associate", "https://learn.microsoft.com/en-us/credentials/certifications/implementing-data-engineering-solutions-using-azure-databricks/"),
            "azure-data-fabric": ("azure", "DP-700", "Fabric Data Engineer Associate", "https://learn.microsoft.com/en-us/credentials/certifications/fabric-data-engineer-associate/"),
            "azure-ai-engineer": ("azure", "AI-103", "Azure AI Apps and Agents Developer Associate", "https://learn.microsoft.com/en-us/credentials/certifications/exams/ai-103/"),
            "azure-developer": ("azure", "AI-200", "Azure AI Cloud Developer Associate", "https://learn.microsoft.com/en-us/credentials/certifications/azure-ai-cloud-developer-associate/"),
            "azure-devops": ("azure", "AZ-400", "DevOps Engineer Expert", "https://learn.microsoft.com/en-us/credentials/certifications/devops-engineer/"),
            "aws-practitioner": ("aws", "CLF-C02", "AWS Certified Cloud Practitioner", "https://aws.amazon.com/certification/certified-cloud-practitioner/"),
            "aws-architect": ("aws", "SAA-C03", "AWS Certified Solutions Architect – Associate", "https://aws.amazon.com/certification/certified-solutions-architect-associate/"),
            "gcp-digital-leader": ("google-cloud", None, "Cloud Digital Leader", "https://cloud.google.com/learn/certification/cloud-digital-leader"),
        }
        journey_step_by_code = {}
        for step in db.scalars(
            select(m.CertificationJourneyStep)
            .join(m.CertificationJourney)
            .where(m.CertificationJourney.provider_id == "azure")
            .order_by(m.CertificationJourneyStep.position)
        ):
            if re.fullmatch(r"[A-Z]{2,}-[0-9]{3}", step.exam):
                journey_step_by_code.setdefault(step.exam, step)

        for path_id, (path_provider_id, code, name, url) in path_exam_links.items():
            if catalog_initialized:
                # Default links are bootstrap content. Preserve administrator
                # link changes and removals after the first catalog import.
                continue
            path = db.get(m.CertificationPath, path_id)
            if path is None:
                continue
            step = journey_step_by_code.get(code)
            if step is not None and path_provider_id == "azure":
                name, url = step.name, step.url
            credential = db.scalar(
                select(m.Credential)
                .join(m.CredentialCategory)
                .where(
                    m.CredentialCategory.provider_id == path_provider_id,
                    m.Credential.code == code if code else m.Credential.name == name,
                )
                .limit(1)
            )
            db.execute(
                delete(m.PathCredential).where(m.PathCredential.path_id == path_id)
            )
            if credential is None:
                extra_category = db.scalar(
                    select(m.CredentialCategory).where(
                        m.CredentialCategory.provider_id == path_provider_id,
                        m.CredentialCategory.area == "Learning path credentials",
                        m.CredentialCategory.level == "",
                    )
                )
                if extra_category is None:
                    last_position = db.scalar(
                        select(func.max(m.CredentialCategory.position)).where(
                            m.CredentialCategory.provider_id == path_provider_id
                        )
                    )
                    extra_category = m.CredentialCategory(
                        provider_id=path_provider_id,
                        area="Learning path credentials",
                        level="",
                        position=(last_position if last_position is not None else -1) + 1,
                    )
                    db.add(extra_category)
                    db.flush()
                credential = m.Credential(
                    category_id=extra_category.id,
                    code=code,
                    name=name,
                    url=url,
                    note="Target certification for the Azure learning path",
                    status="current",
                    position=0,
                )
                db.add(credential)
                db.flush()
            db.add(
                m.PathCredential(
                    path_id=path_id,
                    credential_id=credential.id,
                    position=0,
                    is_primary=True,
                )
            )

        db.execute(
            delete(m.CredentialPathway).where(m.CredentialPathway.provider_id == "aws")
        )
        for position, area in enumerate(source["awsCredentialAreas"]):
            pathway = m.CredentialPathway(
                provider_id="aws", title=area["title"], position=position
            )
            db.add(pathway)
            db.flush()
            for step_position, label in enumerate(area["steps"]):
                db.add(
                    m.CredentialPathwayStep(
                        pathway_id=pathway.id, position=step_position, label=label
                    )
                )
        db.commit()
        azure_path_count = db.scalar(
            select(func.count()).select_from(m.CertificationPath).where(
                m.CertificationPath.provider_id == "azure",
                m.CertificationPath.is_published.is_(True),
            )
        ) or 0
        azure_topic_count = db.scalar(
            select(func.count())
            .select_from(m.PathTopic)
            .join(m.CertificationPath, m.CertificationPath.id == m.PathTopic.path_id)
            .where(
                m.CertificationPath.provider_id == "azure",
                m.CertificationPath.is_published.is_(True),
            )
        ) or 0
        azure_exam_links = db.scalar(
            select(func.count())
            .select_from(m.PathCredential)
            .join(m.CertificationPath, m.CertificationPath.id == m.PathCredential.path_id)
            .where(m.CertificationPath.provider_id == "azure")
        ) or 0
        azure_exam_codes = db.scalars(
            select(m.Credential.code)
            .join(m.PathCredential, m.PathCredential.credential_id == m.Credential.id)
            .join(m.CertificationPath, m.CertificationPath.id == m.PathCredential.path_id)
            .where(m.CertificationPath.provider_id == "azure", m.Credential.code.is_not(None))
            .distinct()
            .order_by(m.Credential.code)
        ).all()
        print(
            f"Imported {len(providers)} providers, {len(certifications)} paths, "
            f"{len(seen_topics)} topics, {len(source['journeys'])} journeys, "
            f"{len(quiz_by_topic)} source quizzes and credential directory data. "
            f"Published Azure catalog: {azure_path_count} paths, "
            f"{azure_topic_count} linked topics, {azure_exam_links} exam links "
            f"({', '.join(azure_exam_codes)}), "
            f"{sum(len(topic['questions']) for path in azure_catalog for topic in path['topics'])} "
            f"curated topic quiz questions."
        )
    except Exception:
        db.rollback()
        raise
    finally:
        db.close()
    # Course-topic quizzes are imported above. Certification exam question
    # banks live in separate tables, so seed the Azure practice exams here too.
    from scripts.seed_practice_tests import seed as seed_practice_tests

    seed_practice_tests({"azure"})


if __name__ == "__main__":
    main()
