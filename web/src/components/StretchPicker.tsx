import type { Stop, Stretch, TripDetail } from '../api/types'
import { formatBRL, formatClock } from '../lib/formatting'
import StopsLine from './StopsLine'

interface StretchPickerProps {
  trip: TripDetail
  /** Sem trecho, vale a viagem inteira. */
  stretch: Stretch | undefined
  disabled: boolean
  onChange: (stretch: Stretch) => void
}

function stopLabel(stop: Stop): string {
  return `${stop.city_name} (${stop.uf}), ${formatClock(stop.departure_at)}`
}

/** Soma das pernas entre as duas paradas; null se faltar o preço de alguma. */
function stretchPrice(stops: Stop[], { origin, destination }: Stretch): number | null {
  let total = 0
  for (const stop of stops) {
    if (stop.position >= origin && stop.position < destination) {
      if (stop.price_to_next_cents === null) return null
      total += stop.price_to_next_cents
    }
  }
  return total
}

function StretchPicker({ trip, stretch, disabled, onChange }: StretchPickerProps) {
  const last = trip.stops[trip.stops.length - 1].position
  const current = stretch ?? { origin: trip.stops[0].position, destination: last }
  const price = stretchPrice(trip.stops, current)

  function changeOrigin(origin: number) {
    // O destino escolhido continua valendo se ainda vier depois da nova origem.
    const destination = current.destination > origin ? current.destination : last
    onChange({ origin, destination })
  }

  return (
    <div className="trecho">
      <StopsLine stops={trip.stops} stretch={current} />
      <div className="campo">
        <label htmlFor="trecho-origem">Origem</label>
        <select
          id="trecho-origem"
          value={current.origin}
          disabled={disabled}
          onChange={(event) => changeOrigin(Number(event.target.value))}
        >
          {trip.stops.slice(0, -1).map((stop) => (
            <option key={stop.position} value={stop.position}>
              {stopLabel(stop)}
            </option>
          ))}
        </select>
      </div>

      <div className="campo">
        <label htmlFor="trecho-destino">Destino</label>
        <select
          id="trecho-destino"
          value={current.destination}
          disabled={disabled}
          onChange={(event) =>
            onChange({ origin: current.origin, destination: Number(event.target.value) })
          }
        >
          {trip.stops
            .filter((stop) => stop.position > current.origin)
            .map((stop) => (
              <option key={stop.position} value={stop.position}>
                {stopLabel(stop)}
              </option>
            ))}
        </select>
      </div>

      {price === null ? null : (
        <p className="trecho-preco">
          Preço deste trecho: <strong>{formatBRL(price)}</strong>
        </p>
      )}
    </div>
  )
}

export default StretchPicker
