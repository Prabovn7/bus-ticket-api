import { useEffect, useState } from 'react'
import { listReservations } from '../api/reservations'
import type { Hold, Reservation, Stretch } from '../api/types'

interface Found {
  key: string
  holds: Hold[]
}

/** Só uma reserva 'held' com prazo e tempo restante vira um hold que dá para retomar. */
export function toHold(reservation: Reservation): Hold | null {
  if (
    reservation.status !== 'held' ||
    reservation.expires_at === null ||
    reservation.expires_in_seconds === null ||
    reservation.expires_in_seconds <= 0
  ) {
    return null
  }
  return {
    id: reservation.id,
    trip_id: reservation.trip_id,
    seat_number: reservation.seat_number,
    origin_position: reservation.origin_position,
    destination_position: reservation.destination_position,
    status: reservation.status,
    price_cents: reservation.price_cents,
    expires_at: reservation.expires_at,
    expires_in_seconds: reservation.expires_in_seconds,
  }
}

/**
 * O hold ativo da pessoa neste trecho da viagem (sem trecho, qualquer um da viagem),
 * para retomar a contagem depois de recarregar.
 *
 * Só consulta com `enabled` (pessoa logada). Se a consulta falhar, segue sem hold: a escolha
 * de assento continua funcionando. `ready` é falso só enquanto a consulta está em andamento.
 * O resultado guarda a viagem e o trecho, então um resultado antigo nunca é usado.
 */
export function useActiveHold(
  tripId: number,
  enabled: boolean,
  stretch?: Stretch,
): { hold: Hold | null; ready: boolean } {
  const [found, setFound] = useState<Found | null>(null)

  // Um resultado por trecho: ao trocar, o tempo que falta vem atualizado do servidor.
  const key = `${tripId}:${stretch?.origin}:${stretch?.destination}`

  useEffect(() => {
    if (!enabled) {
      return
    }
    const controller = new AbortController()
    listReservations(controller.signal)
      .then((reservations) => {
        const holds = reservations
          .filter((reservation) => reservation.trip_id === tripId)
          .map(toHold)
          .filter((candidate): candidate is Hold => candidate !== null)
        setFound({ key, holds })
      })
      .catch(() => {
        if (!controller.signal.aborted) {
          setFound({ key, holds: [] })
        }
      })
    return () => controller.abort()
  }, [tripId, enabled, key])

  if (!enabled) {
    return { hold: null, ready: true }
  }
  const mine = found?.key === key ? found : null
  // A API devolve todas as reservas da pessoa: o trecho é filtrado aqui.
  const hold = mine?.holds.find(
    (candidate) =>
      stretch === undefined ||
      (candidate.origin_position === stretch.origin &&
        candidate.destination_position === stretch.destination),
  )
  return { hold: hold ?? null, ready: mine !== null }
}
