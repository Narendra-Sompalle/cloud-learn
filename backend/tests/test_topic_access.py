"""A course's later stops cannot be completed before earlier topic quiz passes."""
import pytest
from fastapi import HTTPException
from sqlalchemy import func, select

from app import models as m
from app.api.routes.learners import get_progress, update_progress
from app.schemas import ProgressUpdate
from app.services.topic_access import require_topic_unlocked
from test_topic_course_completion import seed_course, answer


def test_quiz_pass_unlocks_next_stop_but_failure_does_not(db_factory, tmp_path, monkeypatch):
    from app.core.config import settings
    monkeypatch.setattr(settings, 'storage_local_dir', str(tmp_path))
    learner_id, path_id, topics = seed_course(db_factory)
    with db_factory() as db:
        assert update_progress(learner_id, path_id, topics[0][0], ProgressUpdate(status='learning'), db)['status'] == 'learning'
        with pytest.raises(HTTPException) as locked:
            update_progress(learner_id, path_id, topics[1][0], ProgressUpdate(status='learning'), db)
        assert locked.value.status_code == 409
    for index in [1, 2]:
        with pytest.raises(HTTPException) as skipped:
            answer(db_factory, learner_id, path_id, topics[index])
        assert skipped.value.status_code == 409
    with db_factory() as db:
        assert db.scalar(select(func.count()).select_from(m.QuizAttempt)) == 0
    assert not answer(db_factory, learner_id, path_id, topics[0], correct=False)['passed']
    with pytest.raises(HTTPException):
        answer(db_factory, learner_id, path_id, topics[1])
    assert answer(db_factory, learner_id, path_id, topics[0])['passed']
    with db_factory() as db:
        require_topic_unlocked(db, learner_id, path_id, topics[1][0])
        with pytest.raises(HTTPException):
            require_topic_unlocked(db, learner_id, path_id, topics[2][0])
    assert answer(db_factory, learner_id, path_id, topics[1])['passed']
    assert answer(db_factory, learner_id, path_id, topics[2])['passed']
    with db_factory() as db:
        for topic, *_ in topics:
            require_topic_unlocked(db, learner_id, path_id, topic)


def test_client_supplied_mastery_does_not_unlock_a_stop(db_factory):
    learner_id, path_id, topics = seed_course(db_factory)
    with db_factory() as db:
        with pytest.raises(HTTPException) as ungraded:
            update_progress(learner_id, path_id, topics[0][0], ProgressUpdate(status='mastered'), db)
        assert ungraded.value.status_code == 409
        # Older manually-written records do not become quiz-pass evidence.
        db.add(m.TopicProgress(learner_id=learner_id, path_id=path_id, topic_id=topics[0][0], status='mastered'))
        db.commit()
        assert get_progress(learner_id, path_id, db)['topic_status'][f'{path_id}:{topics[0][0]}'] == 'learning'
        with pytest.raises(HTTPException):
            require_topic_unlocked(db, learner_id, path_id, topics[1][0])


def test_completed_topics_remain_reviewable_after_a_failed_retake(db_factory):
    learner_id, path_id, topics = seed_course(db_factory)
    assert answer(db_factory, learner_id, path_id, topics[0])['passed']
    assert not answer(db_factory, learner_id, path_id, topics[0], correct=False)['passed']
    with db_factory() as db:
        row = db.get(m.TopicProgress, (learner_id, path_id, topics[0][0]))
        assert row.status == 'mastered'
        assert update_progress(learner_id, path_id, topics[0][0], ProgressUpdate(status='needs_review'), db)['status'] == 'mastered'
        require_topic_unlocked(db, learner_id, path_id, topics[1][0])


def test_another_learners_pass_does_not_unlock_my_next_stop(db_factory):
    learner_id, path_id, topics = seed_course(db_factory)
    answer(db_factory, learner_id, path_id, topics[0])
    with db_factory() as db:
        other = m.Learner(display_name='Another learner')
        db.add(other); db.flush()
        db.add(m.LearnerPath(learner_id=other.id, path_id=path_id)); db.flush()
        db.add(m.TopicProgress(learner_id=other.id, path_id=path_id, topic_id=topics[0][0], status='mastered'))
        db.commit()
        with pytest.raises(HTTPException) as locked:
            require_topic_unlocked(db, other.id, path_id, topics[1][0])
        assert locked.value.status_code == 409


def test_saved_lesson_and_quiz_resume_cannot_skip_a_locked_stop(db_factory):
    from app.api.routes.learner_profile import ResumeIn, put_resume
    learner_id, path_id, topics = seed_course(db_factory)
    with db_factory() as db:
        put_resume(learner_id, ResumeIn(path_id=path_id, topic_id=topics[0][0], activity_type='lesson'), db)
        for kind in ['lesson', 'quiz']:
            values = {'quiz_id': topics[1][1], 'question_index': 0} if kind == 'quiz' else {}
            with pytest.raises(HTTPException) as locked:
                put_resume(learner_id, ResumeIn(path_id=path_id, topic_id=topics[1][0], activity_type=kind, **values), db)
            assert locked.value.status_code == 409
    answer(db_factory, learner_id, path_id, topics[0])
    with db_factory() as db:
        saved = put_resume(learner_id, ResumeIn(path_id=path_id, topic_id=topics[1][0], activity_type='lesson'), db)
        assert saved['topic_id'] == topics[1][0]
