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
from app.core.errors import (
    InvalidSeat,
    InvalidStretch,
    SeatUnavailable,
    TripAlreadyDeparted,
    TripNotFound,
)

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
    """How many seats are free on each of the given trips, over the whole route."""
    return free_seat_counts_by_stretch(
        session, clock, [(trip_id, None, None) for trip_id in trip_ids]
    )


def free_seat_counts_by_stretch(
    session: Session, clock: Clock, stretches: list[tuple[int, int | None, int | None]]
) -> list[TripAvailability]:
    """How many seats can be bought on each (trip_id, origin, destination).

    A seat is busy when a leg inside the stretch is paid or held (the same rule as
    seat_statuses, so "partial" counts as free), and it counts once however many
    legs it occupies. No positions means the whole trip. Unknown trips are left
    out, so one stale id never breaks the others. One trip with two different
    stretches is rejected: the answer has one entry per trip.
    """
    if not stretches:
        return []

    trip_ids = {trip_id for trip_id, _, _ in stretches}
    trips = {t.id: t for t in session.scalars(select(Trip).where(Trip.id.in_(trip_ids)))}
    last_positions = dict(
        session.execute(
            select(RouteStop.route_id, func.max(RouteStop.position))
            .where(RouteStop.route_id.in_({t.route_id for t in trips.values()}))
            .group_by(RouteStop.route_id)
        ).all()
    )

    ranges: dict[int, tuple[int, int]] = {}
    for trip_id, origin_position, destination_position in stretches:
        trip = trips.get(trip_id)
        if trip is None:
            continue
        resolved = resolve_stretch(
            last_positions[trip.route_id], origin_position, destination_position
        )
        if ranges.setdefault(trip_id, resolved) != resolved:
            raise InvalidStretch
    if not ranges:
        return []

    now = clock.now()
    inside = or_(
        *(
            and_(
                SeatLeg.trip_id == trip_id,
                SeatLeg.leg_index >= origin,
                SeatLeg.leg_index < destination,
            )
            for trip_id, (origin, destination) in ranges.items()
        )
    )
    busy = dict(
        session.execute(
            select(SeatLeg.trip_id, func.count(SeatLeg.seat_number.distinct()))
            .where(inside, or_(SeatLeg.expires_at.is_(None), SeatLeg.expires_at >= now))
            .group_by(SeatLeg.trip_id)
        ).all()
    )
    return [
        TripAvailability(
            trip_id, trips[trip_id].capacity, trips[trip_id].capacity - busy.get(trip_id, 0)
        )
        for trip_id in sorted(ranges)
    ]
