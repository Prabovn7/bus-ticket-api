import { useEffect, useState } from 'react'
import { getTrip } from '../api/catalog'
import { ApiRequestError } from '../api/client'
import type { TripDetail } from '../api/types'

/**
 * A viagem com as paradas, ou null enquanto carrega ou se falhar: sem as paradas não há
 * seletores, mas o mapa do trecho da URL continua funcionando.
 */
export function useTrip(tripId: number): TripDetail | null {
  const [trip, setTrip] = useState<TripDetail | null>(null)

  useEffect(() => {
    const controller = new AbortController()
    getTrip(tripId, controller.signal)
      .then((found) => {
        if (!controller.signal.aborted) setTrip(found)
      })
      .catch((error: unknown) => {
        if (!controller.signal.aborted && !(error instanceof ApiRequestError)) {
          throw error
        }
      })
    return () => controller.abort()
  }, [tripId])

  return trip?.trip_id === tripId ? trip : null
}
