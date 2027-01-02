import { useTrip } from '../hooks/useTrip'
import type { Reservation } from '../api/types'

/** O trecho da reserva pelos nomes das cidades. Sem os dados da viagem, não mostra nada. */
function StretchName({ reservation }: { reservation: Reservation }) {
  const trip = useTrip(reservation.trip_id)
  const cityAt = (position: number) =>
    trip?.stops.find((stop) => stop.position === position)?.city_name
  const origin = cityAt(reservation.origin_position)
  const destination = cityAt(reservation.destination_position)
  if (origin === undefined || destination === undefined) {
    return null
  }
  return (
    <p>
      Trecho: {origin} → {destination}
    </p>
  )
}

export default StretchName
