from datetime import UTC, datetime

from sqlalchemy import select

from app.catalog.models import City


def test_trip_detail_lists_the_stops_in_order(client, session, trip):
    response = client.get(f"/api/trips/{trip.id}")

    assert response.status_code == 200
    body = response.json()
    assert (body["trip_id"], body["capacity"]) == (trip.id, 40)
    assert datetime.fromisoformat(body["departure_at"]) == datetime(2026, 11, 21, 8, 0, tzinfo=UTC)
    stops = body["stops"]
    assert [(s["position"], s["city_name"], s["price_to_next_cents"]) for s in stops] == [
        (1, "São Paulo", 2500),
        (2, "Campinas", 3000),
        (3, "Ribeirão Preto", 2490),
        (4, "Uberaba", None),
    ]
    campinas = session.scalar(select(City).where(City.name == "Campinas"))
    assert (stops[1]["city_id"], stops[1]["uf"]) == (campinas.id, "SP")


def test_each_stop_has_its_own_departure_time(client, trip):
    stops = client.get(f"/api/trips/{trip.id}").json()["stops"]

    # The offset in the response follows the database session, so compare in UTC.
    times = [datetime.fromisoformat(s["departure_at"]).astimezone(UTC) for s in stops]
    assert [t.strftime("%H:%M") for t in times] == ["08:00", "09:00", "10:30", "12:00"]


def test_unknown_trip_returns_the_domain_404(client):
    response = client.get("/api/trips/999")

    assert response.status_code == 404
    assert response.json()["code"] == "trip_not_found"


def test_an_id_too_big_for_the_database_returns_422(client):
    assert client.get("/api/trips/99999999999").status_code == 422
