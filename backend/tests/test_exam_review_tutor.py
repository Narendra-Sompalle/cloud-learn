import asyncio

import pytest
from fastapi import HTTPException

from app import models as m
from app.schemas.chat import TopicTutorRequest
from app.services.topic_chat import stream_topic_tutor
from conftest import grant_test_premium
from test_practice_test_api import seed_practice_bank


@pytest.mark.parametrize("premium,status", [(False, 403), (True, 422)])
def test_lesson_tutor_requires_saved_assessment_endpoint_for_answer_review(db_factory, premium, status):
    learner_id, path_id, _, _, questions = seed_practice_bank(db_factory)
    with db_factory() as db:
        learner = db.get(m.Learner, learner_id)
        if premium:
            grant_test_premium(db, learner)
        with pytest.raises(HTTPException) as error:
            asyncio.run(stream_topic_tutor(db, TopicTutorRequest(
                path_id=path_id, topic_id=questions[0][3], purpose="exam_review",
                message="Explain these answers from the client.",
            ), learner))
        assert error.value.status_code == status
