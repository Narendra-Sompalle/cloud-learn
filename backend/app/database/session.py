from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from app.core.config import settings

engine = create_engine(settings.database_url, pool_pre_ping=True, pool_size=5, max_overflow=10, pool_timeout=10, pool_recycle=1800)
SessionLocal = sessionmaker(engine, expire_on_commit=False)

from app.database.base import Base

def get_db():
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()
