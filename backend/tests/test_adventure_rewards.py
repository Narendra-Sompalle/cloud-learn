"""Bonus chests require graded progress, and each chest pays out only once."""
import pytest
from fastapi import HTTPException
from sqlalchemy import func, select

from app import models as m
from app.services import coins
from test_topic_course_completion import seed_course


def graded_passes(db, learner_id, rows):
    for topic_id, quiz_id, *_ in rows:
        db.add(m.QuizAttempt(learner_id=learner_id, quiz_id=quiz_id, topic_id=topic_id,
                             score=1, total_questions=1, passed=True))
    db.flush()


def test_bonus_requires_all_three_graded_topics_and_pays_only_once(db_factory):
    learner_id, path_id, rows = seed_course(db_factory)
    with db_factory() as db:
        checkpoint = coins.adventure_checkpoints(db, learner_id, path_id)[0]
        assert checkpoint['after_topics'] == 3 and checkpoint['coins'] == 20
        assert not checkpoint['eligible'] and not checkpoint['claimed']
        graded_passes(db, learner_id, rows[:2])
        with pytest.raises(HTTPException) as locked:
            coins.claim_adventure_checkpoint(db, learner_id, path_id, rows[2][0])
        assert locked.value.status_code == 409
        assert coins.ensure_wallet(db, learner_id).balance == coins.WELCOME
        graded_passes(db, learner_id, rows[2:])
        assert coins.claim_adventure_checkpoint(db, learner_id, path_id, rows[2][0]) == {
            'coins_awarded': 20, 'already_claimed': False}
        db.commit()
    with db_factory() as db:
        assert coins.claim_adventure_checkpoint(db, learner_id, path_id, rows[2][0]) == {
            'coins_awarded': 0, 'already_claimed': True}
        wallet = coins.ensure_wallet(db, learner_id)
        assert wallet.balance == coins.WELCOME + 20 and wallet.earned == 20
        assert coins.adventure_checkpoints(db, learner_id, path_id)[0]['claimed']
        assert db.scalar(select(func.count()).select_from(m.CoinTransaction).where(
            m.CoinTransaction.kind == 'adventure_bonus')) == 1


def test_manually_mastered_topics_do_not_unlock_chests(db_factory):
    learner_id, path_id, rows = seed_course(db_factory)
    with db_factory() as db:
        for row in rows:
            db.add(m.TopicProgress(learner_id=learner_id, path_id=path_id, topic_id=row[0], status='mastered'))
        db.flush()
        assert not coins.adventure_checkpoints(db, learner_id, path_id)[0]['eligible']
        with pytest.raises(HTTPException):
            coins.claim_adventure_checkpoint(db, learner_id, path_id, rows[2][0])


def test_another_learners_passes_or_claims_cannot_unlock_my_chest(db_factory):
    learner_id, path_id, rows = seed_course(db_factory)
    with db_factory() as db:
        graded_passes(db, learner_id, rows)
        coins.claim_adventure_checkpoint(db, learner_id, path_id, rows[2][0])
        other = m.Learner(display_name='Other explorer')
        db.add(other); db.flush()
        db.add(m.LearnerPath(learner_id=other.id, path_id=path_id)); db.flush()
        checkpoint = coins.adventure_checkpoints(db, other.id, path_id)[0]
        assert not checkpoint['eligible'] and not checkpoint['claimed']
        with pytest.raises(HTTPException):
            coins.claim_adventure_checkpoint(db, other.id, path_id, rows[2][0])
        assert coins.ensure_wallet(db, other.id).earned == 0


def test_unenrolled_or_demo_learners_cannot_claim(db_factory):
    learner_id, path_id, rows = seed_course(db_factory)
    with db_factory() as db:
        graded_passes(db, learner_id, rows)
        enrollment = db.get(m.LearnerPath, (learner_id, path_id))
        db.delete(enrollment); db.flush()
        with pytest.raises(HTTPException):
            coins.claim_adventure_checkpoint(db, learner_id, path_id, rows[2][0])
        db.add(m.LearnerPath(learner_id=learner_id, path_id=path_id)); db.flush()
        db.get(m.Learner, learner_id).is_demo = True
        with pytest.raises(HTTPException) as demo:
            coins.claim_adventure_checkpoint(db, learner_id, path_id, rows[2][0])
        assert demo.value.status_code == 403


def test_arbitrary_topic_and_unpublished_path_cannot_issue_a_bonus(db_factory):
    learner_id, path_id, rows = seed_course(db_factory)
    with db_factory() as db:
        graded_passes(db, learner_id, rows)
        with pytest.raises(HTTPException) as unknown:
            coins.claim_adventure_checkpoint(db, learner_id, path_id, rows[0][0])
        assert unknown.value.status_code == 404
        db.get(m.CertificationPath, path_id).is_published = False
        with pytest.raises(HTTPException) as hidden:
            coins.claim_adventure_checkpoint(db, learner_id, path_id, rows[2][0])
        assert hidden.value.status_code == 404
