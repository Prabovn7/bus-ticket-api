import type { Reservation, TripDetail } from '../api/types'

/** "Origem → Destino" da reserva, ou null se a viagem não veio ou não tem essas paradas. */
export function stretchName(
  trip: TripDetail | null | undefined,
  reservation: Reservation,
): string | null {
  const cityAt = (position: number) =>
    trip?.stops.find((stop) => stop.position === position)?.city_name
  const origin = cityAt(reservation.origin_position)
  const destination = cityAt(reservation.destination_position)
  return origin && destination ? `${origin} → ${destination}` : null
}
