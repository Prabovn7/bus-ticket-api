from datetime import UTC, datetime

import pytest
from sqlalchemy import select

from app.booking.models import Reservation, ReservationStatus, SeatLeg
from app.booking.service import hold_seat
from app.core.errors import TripAlreadyDeparted
from app.payments.gateway import Scenario
from app.payments.models import Payment, PaymentStatus
from app.payments.service import cancel_reservation, pay_reservation

SEAT = 7
# Campinas is stop 2: the bus leaves São Paulo at 08:00 and Campinas at 09:00.
CAMPINAS_DEPARTURE = datetime(2026, 11, 21, 9, 0, tzinfo=UTC)


@pytest.fixture
def paid_stretch(session, clock, gateway, user, trip) -> Reservation:
    """A paid reservation from Campinas (stop 2) to Ribeirão Preto (stop 3)."""
    reservation = hold_seat(session, clock, user.id, trip.id, SEAT, 2, 3)
    pay_reservation(
        session, clock, gateway, user.id, reservation.id, "pay-stretch", Scenario.APPROVE
    )
    session.refresh(reservation)
    return reservation


def move_to(clock, moment: datetime) -> None:
    clock.advance(moment - clock.now())


def test_pay_a_partial_stretch(session, clock, other_user, trip, paid_stretch):
    assert paid_stretch.status == ReservationStatus.PAID
    assert session.scalars(select(Payment.amount_cents)).one() == 3000
    leg = session.scalars(select(SeatLeg)).one()
    assert (leg.leg_index, leg.expires_at) == (2, None)

    # The same seat is still for sale before and after the paid stretch.
    before = hold_seat(session, clock, other_user.id, trip.id, SEAT, 1, 2)
    after = hold_seat(session, clock, other_user.id, trip.id, SEAT, 3, 4)

    assert (before.status, after.status) == (ReservationStatus.HELD, ReservationStatus.HELD)


def test_cancel_partial_stretch_until_its_origin_departs(
    session, clock, gateway, user, paid_stretch
):
    # 08:59: the trip already left São Paulo, but not yet Campinas.
    move_to(clock, datetime(2026, 11, 21, 8, 59, tzinfo=UTC))

    result = cancel_reservation(session, clock, gateway, user.id, paid_stretch.id)

    assert (result.status, result.refund_status) == ("cancelled", "refunded")
    assert len(gateway.refunds) == 1
    assert session.scalars(select(Payment.status)).one() == PaymentStatus.REFUNDED
    assert session.scalars(select(SeatLeg)).all() == []


def test_cancel_partial_stretch_is_refused_once_its_origin_departs(
    session, clock, gateway, user, paid_stretch
):
    move_to(clock, CAMPINAS_DEPARTURE)

    with pytest.raises(TripAlreadyDeparted):
        cancel_reservation(session, clock, gateway, user.id, paid_stretch.id)

    session.refresh(paid_stretch)
    assert paid_stretch.status == ReservationStatus.PAID
    assert gateway.refunds == []
    assert len(session.scalars(select(SeatLeg)).all()) == 1
