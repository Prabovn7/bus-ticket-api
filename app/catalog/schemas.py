from datetime import datetime

from pydantic import BaseModel, ConfigDict


class CityOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    name: str
    uf: str


class TripResult(BaseModel):
    trip_id: int
    departure_at: datetime
    arrival_at: datetime
    price_cents: int
    capacity: int
    origin_position: int
    destination_position: int


class StopOut(BaseModel):
    position: int
    city_id: int
    city_name: str
    uf: str
    departure_at: datetime
    price_to_next_cents: int | None


class TripDetailOut(BaseModel):
    trip_id: int
    departure_at: datetime
    capacity: int
    stops: list[StopOut]
