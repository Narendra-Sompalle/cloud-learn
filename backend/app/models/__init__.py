"""SQLAlchemy ORM model registry, grouped by business domain."""

from .learners import Learner, LearnerPath, LearnerCredential, TopicProgress, SavedTopic, QuizAttempt, QuizAttemptAnswer, LearnerTopicInsight, LearningActivity
from .catalog import Provider, CertificationPath, CertificationJourney, CertificationJourneyStep, CredentialCategory, Credential, PathCredential, CredentialRecommendation, CredentialPrerequisite, CredentialPathway, CredentialPathwayStep, Topic, PathTopic, TopicTerm, TopicMedia, DocumentationLink, CertificationAsset
from .content import BlogPost, BlogPostVersion
from .quizzes import AIAgent, AIGenerationRun, Quiz, Question, QuestionOption
from .practice_tests import (
    CertificationExam,
    ExamQuestionSet,
    ExamQuestion,
    ExamQuestionOption,
    PracticeTestAttempt,
    PracticeTestAttemptAnswer,
)
from .final_exams import (
    PathFinalExamBank,
    CourseFinalExamAttempt,
    CourseFinalExamAnswer,
    LearnerCertificate,
)
from .auth import CloudpathUser, AuthSession, SocialIdentity, OAuthAttempt, GoogleSignup, EmailSignup
from .ai_usage import AIUsagePeriod, AITokenWallet, AITokenTransaction, AIUsageEvent, AITokenTopUpPackage, AITokenPurchase, AIUsageAlert, AIPaymentWebhookEvent
from .learner_features import LearnerStudyGoal, LearnerStudyPlan, LearnerResume, LearnerFeedback, ProgressShare, SupportTicket, SupportTicketReply
from .learner_mistakes import LearnerMistake
from .quiz_challenges import QuizChallenge, QuizChallengeBlock, QuizChallengeSearchLimit, QuizChallengeSelection, QuizChallengeNotification, QuizChallengePresence
from .onboarding import CertificateOnboardingRequest
from .coins import CoinWallet, CoinTransaction, ChallengeCoinStake, CoinPackage, CoinPurchase, CoinPaymentEvent, CoinReward, CurrencyReset, LevelRewardCursor, RewardVoucher, LevelReward, RewardNotification, RewardAudit, RewardSetting
from .discussions import DiscussionQuestion, DiscussionAnswer, DiscussionTag, DiscussionQuestionVote, DiscussionAnswerVote
from .learner_follows import LearnerFollow, LearnerFollowNotification
from .learner_appearance import LearnerAppearance
from .xp import LearnerXPGrant
from .subscriptions import SubscriptionPlan, UserSubscription, PaymentTransaction, PaymentWebhookEvent, AssessmentExplanation

__all__ = [
    'LearnerXPGrant',
    'LearnerAppearance',
    'LearnerFollow', 'LearnerFollowNotification',
    'DiscussionQuestion', 'DiscussionAnswer', 'DiscussionTag', 'DiscussionQuestionVote', 'DiscussionAnswerVote',
    'CoinWallet', 'CoinTransaction', 'ChallengeCoinStake', 'CoinPackage', 'CoinPurchase', 'CoinPaymentEvent', 'CoinReward',
    'LevelRewardCursor', 'RewardVoucher', 'LevelReward', 'RewardNotification', 'RewardAudit', 'RewardSetting',
    'Learner', 'LearnerPath', 'LearnerCredential', 'TopicProgress', 'SavedTopic', 'QuizAttempt',
    'QuizAttemptAnswer', 'LearnerTopicInsight', 'LearningActivity', 'Provider',
    'CertificationPath', 'CertificationJourney', 'CertificationJourneyStep',
    'CredentialCategory', 'Credential', 'PathCredential', 'CredentialRecommendation', 'CredentialPrerequisite', 'CredentialPathway', 'CredentialPathwayStep',
    'Topic', 'PathTopic', 'TopicTerm', 'TopicMedia', 'DocumentationLink', 'CertificationAsset',
    'BlogPost', 'BlogPostVersion', 'AIAgent', 'AIGenerationRun', 'Quiz', 'Question',
    'QuestionOption', 'CertificationExam', 'ExamQuestionSet', 'ExamQuestion',
    'ExamQuestionOption', 'PracticeTestAttempt', 'PracticeTestAttemptAnswer',
    'PathFinalExamBank', 'CourseFinalExamAttempt', 'CourseFinalExamAnswer',
    'LearnerCertificate',
    'CertificateOnboardingRequest',
    'CloudpathUser', 'AuthSession', 'SocialIdentity', 'OAuthAttempt', 'GoogleSignup', 'EmailSignup',
    'AIUsagePeriod', 'AITokenWallet', 'AITokenTransaction', 'AIUsageEvent',
    'AITokenTopUpPackage', 'AITokenPurchase', 'AIUsageAlert', 'AIPaymentWebhookEvent',
    'LearnerStudyGoal', 'LearnerStudyPlan', 'LearnerResume', 'LearnerFeedback', 'ProgressShare', 'SupportTicket', 'SupportTicketReply',
    'LearnerMistake',
    'QuizChallenge', 'QuizChallengeBlock', 'QuizChallengeSearchLimit',
    'QuizChallengeSelection',
    'QuizChallengeNotification',
    'QuizChallengePresence',
    'SubscriptionPlan', 'UserSubscription', 'PaymentTransaction', 'PaymentWebhookEvent',
]
from .exam_sessions import ExamSession
