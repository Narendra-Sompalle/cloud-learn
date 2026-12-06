"""Welcome new learners by email after account creation."""

from app.core.config import settings
from app.services.mailer import send_branded_email


def send_welcome_email(email: str, display_name: str | None) -> None:
    send_branded_email(
        email,
        display_name,
        subject="Welcome to Cloud Learning!",
        body="Your Cloud Learning account is ready. Explore certification paths, study at your "
             "own pace, and track your progress as you go.",
        action_label="Start learning",
        action_url=settings.oauth_frontend_url,
        footer="You received this email because a Cloud Learning account was created with this "
               "address. If you didn't create an account, you can ignore this message.",
    )
