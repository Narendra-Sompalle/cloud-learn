from app import models as m
from app.api.routes.catalog import learning_catalog
from app.api.routes.content import list_admin_paths


def _orphan_published_path(db):
    db.add(m.Provider(id="azure", slug="azure", name="Microsoft Azure"))
    db.flush()
    path = m.CertificationPath(
        id="unlinked-path",
        slug="unlinked-path",
        provider_id="azure",
        name="Unlinked course",
        level="Beginner",
        description="A published path without an admin-managed certificate.",
        estimated_hours=2,
        position=0,
        is_published=True,
    )
    db.add(path)
    topic = m.Topic(
        id="unlinked-topic",
        slug="unlinked-topic",
        title="Unlinked topic",
        duration_minutes=10,
        summary="Topic summary",
        example="Topic example",
        simple_explanation="Simple explanation",
        simple_example="Simple example",
    )
    db.add(topic)
    db.flush()
    db.add(m.PathTopic(path_id=path.id, topic_id=topic.id, position=0))
    db.commit()
    return path


def test_learner_catalog_hides_published_paths_without_a_certificate(db_factory):
    with db_factory() as db:
        _orphan_published_path(db)

        result = learning_catalog(db)

        assert result["paths"] == []


def test_admin_path_listing_keeps_orphaned_database_content_visible(db_factory):
    with db_factory() as db:
        path = _orphan_published_path(db)

        result = list_admin_paths(db)

        assert len(result) == 1
        assert result[0]["id"] == path.id
        assert result[0]["credentials"] == []
        assert result[0]["topics"][0]["id"] == "unlinked-topic"
