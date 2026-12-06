"""The learner's saved explorer, independent of browser and login sessions."""
import uuid

from sqlalchemy import ForeignKey, JSON
from sqlalchemy.orm import Mapped, mapped_column

from app.database.base import Base
from app.models.base import updated


class LearnerAppearance(Base):
    __tablename__ = "learner_appearances"

    learner_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("learners.id", ondelete="CASCADE"), primary_key=True
    )
    appearance: Mapped[dict] = mapped_column(JSON, nullable=False)
    updated_at = updated()
