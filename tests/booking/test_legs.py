import pytest

from app.booking.legs import legs_for, resolve_stretch
from app.core.errors import InvalidStretch


def test_full_trip_covers_every_leg():
    assert legs_for(1, 4) == [1, 2, 3]


def test_single_leg_trip():
    assert legs_for(2, 3) == [2]


def test_legs_are_in_ascending_order():
    legs = legs_for(1, 6)
    assert legs == sorted(legs)


@pytest.mark.parametrize(
    ("origin", "destination"),
    [(3, 3), (4, 2), (0, 2), (-1, 3)],
)
def test_invalid_positions_are_rejected(origin, destination):
    with pytest.raises(ValueError):
        legs_for(origin, destination)


# resolve_stretch: the trip in these tests has 4 stops (last_position = 4).


def test_no_stretch_means_the_whole_trip():
    assert resolve_stretch(4, None, None) == (1, 4)


@pytest.mark.parametrize(
    ("origin", "destination"),
    [(2, 3), (1, 4), (1, 2), (3, 4)],
)
def test_valid_stretch_is_kept(origin, destination):
    assert resolve_stretch(4, origin, destination) == (origin, destination)


@pytest.mark.parametrize(
    ("origin", "destination"),
    [
        (2, None),  # only one of the two
        (None, 3),
        (3, 3),  # empty stretch
        (3, 2),  # backwards
        (0, 2),  # before the first stop
        (2, 5),  # after the last stop
    ],
)
def test_invalid_stretch_is_rejected(origin, destination):
    with pytest.raises(InvalidStretch):
        resolve_stretch(4, origin, destination)
