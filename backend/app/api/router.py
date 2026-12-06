from app.api.routes.cartoon_avatar import router as cartoon_avatar_router
from app.api.routes.learner_appearance import router as learner_appearance_router
from fastapi import APIRouter
from app.api.routes.health import router as health_router
from app.api.routes.catalog import router as catalog_router
from app.api.routes.learners import router as learners_router
from app.api.routes.quizzes import router as quizzes_router
from app.api.routes.ai import router as ai_router
from app.api.routes.assessment_review import router as assessment_review_router
from app.api.routes.content import router as content_router
from app.api.routes.assets import router as assets_router
from app.api.routes.practice_tests import router as practice_tests_router
from app.api.routes.final_exams import router as final_exams_router
from app.api.routes.auth import router as auth_router
from app.api.routes.administrators import router as administrators_router
from app.api.routes.social_auth import router as social_auth_router
from app.api.routes.ai_usage import router as ai_usage_router
from app.api.routes.learner_profile import router as learner_profile_router
from app.api.routes.quiz_challenges import router as quiz_challenges_router
from app.api.routes.active_duels import router as active_duels_router
from app.api.routes.coins import router as coins_router
from app.api.routes.discussions import router as discussions_router
from app.api.routes.learner_follows import router as learner_follows_router
from app.api.routes.payments import router as payments_router

api_router = APIRouter()
api_router.include_router(health_router)
api_router.include_router(catalog_router)
api_router.include_router(learners_router)
api_router.include_router(quizzes_router)
api_router.include_router(ai_router)
api_router.include_router(assessment_review_router)
api_router.include_router(content_router)
api_router.include_router(assets_router)
api_router.include_router(practice_tests_router)
api_router.include_router(final_exams_router)
api_router.include_router(auth_router)
api_router.include_router(administrators_router)
api_router.include_router(social_auth_router)
api_router.include_router(ai_usage_router)
api_router.include_router(learner_profile_router)
api_router.include_router(quiz_challenges_router)
api_router.include_router(active_duels_router)
api_router.include_router(coins_router)
api_router.include_router(discussions_router)
api_router.include_router(learner_follows_router)
api_router.include_router(payments_router, prefix="/api/v1")
api_router.include_router(payments_router, prefix="/api", include_in_schema=False)

api_router.include_router(cartoon_avatar_router)
api_router.include_router(learner_appearance_router)
