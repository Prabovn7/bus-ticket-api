import type { Reservation } from '../api/types'
import { formatBRL } from '../lib/formatting'
import HoloCard from './HoloCard'
import StretchName from './StretchName'

/** O pagamento foi aprovado: o cartão de destaque da viagem confirmada. */
function PaymentConfirmed({ reservation }: { reservation: Reservation }) {
  return (
    <HoloCard>
      <div className="confirmada">
        <h2>Viagem confirmada</h2>
        <p role="status">Pagamento aprovado.</p>
        <StretchName reservation={reservation} />
        <p>Assento: {reservation.seat_number}</p>
        <p>Valor: {formatBRL(reservation.price_cents)}</p>
      </div>
    </HoloCard>
  )
}

export default PaymentConfirmed
