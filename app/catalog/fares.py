from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.catalog.models import RouteStop
from app.core.errors import RouteFareUnavailable


def check_fare(total_cents: int | None, priced_legs: int, origin: int, destination: int) -> int:
    """Price of the stretch, or RouteFareUnavailable if any of its legs has no price.

    SUM skips NULL, so a missing price would make the stretch cheaper with no
    error at all. COUNT(column) skips NULL too: comparing it with the number of
    legs (destination - origin) is how we notice the gap.
    """
    if total_cents is None or priced_legs != destination - origin:
        raise RouteFareUnavailable
    return total_cents


def stretch_fare(session: Session, route_id: int, origin: int, destination: int) -> int:
    """Sum of the leg prices from stop `origin` to stop `destination`, in one query."""
    row = session.execute(
        select(
            func.sum(RouteStop.price_to_next_cents).label("total"),
            func.count(RouteStop.price_to_next_cents).label("priced"),
        ).where(
            RouteStop.route_id == route_id,
            RouteStop.position >= origin,
            RouteStop.position < destination,
        )
    ).one()
    return check_fare(row.total, row.priced, origin, destination)
