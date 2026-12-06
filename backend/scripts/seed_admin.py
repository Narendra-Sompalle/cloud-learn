"""Create/promote the configured initial Cloudpath administrator."""
from sqlalchemy import select

from app import models as m
from app.core.config import settings
from app.database.session import SessionLocal
from app.services.auth import hash_password


def main():
    email = (settings.admin_email or "").strip().lower()
    password = settings.admin_password or ""
    display_name = settings.admin_display_name.strip()
    if not email or len(password) < 8:
        raise SystemExit("Set ADMIN_EMAIL and ADMIN_PASSWORD (at least 8 characters) in .env")
    db = SessionLocal()
    try:
        user = db.scalar(select(m.CloudpathUser).where(m.CloudpathUser.email.ilike(email)))
        if user is None:
            user = m.CloudpathUser(email=email, password_hash=hash_password(password), is_admin=True)
            db.add(user)
            db.flush()
            db.add(m.Learner(user_id=user.id, display_name=display_name))
        else:
            user.is_admin = True
            user.password_hash = hash_password(password)
            if db.scalar(select(m.Learner.id).where(m.Learner.user_id == user.id)) is None:
                db.add(m.Learner(user_id=user.id, display_name=display_name))
        db.commit()
        print(f"Administrator account ready: {email}")
    finally:
        db.close()


if __name__ == "__main__":
    main()
