"""Seed the initial Azure role certification roadmaps."""

import uuid

from alembic import op
import sqlalchemy as sa


revision = "0052_azure_journeys"
down_revision = "0051_daily_ai_token_limit"
branch_labels = None
depends_on = None


JOURNEYS = [
    {
        "id": "azure-ai",
        "area": "AI & machine learning",
        "role": "AI Engineer",
        "title": "Learn Azure AI and agent development",
        "summary": "Start with AI fundamentals, then build and operate AI apps and agents on Azure.",
        "steps": [
            ("Azure AI Fundamentals", "AI-901", "Optional foundation in AI concepts and Azure AI services.", "https://learn.microsoft.com/en-us/credentials/certifications/azure-ai-fundamentals/", True, False),
            ("Azure AI Apps and Agents Developer Associate", "AI-103", "Develop AI applications and agents with Microsoft Foundry and Azure services.", "https://learn.microsoft.com/en-us/credentials/certifications/azure-ai-apps-and-agents-developer-associate/", False, False),
        ],
    },
    {
        "id": "azure-data",
        "area": "Data engineering",
        "role": "Data Engineer",
        "title": "Build an Azure data engineering path",
        "summary": "Build data fundamentals, then specialize in data engineering with Azure Databricks.",
        "steps": [
            ("Azure Data Fundamentals", "DP-900", "Optional foundation in data concepts and Azure data services.", "https://learn.microsoft.com/en-us/credentials/certifications/azure-data-fundamentals/", True, False),
            ("Azure Databricks Data Engineer Associate", "DP-750", "Build, deploy, govern, and maintain data pipelines and workloads in Azure Databricks.", "https://learn.microsoft.com/en-us/credentials/certifications/implementing-data-engineering-solutions-using-azure-databricks/", False, False),
        ],
    },
    {
        "id": "azure-developer",
        "area": "Cloud application development",
        "role": "Developer",
        "title": "Build and deploy Azure applications",
        "summary": "Start with Azure fundamentals, then build, secure, and monitor AI cloud applications.",
        "steps": [
            ("Azure Fundamentals", "AZ-900", "Optional cloud foundation for learners who are new to Azure.", "https://learn.microsoft.com/en-us/credentials/certifications/azure-fundamentals/", True, False),
            ("Azure AI Cloud Developer Associate", "AI-200", "Current Azure developer route, covering containerized solutions, Azure services, security, and monitoring.", "https://learn.microsoft.com/en-us/credentials/certifications/azure-ai-cloud-developer-associate/", False, False),
        ],
    },
    {
        "id": "azure-devops",
        "area": "DevOps",
        "role": "DevOps Engineer",
        "title": "Build an Azure DevOps career path",
        "summary": "Build Azure foundations, meet the expert certification prerequisite, then specialize in DevOps.",
        "steps": [
            ("Azure Fundamentals", "AZ-900", "Optional foundation in cloud concepts and Azure services.", "https://learn.microsoft.com/en-us/credentials/certifications/azure-fundamentals/", True, False),
            ("Azure Administrator Associate or Azure Developer Associate", "AZ-104 or Azure Developer Associate", "Microsoft lists either certification as a prerequisite. Check Microsoft's current eligibility guidance because the Azure Developer exam AZ-204 has retired.", "https://learn.microsoft.com/en-us/credentials/certifications/devops-engineer/", False, True),
            ("DevOps Engineer Expert", "AZ-400", "Design and implement DevOps processes, source control, pipelines, security, and monitoring. Microsoft currently lists retirement on February 1, 2027.", "https://learn.microsoft.com/en-us/credentials/certifications/devops-engineer/", False, False),
        ],
    },
]


def upgrade():
    bind = op.get_bind()
    provider_id = bind.execute(sa.text(
        "SELECT id FROM providers WHERE id = 'azure' OR slug = 'microsoft-azure' OR name = 'Microsoft Azure' LIMIT 1"
    )).scalar()
    if provider_id is None:
        bind.execute(sa.text(
            "INSERT INTO providers (id, slug, name) VALUES ('azure', 'microsoft-azure', 'Microsoft Azure')"
        ))
        provider_id = "azure"

    for journey in JOURNEYS:
        inserted = bind.execute(sa.text("""
            INSERT INTO certification_journeys (id, provider_id, area, role, title, summary)
            VALUES (:id, :provider_id, :area, :role, :title, :summary)
            ON CONFLICT (id) DO NOTHING
            RETURNING id
        """), {
            "id": journey["id"], "provider_id": provider_id,
            "area": journey["area"], "role": journey["role"],
            "title": journey["title"], "summary": journey["summary"],
        }).scalar()
        if inserted is None:
            continue
        for position, step in enumerate(journey["steps"]):
            name, exam, note, url, optional, required = step
            bind.execute(sa.text("""
                INSERT INTO certification_journey_steps
                    (id, journey_id, position, name, exam, note, url, is_optional, is_required)
                VALUES (:id, :journey_id, :position, :name, :exam, :note, :url, :optional, :required)
            """), {
                "id": uuid.uuid4(), "journey_id": inserted,
                "position": position, "name": name, "exam": exam, "note": note,
                "url": url, "optional": optional, "required": required,
            })


def downgrade():
    # Roadmaps are editable by administrators after this seed runs. Keep those
    # records on downgrade rather than risk deleting an administrator's edits.
    pass
