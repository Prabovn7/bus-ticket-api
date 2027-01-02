import { authedFetch } from '../auth/authedFetch'
import { apiFetch } from './client'
import type { Hold, SeatMap, Stretch, TripAvailability, TripStretch } from './types'

/** Os dois campos que a API espera, ou nada: sem trecho, vale a viagem inteira. */
function stretchFields(stretch?: Stretch) {
  return stretch
    ? { origin_position: stretch.origin, destination_position: stretch.destination }
    : {}
}

/** Estado dos assentos de uma viagem, ou de um trecho dela. Público: não precisa de login. */
export function getSeatMap(
  tripId: number,
  signal?: AbortSignal,
  stretch?: Stretch,
): Promise<SeatMap> {
  const params = new URLSearchParams()
  for (const [name, position] of Object.entries(stretchFields(stretch))) {
    params.set(name, String(position))
  }
  const query = stretch ? `?${params.toString()}` : ''
  return apiFetch<SeatMap>(`/api/trips/${tripId}/seats${query}`, signal ? { signal } : undefined)
}

function fetchAvailability(
  params: URLSearchParams,
  signal?: AbortSignal,
): Promise<TripAvailability[]> {
  return apiFetch<TripAvailability[]>(
    `/api/trips/availability?${params.toString()}`,
    signal ? { signal } : undefined,
  )
}

/** Assentos livres de várias viagens numa chamada só (a API aceita até 50). Público. */
export function getAvailability(
  tripIds: number[],
  signal?: AbortSignal,
): Promise<TripAvailability[]> {
  const params = new URLSearchParams()
  for (const id of tripIds) {
    params.append('trip_ids', String(id))
  }
  return fetchAvailability(params, signal)
}

/** O mesmo, contando só o trecho de cada viagem (também até 50). Público. */
export function getStretchAvailability(
  stretches: TripStretch[],
  signal?: AbortSignal,
): Promise<TripAvailability[]> {
  const params = new URLSearchParams()
  for (const { tripId, origin, destination } of stretches) {
    params.append('stretch', `${tripId}:${origin}:${destination}`)
  }
  return fetchAvailability(params, signal)
}

/** Segura um assento por alguns minutos. Exige login; 409 se alguém já o segurou. */
export function createHold(
  tripId: number,
  seatNumber: number,
  signal?: AbortSignal,
  stretch?: Stretch,
): Promise<Hold> {
  return authedFetch<Hold>(`/api/trips/${tripId}/holds`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ seat_number: seatNumber, ...stretchFields(stretch) }),
    ...(signal ? { signal } : {}),
  })
}
