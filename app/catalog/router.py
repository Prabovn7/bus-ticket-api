from datetime import date
from typing import Annotated

from fastapi import APIRouter, Depends, Path, Query
from sqlalchemy.orm import Session

from app.catalog import service
from app.catalog.schemas import CityOut, TripDetailOut, TripResult
from app.core.db import get_session

router = APIRouter(prefix="/api", tags=["catalog"])

SessionDep = Annotated[Session, Depends(get_session)]
# Largest value of a PostgreSQL integer: a bigger id would reach the database as an error.
MAX_ID = 2**31 - 1


@router.get("/cities", response_model=list[CityOut])
def list_cities(session: SessionDep):
    return service.list_cities(session)


@router.get("/trips", response_model=list[TripResult])
def search_trips(
    session: SessionDep,
    origin: int,
    destination: int,
    day: Annotated[date, Query(alias="date")],
):
    return service.search_trips(session, origin, destination, day)


# ":int" keeps this route from capturing /trips/availability, which booking declares later.
@router.get("/trips/{trip_id:int}", response_model=TripDetailOut)
def get_trip(trip_id: Annotated[int, Path(le=MAX_ID)], session: SessionDep):
    return service.get_trip(session, trip_id)
