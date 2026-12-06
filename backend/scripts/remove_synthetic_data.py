"""Remove synthetic exam banks and the deterministic demo fixtures."""

from __future__ import annotations

from uuid import UUID

from sqlalchemy import delete, or_, select, update

from app import models as m
from app.database.session import SessionLocal


DEMO_LEARNER_ID = UUID("00000000-0000-4000-8000-000000000001")
DEMO_AGENT_ID = UUID("00000000-0000-4000-8000-000000000010")
DEMO_BLOG_ID = UUID("00000000-0000-4000-8000-000000000020")
DEMO_BLOG_VERSION_ID = UUID("00000000-0000-4000-8000-000000000021")
DEMO_RUN_ID = UUID("00000000-0000-4000-8000-000000000030")
DEMO_ASSET_ID = UUID("00000000-0000-4000-8000-000000000040")
DEMO_QUIZ_ID = UUID("00000000-0000-4000-8000-000000000050")
LEGACY_PATH_IDS = {
    "azure-fundamentals", "azure-administrator", "azure-solutions-architect",
    "azure-data-engineer", "azure-data-fabric", "azure-ai-engineer",
    "azure-developer", "azure-devops",
}
LEGACY_PATH_NAMES = {
    ("aws", "Cloud Practitioner Essentials"),
    ("aws", "Solutions Architect Associate"),
    ("google-cloud", "Cloud Digital Leader"),
}


def remove_legacy_learning_paths(db) -> list[str]:
    """Delete only the known, unlinked paths imported from the old sample catalog."""
    legacy_name_filters = [
        (m.CertificationPath.provider_id == provider_id)
        & (m.CertificationPath.name == name)
        for provider_id, name in LEGACY_PATH_NAMES
    ]
    conditions = [m.CertificationPath.id.in_(LEGACY_PATH_IDS)]
    conditions.extend(legacy_name_filters)
    paths = db.scalars(
        select(m.CertificationPath).where(
            or_(*conditions),
            ~select(m.PathCredential.path_id)
            .where(m.PathCredential.path_id == m.CertificationPath.id)
            .exists(),
        )
    ).all()
    path_ids = [path.id for path in paths]
    if not path_ids:
        return []

    asset_keys = db.scalars(
        select(m.CertificationAsset.storage_key).where(
            m.CertificationAsset.certification_path_id.in_(path_ids)
        )
    ).all()
    path_topic_rows = db.execute(
        select(m.PathTopic.path_id, m.PathTopic.topic_id).where(
            m.PathTopic.path_id.in_(path_ids)
        )
    ).all()
    memberships: dict[str, set[str]] = {}
    for path_id, topic_id in path_topic_rows:
        memberships.setdefault(topic_id, set()).add(path_id)
    candidate_topic_ids = list(memberships)
    all_memberships = db.execute(
        select(m.PathTopic.path_id, m.PathTopic.topic_id).where(
            m.PathTopic.topic_id.in_(candidate_topic_ids)
        )
    ).all() if candidate_topic_ids else []
    topic_paths: dict[str, set[str]] = {}
    for path_id, topic_id in all_memberships:
        topic_paths.setdefault(topic_id, set()).add(path_id)
    exclusive_topic_ids = [
        topic_id for topic_id, related_paths in topic_paths.items()
        if related_paths.issubset(set(path_ids))
    ]

    # Clear learner history attached to these legacy courses while preserving
    # learner accounts and activity on every other course.
    final_attempt_ids = select(m.CourseFinalExamAttempt.id).where(
        m.CourseFinalExamAttempt.path_id.in_(path_ids)
    )
    db.execute(delete(m.LearnerCertificate).where(
        m.LearnerCertificate.final_exam_attempt_id.in_(final_attempt_ids)
    ))
    db.execute(delete(m.CourseFinalExamAnswer).where(
        m.CourseFinalExamAnswer.attempt_id.in_(final_attempt_ids)
    ))
    db.execute(delete(m.CourseFinalExamAttempt).where(
        m.CourseFinalExamAttempt.path_id.in_(path_ids)
    ))
    db.execute(delete(m.PathFinalExamBank).where(m.PathFinalExamBank.path_id.in_(path_ids)))

    practice_attempt_ids = select(m.PracticeTestAttempt.id).where(
        m.PracticeTestAttempt.learning_path_id.in_(path_ids)
    )
    db.execute(delete(m.PracticeTestAttemptAnswer).where(
        m.PracticeTestAttemptAnswer.attempt_id.in_(practice_attempt_ids)
    ))
    db.execute(delete(m.PracticeTestAttempt).where(
        m.PracticeTestAttempt.learning_path_id.in_(path_ids)
    ))
    db.execute(delete(m.LearnerStudyPlan).where(m.LearnerStudyPlan.path_id.in_(path_ids)))
    db.execute(delete(m.LearnerPath).where(m.LearnerPath.path_id.in_(path_ids)))

    if exclusive_topic_ids:
        quiz_ids = select(m.Quiz.id).where(m.Quiz.topic_id.in_(exclusive_topic_ids))
        quiz_attempt_ids = select(m.QuizAttempt.id).where(m.QuizAttempt.quiz_id.in_(quiz_ids))
        db.execute(delete(m.QuizAttemptAnswer).where(
            m.QuizAttemptAnswer.attempt_id.in_(quiz_attempt_ids)
        ))
        db.execute(delete(m.QuizAttempt).where(m.QuizAttempt.quiz_id.in_(quiz_ids)))
        blog_version_ids = select(m.BlogPostVersion.id).join(
            m.BlogPost, m.BlogPost.id == m.BlogPostVersion.blog_post_id
        ).where(m.BlogPost.topic_id.in_(exclusive_topic_ids))
        db.execute(delete(m.AIGenerationRun).where(
            or_(
                m.AIGenerationRun.topic_id.in_(exclusive_topic_ids),
                m.AIGenerationRun.blog_post_version_id.in_(blog_version_ids),
            )
        ))
        db.execute(delete(m.Quiz).where(m.Quiz.topic_id.in_(exclusive_topic_ids)))
        db.execute(update(m.ExamQuestion).where(
            m.ExamQuestion.topic_id.in_(exclusive_topic_ids)
        ).values(topic_id=None))

    for path in paths:
        db.delete(path)
    db.flush()
    for topic_id in exclusive_topic_ids:
        topic = db.get(m.Topic, topic_id)
        if topic is not None:
            db.delete(topic)
    return list(asset_keys)


def remove_unonboarded_catalog_seeds(db) -> dict[str, int]:
    """Clear legacy imported catalogs only while no admin certificate exists."""
    has_paths = db.scalar(select(m.CertificationPath.id).limit(1)) is not None
    has_credentials = db.scalar(select(m.Credential.id).limit(1)) is not None
    has_onboarding_receipts = db.scalar(
        select(m.CertificateOnboardingRequest.idempotency_key).limit(1)
    ) is not None
    if has_paths or has_credentials or has_onboarding_receipts:
        return {}

    counts: dict[str, int] = {}
    quiz_ids = select(m.Quiz.id)
    quiz_attempt_ids = select(m.QuizAttempt.id).where(m.QuizAttempt.quiz_id.in_(quiz_ids))
    quiz_question_ids = select(m.Question.id).where(m.Question.quiz_id.in_(quiz_ids))
    counts["quiz_attempts"] = db.execute(delete(m.QuizAttemptAnswer).where(
        m.QuizAttemptAnswer.attempt_id.in_(quiz_attempt_ids)
    )).rowcount or 0
    db.execute(delete(m.QuizAttempt).where(m.QuizAttempt.quiz_id.in_(quiz_ids)))
    db.execute(delete(m.QuestionOption).where(m.QuestionOption.question_id.in_(quiz_question_ids)))
    counts["questions"] = db.execute(delete(m.Question).where(
        m.Question.quiz_id.in_(quiz_ids)
    )).rowcount or 0
    counts["quizzes"] = db.execute(delete(m.Quiz)).rowcount or 0

    topic_ids = select(m.Topic.id)
    topic_id_values = db.scalars(topic_ids).all()
    if topic_id_values:
        blog_version_ids = select(m.BlogPostVersion.id).join(
            m.BlogPost, m.BlogPost.id == m.BlogPostVersion.blog_post_id
        ).where(m.BlogPost.topic_id.in_(topic_id_values))
        db.execute(delete(m.AIGenerationRun).where(
            or_(
                m.AIGenerationRun.topic_id.in_(topic_id_values),
                m.AIGenerationRun.blog_post_version_id.in_(blog_version_ids),
            )
        ))
        db.execute(update(m.ExamQuestion).where(
            m.ExamQuestion.topic_id.in_(topic_id_values)
        ).values(topic_id=None))
        for topic in db.scalars(select(m.Topic)).all():
            db.delete(topic)
        counts["topics"] = len(topic_id_values)
    else:
        counts["topics"] = 0

    exam_ids = select(m.CertificationExam.id)
    set_ids = select(m.ExamQuestionSet.id).where(m.ExamQuestionSet.exam_id.in_(exam_ids))
    exam_attempt_ids = select(m.PracticeTestAttempt.id).where(
        m.PracticeTestAttempt.question_set_id.in_(set_ids)
    )
    db.execute(delete(m.PracticeTestAttemptAnswer).where(
        m.PracticeTestAttemptAnswer.attempt_id.in_(exam_attempt_ids)
    ))
    db.execute(delete(m.PracticeTestAttempt).where(
        m.PracticeTestAttempt.question_set_id.in_(set_ids)
    ))
    exam_question_ids = select(m.ExamQuestion.id).where(m.ExamQuestion.question_set_id.in_(set_ids))
    db.execute(delete(m.ExamQuestionOption).where(m.ExamQuestionOption.question_id.in_(exam_question_ids)))
    counts["exam_questions"] = db.execute(delete(m.ExamQuestion).where(
        m.ExamQuestion.question_set_id.in_(set_ids)
    )).rowcount or 0
    counts["question_sets"] = db.execute(delete(m.ExamQuestionSet).where(
        m.ExamQuestionSet.exam_id.in_(exam_ids)
    )).rowcount or 0
    counts["exam_catalog"] = db.execute(delete(m.CertificationExam)).rowcount or 0

    counts["journey_steps"] = db.execute(delete(m.CertificationJourneyStep)).rowcount or 0
    counts["journeys"] = db.execute(delete(m.CertificationJourney)).rowcount or 0
    counts["credential_pathway_steps"] = db.execute(delete(m.CredentialPathwayStep)).rowcount or 0
    counts["credential_pathways"] = db.execute(delete(m.CredentialPathway)).rowcount or 0
    db.execute(delete(m.CredentialRecommendation))
    db.execute(delete(m.CredentialPrerequisite))
    counts["credential_categories"] = 0
    for category in db.scalars(select(m.CredentialCategory)).all():
        db.delete(category)
        counts["credential_categories"] += 1
    return counts


def remove() -> None:
    db = SessionLocal()
    demo_asset_key = None
    legacy_asset_keys: list[str] = []
    cleared_seed_counts: dict[str, int] = {}
    try:
        synthetic_set_ids = select(m.ExamQuestionSet.id).where(
            m.ExamQuestionSet.source == "synthetic"
        )
        synthetic_bank_ids = select(m.PathFinalExamBank.id).where(
            m.PathFinalExamBank.question_set_id.in_(synthetic_set_ids)
        )
        synthetic_course_attempt_ids = select(m.CourseFinalExamAttempt.id).where(
            m.CourseFinalExamAttempt.question_set_id.in_(synthetic_set_ids)
        )
        synthetic_practice_attempt_ids = select(m.PracticeTestAttempt.id).where(
            m.PracticeTestAttempt.question_set_id.in_(synthetic_set_ids)
        )
        synthetic_question_ids = select(m.ExamQuestion.id).where(
            m.ExamQuestion.question_set_id.in_(synthetic_set_ids)
        )

        demo_asset = db.get(m.CertificationAsset, DEMO_ASSET_ID)
        if demo_asset is not None:
            demo_asset_key = demo_asset.storage_key

        # Attempts and certificates are based on synthetic banks, so remove
        # their answer snapshots and results before removing the banks.
        db.execute(delete(m.LearnerCertificate).where(
            m.LearnerCertificate.bank_id.in_(synthetic_bank_ids)
        ))
        db.execute(delete(m.CourseFinalExamAnswer).where(
            m.CourseFinalExamAnswer.attempt_id.in_(synthetic_course_attempt_ids)
        ))
        db.execute(delete(m.CourseFinalExamAttempt).where(
            m.CourseFinalExamAttempt.id.in_(synthetic_course_attempt_ids)
        ))
        db.execute(delete(m.PathFinalExamBank).where(
            m.PathFinalExamBank.id.in_(synthetic_bank_ids)
        ))

        db.execute(delete(m.PracticeTestAttemptAnswer).where(
            m.PracticeTestAttemptAnswer.attempt_id.in_(synthetic_practice_attempt_ids)
        ))
        db.execute(delete(m.PracticeTestAttempt).where(
            m.PracticeTestAttempt.id.in_(synthetic_practice_attempt_ids)
        ))
        db.execute(delete(m.ExamQuestionOption).where(
            m.ExamQuestionOption.question_id.in_(synthetic_question_ids)
        ))
        db.execute(delete(m.ExamQuestion).where(
            m.ExamQuestion.id.in_(synthetic_question_ids)
        ))
        db.execute(delete(m.ExamQuestionSet).where(
            m.ExamQuestionSet.id.in_(synthetic_set_ids)
        ))

        # Remove demo catalog entries only; official provider exams remain.
        db.execute(delete(m.CertificationExam).where(
            m.CertificationExam.exam_code.in_(
                {"SYNTH-MOCK-001", "SYNTH-DEMO-001"}
            )
        ))

        # Remove the fixed demo learner and its generated progress, attempts,
        # activity, and insights. No regular learner account is selected here.
        demo_learner = db.get(m.Learner, DEMO_LEARNER_ID)
        if demo_learner is not None:
            db.delete(demo_learner)

        # Remove the specifically identified unpublished content fixtures.
        for model, record_id in (
            (m.Quiz, DEMO_QUIZ_ID),
            (m.AIGenerationRun, DEMO_RUN_ID),
            (m.BlogPostVersion, DEMO_BLOG_VERSION_ID),
            (m.BlogPost, DEMO_BLOG_ID),
            (m.AIAgent, DEMO_AGENT_ID),
            (m.CertificationAsset, DEMO_ASSET_ID),
        ):
            row = db.get(model, record_id)
            if row is not None:
                db.delete(row)

        legacy_asset_keys = remove_legacy_learning_paths(db)
        cleared_seed_counts = remove_unonboarded_catalog_seeds(db)

        db.commit()
    except Exception:
        db.rollback()
        raise
    finally:
        db.close()

    # Storage cleanup follows the database commit so a rollback never removes
    # a still-referenced object. This key belongs only to the fixed demo asset.
    if demo_asset_key:
        from app.infrastructure.storage import get_storage

        get_storage().delete(demo_asset_key)
    if legacy_asset_keys:
        from app.infrastructure.storage import get_storage

        storage = get_storage()
        for storage_key in legacy_asset_keys:
            storage.delete(storage_key)
    removed = ", ".join(f"{count} {name.replace('_', ' ')}" for name, count in cleared_seed_counts.items() if count)
    print("Removed synthetic question banks, fixed demo fixtures, and unlinked legacy sample learning paths." + (f" Cleared unonboarded baseline catalog: {removed}." if removed else ""))


if __name__ == "__main__":
    remove()
