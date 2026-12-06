"""Complete current Azure, AWS, and Google Cloud credential catalogs."""

import uuid
from datetime import date

from alembic import op
import sqlalchemy as sa


revision = "0054_complete_catalogs"
down_revision = "0053_crosscloud_catalog"
branch_labels = None
depends_on = None


AZURE = "https://learn.microsoft.com/en-us/credentials/certifications"
AWS = "https://aws.amazon.com/certification"


# level, code, official name, link, summary, status, effective date
AZURE_CREDENTIALS = [
    ("Fundamentals", "AZ-900", "Azure Fundamentals", f"{AZURE}/azure-fundamentals/", "Foundational Azure cloud concepts and services.", "current", None),
    ("Fundamentals", "AI-901", "Azure AI Fundamentals", f"{AZURE}/azure-ai-fundamentals/", "Foundational AI concepts and Azure AI services.", "current", None),
    ("Fundamentals", "DP-900", "Azure Data Fundamentals", f"{AZURE}/azure-data-fundamentals/", "Foundational data concepts and Azure data services.", "current", None),
    ("Fundamentals", "SC-900", "Security, Compliance, and Identity Fundamentals", f"{AZURE}/security-compliance-and-identity-fundamentals/", "Foundational security, compliance, and identity concepts.", "current", None),
    ("Fundamentals", None, "Microsoft 365 Copilot and Agent Administration Fundamentals", "https://learn.microsoft.com/en-us/credentials/certifications/", "Fundamentals credential listed in Microsoft's Azure-filtered credential catalog.", "current", None),
    ("Associate", "AZ-104", "Azure Administrator Associate", f"{AZURE}/azure-administrator/", "Manage identity, governance, storage, compute, and virtual networks in Azure.", "current", None),
    ("Associate", "AI-103", "Azure AI Apps and Agents Developer Associate", f"{AZURE}/azure-ai-apps-and-agents-developer-associate/", "Design, develop, and deploy AI apps and agents using Azure and Microsoft Foundry.", "current", None),
    ("Associate", "AI-200", "Azure AI Cloud Developer Associate", f"{AZURE}/azure-ai-cloud-developer-associate/", "Develop Azure AI cloud solutions and backend services.", "current", None),
    ("Associate", "AI-300", "Machine Learning Operations Engineer Associate", f"{AZURE}/operationalizing-machine-learning-and-generative-ai-solutions/", "Implement MLOps and GenAIOps solutions on Azure.", "current", None),
    ("Associate", "SC-500", "Cloud and AI Security Engineer Associate", f"{AZURE}/cloud-and-ai-security-engineer/", "Secure cloud and AI workloads.", "current", None),
    ("Associate", "SC-300", "Identity and Access Administrator Associate", f"{AZURE}/identity-and-access-administrator/", "Implement identity management and access controls.", "current", None),
    ("Associate", "SC-200", "Security Operations Analyst Associate", f"{AZURE}/security-operations-analyst/", "Investigate and respond to threats using Microsoft security tools.", "current", None),
    ("Associate", "AZ-700", "Azure Network Engineer Associate", f"{AZURE}/azure-network-engineer/", "Design and implement Azure networking solutions.", "current", None),
    ("Associate", "DP-300", "Azure Database Administrator Associate", f"{AZURE}/azure-database-administrator/", "Administer Microsoft Azure SQL solutions.", "current", None),
    ("Associate", "DP-420", "Azure Cosmos DB AI Developer Associate", f"{AZURE}/azure-cosmos-db-ai-developer/", "Develop AI-enabled applications using Azure Cosmos DB.", "current", None),
    ("Associate", "DP-700", "Fabric Data Engineer Associate", f"{AZURE}/fabric-data-engineer-associate/", "Implement data engineering solutions using Microsoft Fabric.", "current", None),
    ("Associate", "DP-750", "Azure Databricks Data Engineer Associate", f"{AZURE}/implementing-data-engineering-solutions-using-azure-databricks/", "Build and operate data engineering solutions in Azure Databricks.", "current", None),
    ("Associate", "DP-800", "SQL AI Developer Associate", f"{AZURE}/developing-ai-enabled-database-solutions/", "Develop AI-enabled database solutions with Microsoft SQL platforms.", "current", None),
    ("Associate", None, "AI Agent Builder Associate", f"{AZURE}/", "Certification listed in Microsoft's Azure-filtered credential catalog; check Microsoft Learn for the current exam details.", "current", None),
    ("Associate", "AZ-802", "Windows Server Administrator Associate", "https://learn.microsoft.com/en-us/credentials/certifications/windows-server-hybrid-administrator/", "Administer Windows Server environments; included in Microsoft's Azure-filtered catalog.", "current", None),
    ("Expert", "AZ-305", "Azure Solutions Architect Expert", f"{AZURE}/azure-solutions-architect/", "Design secure, reliable, and cost-optimized Azure infrastructure solutions.", "current", None),
    ("Expert", "AZ-400", "DevOps Engineer Expert", f"{AZURE}/devops-engineer/", "Design and implement DevOps processes, pipelines, security, and monitoring.", "current", None),
    ("Expert", "AZ-401 (beta)", "Agentic DevOps Engineer Expert", f"{AZURE}/agentic-devops-engineer-expert/", "Beta credential for AI-assisted DevOps across Azure DevOps and GitHub.", "current", None),
    ("Expert", "AI-500 (beta)", "Multi-Agent AI Solutions Expert", f"{AZURE}/multi-agent-ai-solutions-expert/", "Beta credential for designing and implementing multi-agent AI solutions.", "current", None),
    ("Specialty", "AZ-120", "Azure for SAP Workloads Specialty", f"{AZURE}/azure-for-sap-workloads-specialty/", "Design and implement Azure solutions for SAP workloads.", "current", None),
    ("Specialty", "AZ-140", "Azure Virtual Desktop Specialty", f"{AZURE}/azure-virtual-desktop-specialty/", "Plan, deliver, and manage virtual desktop experiences on Azure.", "current", None),
]


AWS_CREDENTIALS = [
    ("Foundational", "CLF-C02", "AWS Certified Cloud Practitioner", f"{AWS}/certified-cloud-practitioner/", "Foundational AWS Cloud knowledge.", "current", None),
    ("Foundational", "AIF-C01", "AWS Certified AI Practitioner", f"{AWS}/certified-ai-practitioner/", "Foundational AI, ML, and generative AI concepts on AWS.", "current", None),
    ("Business", None, "AWS Certified AI Business Strategist (beta)", f"{AWS}/", "Beta business certification for applying AI to business outcomes; exam code not published in the catalog.", "current", None),
    ("Associate", "SAA-C03", "AWS Certified Solutions Architect – Associate", f"{AWS}/certified-solutions-architect-associate/", "Design resilient, secure, and cost-aware AWS solutions.", "current", None),
    ("Associate", "DVA-C03", "AWS Certified Developer – Associate", f"{AWS}/certified-developer-associate/", "Develop, test, deploy, and debug AWS applications. DVA-C02 testing ends November 30, 2026.", "current", None),
    ("Associate", "SOA-C03", "AWS Certified CloudOps Engineer – Associate", f"{AWS}/certified-cloudops-engineer-associate/", "Deploy, manage, and operate workloads on AWS.", "current", None),
    ("Associate", "DEA-C01", "AWS Certified Data Engineer – Associate", f"{AWS}/certified-data-engineer-associate/", "Implement data pipelines and optimize data stores.", "current", None),
    ("Associate", "MLA-C02 (beta)", "AWS Certified Machine Learning Engineer – Associate", f"{AWS}/certified-machine-learning-engineer-associate/", "Updated ML and generative AI exam in beta; check AWS for current delivery languages.", "current", None),
    ("Professional", "SAP-C03", "AWS Certified Solutions Architect – Professional", f"{AWS}/certified-solutions-architect-professional/", "Advanced AWS architecture; SAP-C02 testing ended November 17, 2026.", "current", None),
    ("Professional", "DOP-C02", "AWS Certified DevOps Engineer – Professional", f"{AWS}/certified-devops-engineer-professional/", "Provision, operate, and manage distributed AWS application systems.", "current", None),
    ("Professional", "AIP-C01", "AWS Certified Generative AI Developer – Professional", f"{AWS}/certified-generative-ai-developer-professional/", "Build and deploy production-grade generative AI applications on AWS.", "current", None),
    ("Specialty", "SCS-C03", "AWS Certified Security – Specialty", f"{AWS}/certified-security-specialty/", "Secure AWS workloads and applications.", "current", None),
    ("Specialty", "ANS-C01", "AWS Certified Advanced Networking – Specialty", f"{AWS}/certified-advanced-networking-specialty/", "Advanced AWS and hybrid network architectures; scheduled to retire December 31, 2026.", "retiring", date(2026, 12, 31)),
]


def _ensure_category(bind, provider_id, area, level, position):
    category_id = bind.execute(sa.text("""
        SELECT id FROM credential_categories
        WHERE provider_id = :provider_id AND area = :area AND level = :level
    """), {"provider_id": provider_id, "area": area, "level": level}).scalar()
    if category_id is not None:
        return category_id
    category_id = uuid.uuid4()
    bind.execute(sa.text("""
        INSERT INTO credential_categories (id, provider_id, area, level, position)
        VALUES (:id, :provider_id, :area, :level, :position)
    """), {"id": category_id, "provider_id": provider_id, "area": area, "level": level, "position": position})
    return category_id


def _insert_missing_credentials(bind, provider_id, area, rows):
    levels = list(dict.fromkeys(row[0] for row in rows))
    for category_position, level in enumerate(levels):
        category_id = _ensure_category(bind, provider_id, area, level, category_position)
        items = [row for row in rows if row[0] == level]
        for position, (_, code, name, url, note, status, effective_at) in enumerate(items):
            if code:
                existing = bind.execute(sa.text("""
                    SELECT c.id FROM credentials c JOIN credential_categories cc ON cc.id = c.category_id
                    WHERE cc.provider_id = :provider_id AND c.code = :code
                """), {"provider_id": provider_id, "code": code}).scalar()
            else:
                existing = bind.execute(sa.text("""
                    SELECT c.id FROM credentials c JOIN credential_categories cc ON cc.id = c.category_id
                    WHERE cc.provider_id = :provider_id AND c.name = :name
                """), {"provider_id": provider_id, "name": name}).scalar()
            if existing is not None:
                continue
            bind.execute(sa.text("""
                INSERT INTO credentials
                    (id, category_id, code, name, url, note, kind, status, status_note, status_effective_at, position)
                VALUES (:id, :category_id, :code, :name, :url, :note, NULL, :status, NULL, :effective_at, :position)
            """), {
                "id": uuid.uuid4(), "category_id": category_id, "code": code,
                "name": name, "url": url, "note": note, "status": status,
                "effective_at": effective_at, "position": position,
            })


def upgrade():
    bind = op.get_bind()
    azure_id = bind.execute(sa.text("SELECT id FROM providers WHERE id = 'azure' OR slug = 'microsoft-azure' OR name = 'Microsoft Azure' LIMIT 1")).scalar()
    aws_id = bind.execute(sa.text("SELECT id FROM providers WHERE id = 'aws' OR slug = 'aws' OR name = 'AWS' LIMIT 1")).scalar()
    if azure_id is not None:
        _insert_missing_credentials(bind, azure_id, "Azure", AZURE_CREDENTIALS)
    if aws_id is not None:
        _insert_missing_credentials(bind, aws_id, "AWS", AWS_CREDENTIALS)

    # Google retired the Professional Workspace Administrator certification in
    # 2024; keep the public roadmap aligned to the current Associate credential.
    bind.execute(sa.text("DELETE FROM certification_journey_steps WHERE journey_id = 'gcp-workspace'"))
    if bind.execute(sa.text("SELECT 1 FROM certification_journeys WHERE id = 'gcp-workspace'")).scalar():
        bind.execute(sa.text("""
            INSERT INTO certification_journey_steps
                (id, journey_id, position, name, exam, note, url, is_optional, is_required)
            VALUES
                (:id, 'gcp-workspace', 0, 'Associate Google Workspace Administrator',
                 'Associate', 'Current Workspace certification; check Google Cloud for current exam details.',
                 'https://cloud.google.com/learn/certification/associate-google-workspace-administrator',
                 FALSE, FALSE)
        """), {"id": uuid.uuid4()})


def downgrade():
    # Credentials are public catalog records and may have administrator edits.
    pass
