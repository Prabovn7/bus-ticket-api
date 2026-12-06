from app.core.errors import InvalidStretch


def legs_for(origin_position: int, destination_position: int) -> list[int]:
    """Legs a trip between two stops crosses, in ascending order.

    Stops are numbered from 1 and leg k links stop k to stop k + 1, so a ride
    from stop 1 to stop 4 crosses legs 1, 2 and 3.
    """
    if origin_position < 1 or origin_position >= destination_position:
        raise ValueError("origin must be at least 1 and come before destination")
    return list(range(origin_position, destination_position))


def resolve_stretch(
    last_position: int, origin: int | None, destination: int | None
) -> tuple[int, int]:
    """The stretch a client asked for, checked against the trip's stops.

    Neither given means the whole trip. Only one given, or a stretch that is
    empty, backwards or outside 1..last_position, raises InvalidStretch (422).
    """
    if origin is None and destination is None:
        return 1, last_position
    if origin is None or destination is None:
        raise InvalidStretch
    if not 1 <= origin < destination <= last_position:
        raise InvalidStretch
    return origin, destination
