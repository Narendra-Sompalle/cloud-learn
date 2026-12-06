"""Ordered course stops unlock only from this learner's graded quiz passes."""
from fastapi import HTTPException
from sqlalchemy import select

from app import models as m


def graded_topic_ids(db, learner_id):
    return set(db.scalars(select(m.QuizAttempt.topic_id).where(
        m.QuizAttempt.learner_id == learner_id,
        m.QuizAttempt.passed.is_(True), m.QuizAttempt.total_questions > 0,
    ).distinct()).all())


def require_topic_unlocked(db, learner_id, path_id, topic_id):
    topics = db.execute(select(m.PathTopic.topic_id, m.Topic.title).join(
        m.Topic, m.Topic.id == m.PathTopic.topic_id,
    ).where(m.PathTopic.path_id == path_id).order_by(
        m.PathTopic.position, m.PathTopic.topic_id,
    )).all()
    index = next((i for i, topic in enumerate(topics) if topic.topic_id == topic_id), None)
    if index is None:
        raise HTTPException(404, 'Topic is not part of this learning path')
    passed = graded_topic_ids(db, learner_id)
    mastered = set(db.scalars(select(m.TopicProgress.topic_id).where(
        m.TopicProgress.learner_id == learner_id, m.TopicProgress.path_id == path_id,
        m.TopicProgress.status != 'not_started',
    )).all()) & passed
    if topic_id in mastered:
        return
    for topic in topics[:index]:
        if topic.topic_id not in mastered:
            raise HTTPException(409, f'Pass the {topic.title} topic quiz to unlock this stop.')
