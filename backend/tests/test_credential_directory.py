from app import models as m
from app.api.routes.catalog import credential_directory
from app.main import app


def _seed_provider_credentials(db):
    providers = [
        m.Provider(id="azure", slug="azure", name="Microsoft Azure"),
        m.Provider(id="aws", slug="aws", name="AWS"),
    ]
    db.add_all(providers)
    db.flush()
    categories = [
        m.CredentialCategory(provider_id=provider.id, area="Cloud", level="Foundational", position=0)
        for provider in providers
    ]
    db.add_all(categories)
    db.flush()
    credentials = [
        m.Credential(
            category_id=category.id,
            code=f"{provider.id.upper()}-NEW",
            name=f"{provider.name} New Certificate",
            status="current",
            kind="certification",
            position=0,
        )
        for provider, category in zip(providers, categories)
    ]
    db.add_all(credentials)
    db.commit()


def test_directory_without_provider_returns_certificates_from_all_providers(db_factory):
    with db_factory() as db:
        _seed_provider_credentials(db)

        result = credential_directory(limit=100, offset=0, db=db)

        assert result["pagination"]["total"] == 2
        assert {(group["provider_id"], group["items"][0]["provider_id"]) for group in result["items"]} == {
            ("azure", "azure"), ("aws", "aws")
        }


def test_directory_still_filters_when_provider_is_supplied(db_factory):
    with db_factory() as db:
        _seed_provider_credentials(db)

        result = credential_directory(provider_id="azure", limit=100, offset=0, db=db)

        assert result["pagination"]["total"] == 1
        assert result["items"][0]["provider_id"] == "azure"


def test_credential_directory_openapi_makes_provider_optional():
    operation = app.openapi()["paths"]["/api/v1/credential-directory"]["get"]
    provider_id = next(param for param in operation["parameters"] if param["name"] == "provider_id")
    assert provider_id["required"] is False
