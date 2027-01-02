import type { Stop, Stretch } from '../api/types'
import { formatClock } from '../lib/formatting'

interface StopsLineProps {
  stops: Stop[]
  stretch: Stretch
}

/**
 * Desenho da rota com o trecho destacado, só em tela larga (CSS). É escondido dos leitores
 * de tela porque os seletores logo abaixo já dizem a origem e o destino.
 */
function StopsLine({ stops, stretch: { origin, destination } }: StopsLineProps) {
  return (
    <ol className="linha-paradas" aria-hidden="true">
      {stops.map(({ position, city_name, departure_at }) => {
        const inStretch = position >= origin && position <= destination
        const continues = position >= origin && position < destination
        return (
          <li
            key={position}
            className={[inStretch && 'no-trecho', continues && 'segue'].filter(Boolean).join(' ')}
          >
            <span>{city_name}</span>
            <span className="linha-hora">{formatClock(departure_at)}</span>
          </li>
        )
      })}
    </ol>
  )
}

export default StopsLine
