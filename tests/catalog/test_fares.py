import pytest
from sqlalchemy import update

from app.catalog.fares import check_fare, stretch_fare
from app.catalog.models import RouteStop
from app.core.errors import RouteFareUnavailable

# Prices of the `trip` fixture (tests/conftest.py): A->B 2500, B->C 3000, C->D 2490.


def test_check_fare_returns_the_total():
    assert check_fare(5500, 2, 1, 3) == 5500


def test_check_fare_refuses_a_missing_price():
    # Stretch 1 -> 3 crosses two legs, but only one of them has a price.
    with pytest.raises(RouteFareUnavailable):
        check_fare(2500, 1, 1, 3)


def test_check_fare_refuses_an_all_null_stretch():
    # SUM over only NULLs is NULL, and COUNT ignores NULL, so it is 0.
    with pytest.raises(RouteFareUnavailable):
        check_fare(None, 0, 2, 3)


def test_stretch_fare_sums_only_the_stretch(session, trip):
    assert stretch_fare(session, trip.route_id, 1, 3) == 5500
    assert stretch_fare(session, trip.route_id, 2, 4) == 5490
    assert stretch_fare(session, trip.route_id, 1, 4) == 7990


def test_stretch_fare_with_null_in_the_middle(session, trip):
    session.execute(
        update(RouteStop)
        .where(RouteStop.route_id == trip.route_id, RouteStop.position == 2)
        .values(price_to_next_cents=None)
    )
    session.commit()

    with pytest.raises(RouteFareUnavailable):
        stretch_fare(session, trip.route_id, 1, 4)
    # A stretch that does not cross the broken leg still has a price.
    assert stretch_fare(session, trip.route_id, 3, 4) == 2490
