from datetime import datetime
from typing import Annotated

from fastapi import APIRouter, Depends, Query
from pydantic import Field

from app.booking import service
from app.booking.models import Reservation
from app.booking.schemas import (
    HoldIn,
    ReservationOut,
    SeatMapOut,
    SeatOut,
    TripAvailabilityOut,
)
from app.core.clock import Clock, get_clock
from app.core.errors import InvalidSearch
from app.users.dependencies import CurrentUser, SessionDep

router = APIRouter(prefix="/api", tags=["booking"])

ClockDep = Annotated[Clock, Depends(get_clock)]

# "trip:origin:destination". At most 9 digits, so a huge id never reaches the database.
StretchParam = Annotated[str, Field(pattern=r"^\d{1,9}:\d{1,9}:\d{1,9}$")]


def _hold_out(reservation: Reservation, now: datetime) -> ReservationOut:
    # floor: nunca prometer mais tempo do que existe; mínimo 0
    seconds_left = max(0, int((reservation.expires_at - now).total_seconds()))
    return ReservationOut(
        id=reservation.id,
        trip_id=reservation.trip_id,
        seat_number=reservation.seat_number,
        origin_position=reservation.origin_position,
        destination_position=reservation.destination_position,
        status=reservation.status,
        price_cents=reservation.price_cents,
        expires_at=reservation.expires_at,
        expires_in_seconds=seconds_left,
    )


@router.post("/trips/{trip_id}/holds", response_model=ReservationOut, status_code=201)
def create_hold(
    trip_id: int, body: HoldIn, session: SessionDep, user: CurrentUser, clock: ClockDep
):
    reservation = service.hold_seat(
        session,
        clock,
        user.id,
        trip_id,
        body.seat_number,
        origin_position=body.origin_position,
        destination_position=body.destination_position,
    )
    return _hold_out(reservation, clock.now())


@router.get("/trips/availability", response_model=list[TripAvailabilityOut])
def trips_availability(
    session: SessionDep,
    clock: ClockDep,
    trip_ids: Annotated[list[int] | None, Query(max_length=50)] = None,
    stretch: Annotated[list[StretchParam] | None, Query(max_length=50)] = None,
):
    # trip_ids asks for the whole trip; each stretch carries its own positions.
    stretches = [(trip_id, None, None) for trip_id in trip_ids or []]
    for item in stretch or []:
        trip_id, origin, destination = (int(part) for part in item.split(":"))
        stretches.append((trip_id, origin, destination))
    if not stretches:
        raise InvalidSearch("Informe ao menos uma viagem.")
    return service.free_seat_counts_by_stretch(session, clock, stretches)


@router.get("/trips/{trip_id}/seats", response_model=SeatMapOut)
def list_seats(
    trip_id: int,
    session: SessionDep,
    clock: ClockDep,
    origin_position: int | None = None,
    destination_position: int | None = None,
):
    # Both or neither, like the hold: the service checks the pair (InvalidStretch, 422).
    seats = service.seat_statuses(
        session,
        clock,
        trip_id,
        origin_position=origin_position,
        destination_position=destination_position,
    )
    return SeatMapOut(
        trip_id=trip_id,
        capacity=len(seats),
        seats=[SeatOut(seat_number=s.seat_number, status=s.status) for s in seats],
    )
