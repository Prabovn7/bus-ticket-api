import { useTrip } from '../hooks/useTrip'
import type { Reservation } from '../api/types'
import { stretchName } from '../lib/stretch'

/** O trecho da reserva pelos nomes das cidades. Sem os dados da viagem, não mostra nada. */
function StretchName({ reservation }: { reservation: Reservation }) {
  const name = stretchName(useTrip(reservation.trip_id), reservation)
  return name ? <p>Trecho: {name}</p> : null
}

export default StretchName
