from datetime import timedelta
from typing import NamedTuple

from sqlalchemy import and_, delete, func, or_, select, update
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.orm import Session

from app.booking.legs import legs_for, resolve_stretch
from app.booking.models import Reservation, ReservationStatus, SeatLeg
from app.catalog.fares import stretch_fare
from app.catalog.models import RouteStop, Trip
from app.core.clock import Clock
from app.core.errors import InvalidSeat, SeatUnavailable, TripAlreadyDeparted, TripNotFound

HOLD_DURATION = timedelta(minutes=10)


def _last_position(session: Session, route_id: int) -> int:
    """Position of the route's last stop: the end of the whole trip."""
    return session.scalar(
        select(func.max(RouteStop.position)).where(RouteStop.route_id == route_id)
    )


def hold_seat(
    session: Session,
    clock: Clock,
    user_id: int,
    trip_id: int,
    seat_number: int,
    origin_position: int | None = None,
    destination_position: int | None = None,
) -> Reservation:
    """Hold one seat on a stretch of the trip for 10 minutes, or raise SeatUnavailable.

    No stretch means the whole trip. Every check (seat, stretch, departure, fare)
    runs before the first write. Then the database decides who wins: every leg is
    inserted with ON CONFLICT against the UNIQUE (trip_id, seat_number, leg_index),
    so two buyers can never both get the same leg, while stretches that share no
    leg can both hold the same seat. If any leg is refused, the whole transaction
    is rolled back.
    """
    trip = session.get(Trip, trip_id)
    if trip is None:
        raise TripNotFound
    if not 1 <= seat_number <= trip.capacity:
        raise InvalidSeat

    origin, destination = resolve_stretch(
        _last_position(session, trip.route_id), origin_position, destination_position
    )

    now = clock.now()
    origin_offset = session.scalar(
        select(RouteStop.offset_minutes).where(
            RouteStop.route_id == trip.route_id, RouteStop.position == origin
        )
    )
    if now >= trip.departure_at + timedelta(minutes=origin_offset):
        raise TripAlreadyDeparted

    price_cents = stretch_fare(session, trip.route_id, origin, destination)
    expires_at = now + HOLD_DURATION
    reservation = Reservation(
        user_id=user_id,
        trip_id=trip_id,
        seat_number=seat_number,
        origin_position=origin,
        destination_position=destination,
        price_cents=price_cents,
        expires_at=expires_at,
    )
    session.add(reservation)
    session.flush()

    for leg_index in legs_for(origin, destination):  # ascending, so holds never deadlock
        statement = (
            insert(SeatLeg)
            .values(
                trip_id=trip_id,
                seat_number=seat_number,
                leg_index=leg_index,
                reservation_id=reservation.id,
                expires_at=expires_at,
            )
            .on_conflict_do_update(
                index_elements=[SeatLeg.trip_id, SeatLeg.seat_number, SeatLeg.leg_index],
                set_={"reservation_id": reservation.id, "expires_at": expires_at},
                where=and_(SeatLeg.expires_at.is_not(None), SeatLeg.expires_at < now),
            )
            .returning(SeatLeg.leg_index)
        )
        if session.execute(statement).first() is None:
            session.rollback()
            raise SeatUnavailable

    session.commit()
    return reservation


def expire_holds(session: Session, clock: Clock, batch_size: int = 100) -> int:
    """Mark overdue holds as expired and free their legs. Returns how many expired.

    FOR UPDATE SKIP LOCKED lets several expirers run at once: each one takes the
    overdue reservations nobody else holds, instead of waiting for them. Paid
    reservations never match, and a leg is deleted only if it still belongs to the
    reservation being expired, so a buyer who already took the seat over keeps it.
    """
    now = clock.now()
    reservation_ids = list(
        session.scalars(
            select(Reservation.id)
            .where(Reservation.status == ReservationStatus.HELD, Reservation.expires_at < now)
            .order_by(Reservation.id)
            .limit(batch_size)
            .with_for_update(skip_locked=True)
        )
    )
    if not reservation_ids:
        session.rollback()
        return 0

    session.execute(delete(SeatLeg).where(SeatLeg.reservation_id.in_(reservation_ids)))
    session.execute(
        update(Reservation)
        .where(Reservation.id.in_(reservation_ids))
        .values(status=ReservationStatus.EXPIRED)
    )
    session.commit()
    return len(reservation_ids)


class SeatStatus(NamedTuple):
    seat_number: int
    status: str  # "free" | "held" | "taken" | "partial"


def seat_statuses(
    session: Session,
    clock: Clock,
    trip_id: int,
    origin_position: int | None = None,
    destination_position: int | None = None,
) -> list[SeatStatus]:
    """Status of every seat for a stretch of the trip, from the legs and the clock.

    No stretch means the whole trip; the pair is checked like in hold_seat
    (InvalidStretch, 422). Inside the stretch, a paid leg makes the seat
    "taken" and an active hold makes it "held". With nothing inside, an active
    leg outside the stretch makes it "partial": still for sale, but someone
    else rides that seat on another part of the trip.

    An overdue hold counts as free right away, inside or outside the stretch:
    availability never waits for the expirer, which is only housekeeping
    (ADR 0005). The boundary matches hold_seat: a hold is over only when
    expires_at < now, so at the exact instant it still belongs to the first buyer.
    """
    trip = session.get(Trip, trip_id)
    if trip is None:
        raise TripNotFound
    origin, destination = resolve_stretch(
        _last_position(session, trip.route_id), origin_position, destination_position
    )

    now = clock.now()
    inside = and_(SeatLeg.leg_index >= origin, SeatLeg.leg_index < destination)
    active = or_(SeatLeg.expires_at.is_(None), SeatLeg.expires_at >= now)
    rows = session.execute(
        select(
            SeatLeg.seat_number,
            func.bool_or(SeatLeg.expires_at.is_(None)).filter(inside).label("taken"),
            func.bool_or(SeatLeg.expires_at >= now).filter(inside).label("held"),
            func.bool_or(active).filter(~inside).label("elsewhere"),
        )
        .where(SeatLeg.trip_id == trip_id)
        .group_by(SeatLeg.seat_number)
    )
    by_seat = {row.seat_number: row for row in rows}

    result = []
    for seat_number in range(1, trip.capacity + 1):
        row = by_seat.get(seat_number)
        # bool_or with FILTER is NULL when no leg passes the filter: falsy, as wanted.
        if row is not None and row.taken:
            status = "taken"
        elif row is not None and row.held:
            status = "held"
        elif row is not None and row.elsewhere:
            status = "partial"
        else:
            status = "free"
        result.append(SeatStatus(seat_number, status))
    return result


class TripAvailability(NamedTuple):
    trip_id: int
    capacity: int
    free: int


def free_seat_counts(session: Session, clock: Clock, trip_ids: list[int]) -> list[TripAvailability]:
    """How many seats are free on each of the given trips, in one query.

    A seat is busy when it has a paid leg or a hold that is not over yet (the same
    rule as seat_statuses), and it counts once however many legs it occupies.
    Unknown trips are left out, so one stale id never breaks the others.
    """
    ids = sorted(set(trip_ids))
    if not ids:
        return []

    now = clock.now()
    busy = (
        select(
            SeatLeg.trip_id,
            func.count(SeatLeg.seat_number.distinct()).label("busy_seats"),
        )
        .where(
            SeatLeg.trip_id.in_(ids),
            or_(SeatLeg.expires_at.is_(None), SeatLeg.expires_at >= now),
        )
        .group_by(SeatLeg.trip_id)
        .subquery()
    )
    rows = session.execute(
        select(Trip.id, Trip.capacity, func.coalesce(busy.c.busy_seats, 0))
        .outerjoin(busy, busy.c.trip_id == Trip.id)
        .where(Trip.id.in_(ids))
        .order_by(Trip.id)
    )
    return [
        TripAvailability(trip_id, capacity, capacity - busy_seats)
        for trip_id, capacity, busy_seats in rows
    ]
