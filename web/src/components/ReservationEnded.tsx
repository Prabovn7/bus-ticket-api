import { Link } from 'react-router'
import type { Reservation } from '../api/types'
import ErrorMessage from './ErrorMessage'

interface ReservationEndedProps {
  reservation: Reservation
  message: string
}

/** A reserva acabou (prazo vencido ou assento perdido): a saída é escolher outro assento. */
function ReservationEnded({ reservation, message }: ReservationEndedProps) {
  const { trip_id, origin_position, destination_position } = reservation
  return (
    <div className="quadro quadro-estado">
      <ErrorMessage>{message}</ErrorMessage>
      <Link
        className="botao botao-quadro"
        to={`/viagens/${trip_id}?de=${origin_position}&ate=${destination_position}`}
      >
        Escolher outro assento
      </Link>
    </div>
  )
}

export default ReservationEnded
