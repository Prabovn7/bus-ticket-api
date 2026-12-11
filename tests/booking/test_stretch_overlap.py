from concurrent.futures import ThreadPoolExecutor
from datetime import timedelta

from sqlalchemy import create_engine, select
from sqlalchemy.orm import Session

from app.booking.models import Reservation, ReservationStatus, SeatLeg
from app.booking.service import expire_holds, hold_seat
from app.core.errors import SeatUnavailable
from app.users.models import User

SEAT = 7


def make_users(session, amount: int) -> list[int]:
    session.add_all(
        [
            User(email=f"rider{n}@exemplo.com", password_hash="x" * 20, name=f"Rider {n}")
            for n in range(amount)
        ]
    )
    session.commit()
    return list(session.scalars(select(User.id).order_by(User.id)))


def race(db_engine, clock, trip_id: int, requests: list[tuple[int, int, int]]) -> list[bool]:
    """Run one hold per (user_id, origin, destination) at once. True means it won."""
    engine = create_engine(db_engine.url, pool_size=40, max_overflow=0)

    def attempt(request: tuple[int, int, int]) -> bool:
        user_id, origin, destination = request
        with Session(engine) as own_session:
            try:
                hold_seat(own_session, clock, user_id, trip_id, SEAT, origin, destination)
            except SeatUnavailable:
                return False
            return True

    with ThreadPoolExecutor(max_workers=len(requests)) as pool:
        results = list(pool.map(attempt, requests))
    engine.dispose()
    return results


def leg_owners(session) -> list[tuple[int, int]]:
    """(leg_index, reservation_id) of every occupied leg, in leg order."""
    rows = session.execute(
        select(SeatLeg.leg_index, SeatLeg.reservation_id).order_by(SeatLeg.leg_index)
    )
    return [(leg_index, reservation_id) for leg_index, reservation_id in rows]


def test_a_to_c_against_b_to_d_has_one_winner(db_engine, session, clock, trip):
    user_ids = make_users(session, 100)
    trip_id = trip.id
    session.rollback()
    # Alternate the two stretches so neither group gets a head start.
    requests = [
        (user_id, 1, 3) if n % 2 == 0 else (user_id, 2, 4) for n, user_id in enumerate(user_ids)
    ]

    results = race(db_engine, clock, trip_id, requests)

    assert results.count(True) == 1
    assert results.count(False) == 99
    reservations = session.scalars(select(Reservation)).all()
    assert len(reservations) == 1
    winner = reservations[0]
    legs = session.scalars(select(SeatLeg).order_by(SeatLeg.leg_index)).all()
    assert [leg.leg_index for leg in legs] == list(
        range(winner.origin_position, winner.destination_position)
    )
    assert len(legs) == 2
    assert all(leg.reservation_id == winner.id for leg in legs)


def test_a_to_b_and_b_to_c_both_win(db_engine, session, clock, trip):
    first_id, second_id = make_users(session, 2)
    trip_id = trip.id
    session.rollback()

    results = race(db_engine, clock, trip_id, [(first_id, 1, 2), (second_id, 2, 3)])

    assert results == [True, True]
    legs = session.scalars(select(SeatLeg).order_by(SeatLeg.leg_index)).all()
    assert [leg.leg_index for leg in legs] == [1, 2]
    assert legs[0].reservation_id != legs[1].reservation_id


def test_hundred_holds_on_one_partial_stretch_have_one_winner(db_engine, session, clock, trip):
    user_ids = make_users(session, 100)
    trip_id = trip.id
    session.rollback()

    results = race(db_engine, clock, trip_id, [(user_id, 2, 3) for user_id in user_ids])

    assert results.count(True) == 1
    assert results.count(False) == 99
    assert len(session.scalars(select(Reservation)).all()) == 1
    legs = session.scalars(select(SeatLeg)).all()
    assert [leg.leg_index for leg in legs] == [2]


def test_expired_a_to_c_is_taken_over_by_b_to_d(session, clock, trip):
    first_user, second_user = make_users(session, 2)
    old_id = hold_seat(session, clock, first_user, trip.id, SEAT, 1, 3).id
    assert leg_owners(session) == [(1, old_id), (2, old_id)]
    clock.advance(timedelta(minutes=11))

    new_id = hold_seat(session, clock, second_user, trip.id, SEAT, 2, 4).id

    # Leg 1 was not requested, so it still points at the overdue hold.
    assert leg_owners(session) == [(1, old_id), (2, new_id), (3, new_id)]

    assert expire_holds(session, clock) == 1

    assert leg_owners(session) == [(2, new_id), (3, new_id)]
    assert session.get(Reservation, old_id).status == ReservationStatus.EXPIRED
    assert session.get(Reservation, new_id).status == ReservationStatus.HELD
