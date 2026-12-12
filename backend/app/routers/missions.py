from fastapi import APIRouter
from sqlalchemy import select

from app.deps import CurrentUser, DbSession
from app.models import Mission
from app.schemas import MissionOut

router = APIRouter(prefix="/api/missions", tags=["missions"])


@router.get("", response_model=list[MissionOut])
def list_missions(_: CurrentUser, db: DbSession) -> list[Mission]:
    return list(db.scalars(select(Mission).order_by(Mission.position)))
