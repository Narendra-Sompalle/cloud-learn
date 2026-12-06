"""Seed current AWS and Google Cloud certification paths."""

import uuid

from alembic import op
import sqlalchemy as sa


revision = "0053_crosscloud_catalog"
down_revision = "0052_azure_journeys"
branch_labels = None
depends_on = None


AZ = "https://learn.microsoft.com/en-us/credentials/certifications"
AWS = "https://aws.amazon.com/certification"
GCP = "https://cloud.google.com/learn/certification"


JOURNEYS = [
    # Additional Azure paths completing the infrastructure and Fabric routes.
    {
        "id": "azure-admin", "provider": "azure", "area": "Cloud & infrastructure",
        "role": "Administrator", "title": "Start with Azure administration",
        "summary": "Build cloud foundations, then learn to manage real Azure environments.",
        "steps": [
            ("Azure Fundamentals", "AZ-900", "Optional beginner foundation in cloud concepts and Azure services.", f"{AZ}/azure-fundamentals/", True, False),
            ("Azure Administrator Associate", "AZ-104", "Learn identity, storage, compute, networking, monitoring, and governance.", f"{AZ}/azure-administrator/", False, False),
        ],
    },
    {
        "id": "azure-architect", "provider": "azure", "area": "Cloud & infrastructure",
        "role": "Solution Architect", "title": "Grow into Azure architecture",
        "summary": "Build Azure operations experience, then progress to designing complete cloud solutions.",
        "steps": [
            ("Azure Fundamentals", "AZ-900", "Optional foundation for learners who are new to Azure.", f"{AZ}/azure-fundamentals/", True, False),
            ("Azure Administrator Associate", "AZ-104", "Useful operational foundation before architect-level design.", f"{AZ}/azure-administrator/", True, False),
            ("Azure Solutions Architect Expert", "AZ-305", "Design secure, resilient, and well-governed Azure solutions.", f"{AZ}/azure-solutions-architect/", False, False),
        ],
    },
    {
        "id": "azure-data-fabric", "provider": "azure", "area": "Data engineering",
        "role": "Data Engineer · Fabric", "title": "Build a Microsoft Fabric data path",
        "summary": "Choose this route for data teams working with Microsoft Fabric. DP-203 has retired.",
        "steps": [
            ("Azure Data Fundamentals", "DP-900", "Optional foundation in data concepts and Azure data services.", f"{AZ}/azure-data-fundamentals/", True, False),
            ("Fabric Data Engineer Associate", "DP-700", "Focus on data ingestion, transformation, orchestration, and analytics with Fabric.", f"{AZ}/fabric-data-engineer-associate/", False, False),
        ],
    },
    # Current AWS credentials and role-oriented routes. Exam versions reflect
    # AWS's published 2026 transitions; the optional steps are recommendations.
    {
        "id": "aws-cloudops", "provider": "aws", "area": "Cloud operations",
        "role": "Cloud Engineer", "title": "Start with AWS cloud operations",
        "summary": "Learn cloud basics, then deploy, manage, and operate AWS workloads.",
        "steps": [
            ("AWS Certified Cloud Practitioner", "CLF-C02", "Optional overview of AWS cloud concepts and services.", f"{AWS}/certified-cloud-practitioner/", True, False),
            ("AWS Certified CloudOps Engineer – Associate", "SOA-C03", "Current operations credential for deploying, managing, and operating AWS workloads.", f"{AWS}/certified-cloudops-engineer-associate/", False, False),
        ],
    },
    {
        "id": "aws-architect", "provider": "aws", "area": "Architecture",
        "role": "Solutions Architect", "title": "Grow into AWS solutions architecture",
        "summary": "Build broad AWS knowledge, then advance to professional architecture design.",
        "steps": [
            ("AWS Certified Cloud Practitioner", "CLF-C02", "Optional foundation for learners new to cloud.", f"{AWS}/certified-cloud-practitioner/", True, False),
            ("AWS Certified Solutions Architect – Associate", "SAA-C03", "Design secure, resilient, cost-aware AWS systems.", f"{AWS}/certified-solutions-architect-associate/", False, False),
            ("AWS Certified Solutions Architect – Professional", "SAP-C03", "Advanced architecture route; AWS recommends at least two years of hands-on experience.", f"{AWS}/certified-solutions-architect-professional/", False, False),
        ],
    },
    {
        "id": "aws-data", "provider": "aws", "area": "Data engineering",
        "role": "Data Engineer", "title": "Build an AWS data engineering path",
        "summary": "Learn AWS fundamentals, then specialize in data pipelines and data stores.",
        "steps": [
            ("AWS Certified Cloud Practitioner", "CLF-C02", "Optional overview of AWS services.", f"{AWS}/certified-cloud-practitioner/", True, False),
            ("AWS Certified Data Engineer – Associate", "DEA-C01", "Implement data pipelines and optimize data stores, cost, and performance.", f"{AWS}/certified-data-engineer-associate/", False, False),
        ],
    },
    {
        "id": "aws-developer", "provider": "aws", "area": "Application development",
        "role": "Developer", "title": "Build cloud applications on AWS",
        "summary": "Start with AWS basics, then develop, deploy, and debug cloud applications.",
        "steps": [
            ("AWS Certified Cloud Practitioner", "CLF-C02", "Optional cloud overview.", f"{AWS}/certified-cloud-practitioner/", True, False),
            ("AWS Certified Developer – Associate", "DVA-C03", "Updated developer exam; DVA-C02 has a November 30, 2026 last testing date.", f"{AWS}/certified-developer-associate/", False, False),
        ],
    },
    {
        "id": "aws-ai", "provider": "aws", "area": "AI & machine learning",
        "role": "AI / ML Engineer", "title": "Move into AWS machine learning and generative AI",
        "summary": "Choose an AI foundation, then build skills in production ML and generative AI development.",
        "steps": [
            ("AWS Certified AI Practitioner", "AIF-C01", "Optional foundation in AI, machine learning, and generative AI concepts.", f"{AWS}/certified-ai-practitioner/", True, False),
            ("AWS Certified Machine Learning Engineer – Associate", "MLA-C02 (beta)", "Updated beta exam for implementing, deploying, and maintaining ML and generative AI solutions.", f"{AWS}/certified-machine-learning-engineer-associate/", False, False),
            ("AWS Certified Generative AI Developer – Professional", "AIP-C01", "Advanced route for production generative AI applications; AWS recommends substantial hands-on experience.", f"{AWS}/certified-generative-ai-developer-professional/", False, False),
        ],
    },
    {
        "id": "aws-devops", "provider": "aws", "area": "DevOps",
        "role": "DevOps Engineer", "title": "Build an AWS DevOps career path",
        "summary": "Develop application or operations skills, then advance into professional AWS DevOps.",
        "steps": [
            ("AWS Certified Cloud Practitioner", "CLF-C02", "Optional cloud foundation.", f"{AWS}/certified-cloud-practitioner/", True, False),
            ("AWS Certified Developer or CloudOps Engineer – Associate", "DVA-C03 or SOA-C03", "Suggested preparation route; AWS does not require a prior certification for the Professional exam.", f"{AWS}/certification/", True, False),
            ("AWS Certified DevOps Engineer – Professional", "DOP-C02", "Advanced skills in provisioning, operating, and managing distributed AWS applications.", f"{AWS}/certified-devops-engineer-professional/", False, False),
        ],
    },
    {
        "id": "aws-security", "provider": "aws", "area": "Security",
        "role": "Security Engineer", "title": "Specialize in AWS security",
        "summary": "Build AWS experience, then validate advanced cloud security expertise.",
        "steps": [
            ("AWS Certified Security – Specialty", "SCS-C03", "Validate advanced skills securing AWS workloads and applications.", f"{AWS}/certified-security-specialty/", False, False),
        ],
    },
    {
        "id": "aws-network", "provider": "aws", "area": "Networking",
        "role": "Network Engineer", "title": "Specialize in AWS networking",
        "summary": "Validate advanced AWS and hybrid network architecture skills before the credential retires.",
        "steps": [
            ("AWS Certified Advanced Networking – Specialty", "ANS-C01", "Scheduled to retire December 31, 2026. Confirm exam availability before planning this route.", f"{AWS}/certified-advanced-networking-specialty/", False, False),
        ],
    },
    # Google Cloud publishes role certifications and learning paths rather than
    # required credential ladders; foundation steps are explicitly optional.
    {
        "id": "gcp-engineer", "provider": "google-cloud", "area": "Cloud & infrastructure",
        "role": "Cloud Engineer", "title": "Start with Google Cloud engineering",
        "summary": "Learn the platform, then deploy, secure, and operate cloud projects.",
        "steps": [
            ("Cloud Digital Leader", "Foundational", "Optional overview; Google lists no exam prerequisite.", f"{GCP}/cloud-digital-leader", True, False),
            ("Associate Cloud Engineer", "Associate", "Deploy and secure applications, services, and infrastructure on Google Cloud.", f"{GCP}/cloud-engineer", False, False),
        ],
    },
    {
        "id": "gcp-architect", "provider": "google-cloud", "area": "Architecture",
        "role": "Cloud Architect", "title": "Grow into Google Cloud architecture",
        "summary": "Build cloud vocabulary, then advance to designing and managing enterprise solutions.",
        "steps": [
            ("Cloud Digital Leader", "Foundational", "Optional cloud foundation; no prerequisite is required.", f"{GCP}/cloud-digital-leader", True, False),
            ("Professional Cloud Architect", "Professional", "For experienced practitioners designing business-aligned Google Cloud systems.", f"{GCP}/cloud-architect", False, False),
        ],
    },
    {
        "id": "gcp-database", "provider": "google-cloud", "area": "Data & databases",
        "role": "Database Engineer", "title": "Build a Google Cloud database engineering path",
        "summary": "Prepare to design, migrate, and operate cloud database solutions.",
        "steps": [("Professional Cloud Database Engineer", "Professional", "Validate database design, migration, and operations skills on Google Cloud.", f"{GCP}/cloud-database-engineer", False, False)],
    },
    {
        "id": "gcp-developer", "provider": "google-cloud", "area": "Application development",
        "role": "Cloud Developer", "title": "Build applications on Google Cloud",
        "summary": "Develop and deploy scalable applications using Google Cloud services.",
        "steps": [
            ("Cloud Digital Leader", "Foundational", "Optional platform overview.", f"{GCP}/cloud-digital-leader", True, False),
            ("Professional Cloud Developer", "Professional", "For developers building scalable applications on Google Cloud.", f"{GCP}/cloud-developer", False, False),
        ],
    },
    {
        "id": "gcp-data", "provider": "google-cloud", "area": "Data engineering",
        "role": "Data Engineer", "title": "Build a Google Cloud data path",
        "summary": "Start with data fundamentals, then specialize in production data systems.",
        "steps": [
            ("Associate Data Practitioner", "Associate", "Optional starting point for data concepts and Google Cloud tools.", f"{GCP}/data-practitioner", True, False),
            ("Professional Data Engineer", "Professional", "Design, build, and operationalize data processing systems.", f"{GCP}/data-engineer", False, False),
        ],
    },
    {
        "id": "gcp-devops", "provider": "google-cloud", "area": "DevOps & reliability",
        "role": "Cloud DevOps Engineer", "title": "Build a Google Cloud DevOps path",
        "summary": "Learn cloud operations, then specialize in delivery, reliability, observability, and cost.",
        "steps": [
            ("Associate Cloud Engineer", "Associate", "Optional hands-on foundation; Google lists no exam prerequisite.", f"{GCP}/cloud-engineer", True, False),
            ("Professional Cloud DevOps Engineer", "Professional", "The English exam update launches November 23, 2026; check the current exam guide before booking.", f"{GCP}/cloud-devops-engineer", False, False),
        ],
    },
    {
        "id": "gcp-security", "provider": "google-cloud", "area": "Security",
        "role": "Cloud Security Engineer", "title": "Specialize in Google Cloud security",
        "summary": "Develop expertise in designing, implementing, and managing secure cloud infrastructure.",
        "steps": [("Professional Cloud Security Engineer", "Professional", "Validate cloud security design and implementation skills.", f"{GCP}/cloud-security-engineer", False, False)],
    },
    {
        "id": "gcp-network", "provider": "google-cloud", "area": "Networking",
        "role": "Cloud Network Engineer", "title": "Specialize in Google Cloud networking",
        "summary": "Design, implement, and manage Google Cloud network architectures.",
        "steps": [("Professional Cloud Network Engineer", "Professional", "Validate network design and implementation skills.", f"{GCP}/cloud-network-engineer", False, False)],
    },
    {
        "id": "gcp-ml", "provider": "google-cloud", "area": "AI & machine learning",
        "role": "Machine Learning Engineer", "title": "Move into Google Cloud machine learning",
        "summary": "Build and operationalize machine learning solutions on Google Cloud.",
        "steps": [("Professional Machine Learning Engineer", "Professional", "Design, build, productionize, and optimize ML models and AI solutions.", f"{GCP}/machine-learning-engineer", False, False)],
    },
    {
        "id": "gcp-secops", "provider": "google-cloud", "area": "Security",
        "role": "Security Operations Engineer", "title": "Specialize in Google Cloud security operations",
        "summary": "Develop threat detection, investigation, and response skills with Google Cloud security tools.",
        "steps": [("Professional Security Operations Engineer", "Professional", "A refreshed English exam launches November 24, 2026; check the latest guide before booking.", f"{GCP}/security-operations-engineer", False, False)],
    },
    {
        "id": "gcp-workspace", "provider": "google-cloud", "area": "Workspace administration",
        "role": "Workspace Administrator", "title": "Build a Google Workspace administration path",
        "summary": "Build practical administration skills for Google Workspace.",
        "steps": [("Associate Google Workspace Administrator", "Associate", "Current Workspace certification; the Professional Workspace Administrator exam retired in 2024.", f"{GCP}/associate-google-workspace-administrator", False, False)],
    },
    {
        "id": "gcp-genai-leader", "provider": "google-cloud", "area": "AI & machine learning",
        "role": "Generative AI Leader", "title": "Build Google Cloud generative AI leadership skills",
        "summary": "Understand generative AI concepts, Google Cloud offerings, and responsible adoption strategies.",
        "steps": [("Generative AI Leader", "Foundational", "Business-level certification; no technical prerequisites are required.", f"{GCP}/generative-ai-leader", False, False)],
    },
]


GOOGLE_CREDENTIALS = [
    ("Foundational", "Cloud Digital Leader", f"{GCP}/cloud-digital-leader", "Broad understanding of Google Cloud products, services, and business use cases."),
    ("Foundational", "Generative AI Leader", f"{GCP}/generative-ai-leader", "Business-level generative AI knowledge; no technical prerequisites."),
    ("Associate", "Associate Cloud Engineer", f"{GCP}/cloud-engineer", "Deploy and secure applications, services, and infrastructure on Google Cloud."),
    ("Associate", "Associate Data Practitioner", f"{GCP}/data-practitioner", "Prepare and ingest data, analyze results, orchestrate pipelines, and manage data."),
    ("Associate", "Associate Google Workspace Administrator", f"{GCP}/associate-google-workspace-administrator", "Configure, administer, and secure Google Workspace environments."),
    ("Professional", "Professional Cloud Architect", f"{GCP}/cloud-architect", "Design and manage secure, scalable Google Cloud solutions."),
    ("Professional", "Professional Cloud Database Engineer", f"{GCP}/cloud-database-engineer", "Design, migrate, and operate database solutions on Google Cloud."),
    ("Professional", "Professional Cloud Developer", f"{GCP}/cloud-developer", "Build scalable applications using Google Cloud services."),
    ("Professional", "Professional Data Engineer", f"{GCP}/data-engineer", "Design, build, and operationalize data processing systems."),
    ("Professional", "Professional Cloud DevOps Engineer", f"{GCP}/cloud-devops-engineer", "Balance delivery speed and reliability across the software lifecycle."),
    ("Professional", "Professional Cloud Security Engineer", f"{GCP}/cloud-security-engineer", "Design and implement security controls for Google Cloud."),
    ("Professional", "Professional Cloud Network Engineer", f"{GCP}/cloud-network-engineer", "Design, implement, and manage Google Cloud network architectures."),
    ("Professional", "Professional Machine Learning Engineer", f"{GCP}/machine-learning-engineer", "Build, deploy, and optimize machine learning solutions."),
    ("Professional", "Professional Security Operations Engineer", f"{GCP}/security-operations-engineer", "Detect, investigate, and respond to security threats with Google Cloud tooling."),
]


AZURE_CREDENTIALS = [
    ("Fundamentals", "AI-901", "Azure AI Fundamentals", f"{AZ}/azure-ai-fundamentals/", "Current foundation credential for Azure AI."),
    ("Associate", "AI-103", "Azure AI Apps and Agents Developer Associate", f"{AZ}/azure-ai-apps-and-agents-developer-associate/", "Build AI applications and agents using Microsoft Foundry and Azure services."),
    ("Associate", "AI-200", "Azure AI Cloud Developer Associate", f"{AZ}/azure-ai-cloud-developer-associate/", "Current Azure application developer route, focused on AI cloud solutions and backend services."),
    ("Associate", "AI-300", "Machine Learning Operations Engineer Associate", f"{AZ}/operationalizing-machine-learning-and-generative-ai-solutions/", "Implement MLOps and GenAIOps solutions on Azure."),
    ("Associate", "SC-500", "Cloud and AI Security Engineer Associate", f"{AZ}/cloud-and-ai-security-engineer/", "Secure cloud and AI workloads across Azure."),
    ("Associate", "DP-700", "Fabric Data Engineer Associate", f"{AZ}/fabric-data-engineer-associate/", "Build data engineering solutions with Microsoft Fabric."),
    ("Associate", "DP-750", "Azure Databricks Data Engineer Associate", f"{AZ}/implementing-data-engineering-solutions-using-azure-databricks/", "Build, govern, and operate data engineering workloads on Azure Databricks."),
    ("Associate", "DP-800", "SQL AI Developer Associate", f"{AZ}/developing-ai-enabled-database-solutions/", "Build AI-enabled solutions across Microsoft SQL platforms."),
    ("Expert", "AZ-401 (beta)", "Agentic DevOps Engineer Expert", f"{AZ}/agentic-devops-engineer-expert/", "Beta certification for AI-assisted DevOps across Azure DevOps and GitHub."),
    ("Expert", "AI-500 (beta)", "Multi-Agent AI Solutions Expert", f"{AZ}/multi-agent-ai-solutions-expert/", "Beta exam for designing and implementing multi-agent AI solutions."),
]


AWS_CREDENTIAL_UPDATES = [
    ("DVA-C02", "DVA-C03", "Updated Developer Associate exam; DVA-C02 testing ends November 30, 2026."),
    ("SAP-C02", "SAP-C03", "Current updated Solutions Architect Professional exam; SAP-C02 testing ended November 17, 2026."),
    ("MLA-C01", "MLA-C02 (beta)", "Updated Machine Learning Engineer Associate exam is in English beta; check AWS for current delivery languages."),
]


def _ensure_provider(bind, provider_id, slug, name):
    existing = bind.execute(sa.text(
        "SELECT id FROM providers WHERE id = :id OR slug = :slug OR name = :name LIMIT 1"
    ), {"id": provider_id, "slug": slug, "name": name}).scalar()
    if existing:
        return existing
    bind.execute(sa.text(
        "INSERT INTO providers (id, slug, name) VALUES (:id, :slug, :name)"
    ), {"id": provider_id, "slug": slug, "name": name})
    return provider_id


def upgrade():
    bind = op.get_bind()
    provider_ids = {
        "azure": _ensure_provider(bind, "azure", "microsoft-azure", "Microsoft Azure"),
        "aws": _ensure_provider(bind, "aws", "aws", "AWS"),
        "google-cloud": _ensure_provider(bind, "google-cloud", "google-cloud", "Google Cloud"),
    }

    for journey in JOURNEYS:
        provider_id = provider_ids[journey["provider"]]
        bind.execute(sa.text("""
            INSERT INTO certification_journeys (id, provider_id, area, role, title, summary)
            VALUES (:id, :provider_id, :area, :role, :title, :summary)
            ON CONFLICT (id) DO UPDATE SET
                provider_id = EXCLUDED.provider_id,
                area = EXCLUDED.area,
                role = EXCLUDED.role,
                title = EXCLUDED.title,
                summary = EXCLUDED.summary
        """), {key: journey[key] for key in ("id", "area", "role", "title", "summary")} | {"provider_id": provider_id})
        bind.execute(sa.text(
            "DELETE FROM certification_journey_steps WHERE journey_id = :journey_id"
        ), {"journey_id": journey["id"]})
        for position, step in enumerate(journey["steps"]):
            name, exam, note, url, optional, required = step
            bind.execute(sa.text("""
                INSERT INTO certification_journey_steps
                    (id, journey_id, position, name, exam, note, url, is_optional, is_required)
                VALUES (:id, :journey_id, :position, :name, :exam, :note, :url, :optional, :required)
            """), {
                "id": uuid.uuid4(), "journey_id": journey["id"],
                "position": position, "name": name, "exam": exam, "note": note,
                "url": url, "optional": optional, "required": required,
            })

    # Add newly introduced Microsoft certifications to the existing Azure
    # credential directory. Older retired records are preserved for history.
    azure_provider_id = provider_ids["azure"]
    for category_position, level in enumerate(("Fundamentals", "Associate", "Expert")):
        category_id = bind.execute(sa.text("""
            SELECT id FROM credential_categories
            WHERE provider_id = :provider_id AND area = 'Azure' AND level = :level
        """), {"provider_id": azure_provider_id, "level": level}).scalar()
        if category_id is None:
            category_id = uuid.uuid4()
            bind.execute(sa.text("""
                INSERT INTO credential_categories (id, provider_id, area, level, position)
                VALUES (:id, :provider_id, 'Azure', :level, :position)
            """), {"id": category_id, "provider_id": azure_provider_id, "level": level, "position": category_position})
        for item_position, (item_level, code, name, url, note) in enumerate(item for item in AZURE_CREDENTIALS if item[0] == level):
            existing_id = bind.execute(sa.text("""
                SELECT c.id FROM credentials c JOIN credential_categories cc ON cc.id = c.category_id
                WHERE cc.provider_id = :provider_id AND c.code = :code
            """), {"provider_id": azure_provider_id, "code": code}).scalar()
            if existing_id is None:
                bind.execute(sa.text("""
                    INSERT INTO credentials
                        (id, category_id, code, name, url, note, kind, status, position)
                    VALUES (:id, :category_id, :code, :name, :url, :note, NULL, 'current', :position)
                """), {
                    "id": uuid.uuid4(), "category_id": category_id, "code": code,
                    "name": name, "url": url, "note": note, "position": item_position,
                })

    # Refresh AWS exam identifiers after AWS published the updated DVA-C03,
    # SAP-C03, and MLA-C02 versions.
    for old_code, current_code, note in AWS_CREDENTIAL_UPDATES:
        bind.execute(sa.text("""
            UPDATE credentials SET code = :current_code, note = :note
            WHERE code = :old_code AND category_id IN (
                SELECT id FROM credential_categories WHERE provider_id = :provider_id
            )
        """), {
            "old_code": old_code, "current_code": current_code, "note": note,
            "provider_id": provider_ids["aws"],
        })

    # Add Google's current public certification list to the existing credential
    # directory. Google does not publish exam-code strings for these entries.
    for category_position, level in enumerate(("Foundational", "Associate", "Professional")):
        category_id = bind.execute(sa.text("""
            SELECT id FROM credential_categories
            WHERE provider_id = :provider_id AND area = 'Google Cloud' AND level = :level
        """), {"provider_id": provider_ids["google-cloud"], "level": level}).scalar()
        if category_id is None:
            category_id = uuid.uuid4()
            bind.execute(sa.text("""
                INSERT INTO credential_categories (id, provider_id, area, level, position)
                VALUES (:id, :provider_id, 'Google Cloud', :level, :position)
            """), {
                "id": category_id, "provider_id": provider_ids["google-cloud"],
                "level": level, "position": category_position,
            })
        items = [(name, url, note) for item_level, name, url, note in GOOGLE_CREDENTIALS if item_level == level]
        for item_position, (name, url, note) in enumerate(items):
            existing_id = bind.execute(sa.text("""
                SELECT id FROM credentials WHERE category_id = :category_id AND name = :name
            """), {"category_id": category_id, "name": name}).scalar()
            if existing_id is None:
                bind.execute(sa.text("""
                    INSERT INTO credentials
                        (id, category_id, code, name, url, note, kind, status, position)
                    VALUES (:id, :category_id, NULL, :name, :url, :note, NULL, 'current', :position)
                """), {
                    "id": uuid.uuid4(), "category_id": category_id, "name": name,
                    "url": url, "note": note, "position": item_position,
                })


def downgrade():
    # Roadmaps become administrator-editable after seeding. Keep records on
    # downgrade to avoid removing subsequent edits or learner-visible content.
    pass
