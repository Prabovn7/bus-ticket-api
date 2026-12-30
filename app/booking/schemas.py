from datetime import datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict


class HoldIn(BaseModel):
    # A misspelled field must fail: ignoring it would hold (and charge) the whole trip.
    model_config = ConfigDict(extra="forbid")

    seat_number: int
    # Both or neither: neither means the whole trip. The service checks the
    # pair against the trip's stops (InvalidStretch, 422).
    origin_position: int | None = None
    destination_position: int | None = None


class ReservationOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    trip_id: int
    seat_number: int
    origin_position: int
    destination_position: int
    status: str
    price_cents: int
    expires_at: datetime
    expires_in_seconds: int


class SeatOut(BaseModel):
    seat_number: int
    status: Literal["free", "held", "taken", "partial"]


class SeatMapOut(BaseModel):
    trip_id: int
    capacity: int
    seats: list[SeatOut]


class TripAvailabilityOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    trip_id: int
    capacity: int
    free: int
