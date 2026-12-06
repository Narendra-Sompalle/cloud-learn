from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import select
from sqlalchemy.orm import Session
from app.database.session import get_db
from app.schemas.responses import HealthLiveResponse, HealthReadyResponse

router = APIRouter()

@router.get("/health/live", tags=["health"], response_model=HealthLiveResponse)
def live():
    return {"status": "ok"}


@router.get("/health/ready", tags=["health"], response_model=HealthReadyResponse)
def ready(db: Session = Depends(get_db)):
    try:
        db.execute(select(1))
        return {"status": "ready", "database": "ok"}
    except Exception:
        raise HTTPException(503, "Database unavailable")
