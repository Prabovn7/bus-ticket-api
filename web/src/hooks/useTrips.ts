import { useEffect, useState } from 'react'
import { getTrip } from '../api/catalog'
import { ApiRequestError } from '../api/client'
import type { TripDetail } from '../api/types'

/**
 * As viagens com as paradas, por id, uma consulta por viagem mesmo que o id se repita. A que
 * ainda não chegou, ou que falhou, fica de fora.
 */
export function useTrips(tripIds: number[]): ReadonlyMap<number, TripDetail> {
  // Texto, para o efeito não rodar de novo a cada render só porque a lista é outro array.
  const key = [...new Set(tripIds)].join(',')
  const [trips, setTrips] = useState<ReadonlyMap<number, TripDetail>>(new Map())

  useEffect(() => {
    const controller = new AbortController()
    for (const tripId of key.split(',').filter(Boolean).map(Number)) {
      getTrip(tripId, controller.signal)
        .then((trip) => {
          if (!controller.signal.aborted) {
            setTrips((current) => new Map(current).set(tripId, trip))
          }
        })
        .catch((error: unknown) => {
          if (!controller.signal.aborted && !(error instanceof ApiRequestError)) {
            throw error
          }
        })
    }
    return () => controller.abort()
  }, [key])

  return trips
}
