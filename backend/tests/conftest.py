import sqlite3
import uuid
import json
from datetime import datetime, timedelta, timezone

import pytest
from sqlalchemy import create_engine, event
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.ext.compiler import compiles
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool
from sqlalchemy.schema import DefaultClause
from sqlalchemy import text

from app import models as m
from app.core.config import settings
from app.database.base import Base
from sqlalchemy import select


sqlite3.register_adapter(uuid.UUID, str)


@pytest.fixture(autouse=True)
def disable_live_email(monkeypatch):
    monkeypatch.setattr(settings, "smtp_host", None)
    monkeypatch.setattr(settings, "brevo_api_key", None)
    monkeypatch.setattr(settings, "brevo_from_email", None)


def record_test_subscription_payment(db, subscription):
    db.flush()
    charge_id = uuid.uuid4().hex
    plan = db.get(m.SubscriptionPlan, subscription.plan_id)
    db.add(m.PaymentTransaction(user_id=subscription.user_id, subscription_id=subscription.id,
        plan_id=subscription.plan_id, order_id=f"test_{charge_id}", provider_payment_id=f"test_{charge_id}",
        amount_minor=subscription.billing_amount_minor or plan.amount_minor,
        currency=subscription.billing_currency or plan.currency, status="paid", payment_mode="live"))


def grant_test_premium(db, learner):
    if learner.user_id is None:
        user = m.CloudpathUser(email=f"{uuid.uuid4()}@example.test", password_hash="unused")
        db.add(user)
        db.flush()
        learner.user_id = user.id
    plan = db.scalar(select(m.SubscriptionPlan).where(m.SubscriptionPlan.code == "monthly"))
    if plan is None:
        plan = m.SubscriptionPlan(code="monthly", name="Monthly", interval_months=1, amount_minor=10000)
        db.add(plan)
        db.flush()
    now = datetime.now(timezone.utc)
    subscription = m.UserSubscription(user_id=learner.user_id, plan_id=plan.id, status="active",
        started_at=now - timedelta(hours=1), expires_at=now + timedelta(days=30))
    db.add(subscription)
    record_test_subscription_payment(db, subscription)
    db.commit()


@compiles(UUID, "sqlite")
def compile_postgres_uuid_for_sqlite(_type, _compiler, **_kwargs):
    return "CHAR(36)"


@compiles(JSONB, "sqlite")
def compile_postgres_jsonb_for_sqlite(_type, _compiler, **_kwargs):
    return "JSON"


@pytest.fixture
def db_factory():
    engine = create_engine(
        "sqlite://",
        connect_args={"check_same_thread": False},
        poolclass=StaticPool,
    )

    @event.listens_for(engine, "connect")
    def enable_foreign_keys(connection, _record):
        connection.execute("PRAGMA foreign_keys=ON")
        connection.create_function(
            "jsonb_typeof",
            1,
            lambda value: "object" if isinstance(json.loads(value), dict) else "array",
        )

    tables = [
        m.LearnerFollow.__table__, m.LearnerFollowNotification.__table__,
        m.DiscussionQuestion.__table__, m.DiscussionAnswer.__table__, m.DiscussionTag.__table__,
        m.DiscussionQuestionVote.__table__, m.DiscussionAnswerVote.__table__,
        m.Provider.__table__,
        m.CertificationJourney.__table__,
        m.CertificationJourneyStep.__table__,
        m.CredentialCategory.__table__,
        m.Credential.__table__,
        m.PathCredential.__table__,
        m.CredentialRecommendation.__table__,
        m.CredentialPrerequisite.__table__,
        m.CertificateOnboardingRequest.__table__,
        m.CertificationPath.__table__,
        m.Topic.__table__,
        m.TopicTerm.__table__,
        m.TopicMedia.__table__,
        m.DocumentationLink.__table__,
        m.PathTopic.__table__,
        m.CertificationAsset.__table__,
        m.BlogPost.__table__,
        m.BlogPostVersion.__table__,
        m.Quiz.__table__,
        m.Question.__table__,
        m.QuestionOption.__table__,
        m.QuizAttempt.__table__,
        m.QuizAttemptAnswer.__table__,
        m.QuizChallenge.__table__,
        m.QuizChallengeBlock.__table__,
        m.QuizChallengeSearchLimit.__table__,
        m.QuizChallengeSelection.__table__,
        m.QuizChallengePresence.__table__,
        m.QuizChallengeNotification.__table__,
        m.CurrencyReset.__table__,
        m.CoinWallet.__table__,
        m.LearnerXPGrant.__table__,
        m.CoinTransaction.__table__,
        m.ChallengeCoinStake.__table__,
        m.CoinPackage.__table__,
        m.CoinPurchase.__table__,
        m.CoinPaymentEvent.__table__,
        m.CoinReward.__table__,
        m.LevelRewardCursor.__table__,
        m.RewardVoucher.__table__,
        m.LevelReward.__table__,
        m.RewardNotification.__table__,
        m.RewardAudit.__table__,
        m.RewardSetting.__table__,
        m.SupportTicket.__table__,
        m.SupportTicketReply.__table__,
        m.AIAgent.__table__,
        m.AIGenerationRun.__table__,
        m.CloudpathUser.__table__,
        m.Learner.__table__,
        m.LearnerAppearance.__table__,
        m.LearnerCredential.__table__,
        m.AuthSession.__table__,
        m.SocialIdentity.__table__,
        m.OAuthAttempt.__table__,
        m.GoogleSignup.__table__,
        m.EmailSignup.__table__,
        m.LearnerPath.__table__,
        m.TopicProgress.__table__,
        m.LearningActivity.__table__,
        m.LearnerTopicInsight.__table__,
        m.CertificationExam.__table__,
        m.ExamQuestionSet.__table__,
        m.ExamQuestion.__table__,
        m.ExamQuestionOption.__table__,
        m.PracticeTestAttempt.__table__,
        m.PracticeTestAttemptAnswer.__table__,
        m.PathFinalExamBank.__table__,
        m.CourseFinalExamAttempt.__table__,
        m.CourseFinalExamAnswer.__table__,
        m.LearnerCertificate.__table__,
        m.LearnerMistake.__table__,
        m.LearnerResume.__table__,
        m.AIUsagePeriod.__table__,
        m.AITokenWallet.__table__,
        m.AITokenTransaction.__table__,
        m.AIUsageEvent.__table__,
        m.AITokenTopUpPackage.__table__,
        m.AITokenPurchase.__table__,
        m.AIUsageAlert.__table__,
        m.AIPaymentWebhookEvent.__table__,
        m.ExamSession.__table__,
        m.SubscriptionPlan.__table__,
        m.UserSubscription.__table__,
        m.PaymentTransaction.__table__,
        m.PaymentWebhookEvent.__table__,
        m.AssessmentExplanation.__table__,
    ]
    correct_option_index = next(
        index
        for index in m.ExamQuestionOption.__table__.indexes
        if index.name == "ix_exam_question_options_correct"
    )
    m.ExamQuestionOption.__table__.indexes.remove(correct_option_index)
    answer_snapshot = m.PracticeTestAttemptAnswer.__table__.c.answer_snapshot
    original_default = answer_snapshot.server_default
    final_answer_snapshot = m.CourseFinalExamAnswer.__table__.c.answer_snapshot
    final_original_default = final_answer_snapshot.server_default
    answer_selection_check = next(
        constraint for constraint in m.PracticeTestAttemptAnswer.__table__.constraints
        if constraint.name == "ck_practice_attempt_answers_selection"
    )
    answer_snapshot.server_default = DefaultClause(text("'{}'"))
    final_answer_snapshot.server_default = DefaultClause(text("'{}'"))
    m.PracticeTestAttemptAnswer.__table__.constraints.remove(answer_selection_check)
    try:
        Base.metadata.create_all(engine, tables=tables)
    finally:
        answer_snapshot.server_default = original_default
        final_answer_snapshot.server_default = final_original_default
        m.PracticeTestAttemptAnswer.__table__.append_constraint(answer_selection_check)
        m.ExamQuestionOption.__table__.indexes.add(correct_option_index)
    factory = sessionmaker(engine, expire_on_commit=False)
    yield factory
    engine.dispose()


