import { within } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import type { TripDetail } from '../api/types'
import { jsonResponse } from '../test/http'
import { reservationOf } from '../test/payment'
import { itemFor, renderMyReservations, stubMyReservationsApi } from '../test/reservations'

const CITIES = ['São Paulo', 'Campinas', 'Ribeirão Preto', 'Uberaba']

const trip: TripDetail = {
  trip_id: 7,
  departure_at: '2026-11-21T08:00:00Z',
  capacity: 40,
  stops: CITIES.map((city_name, index) => ({
    position: index + 1,
    city_id: index + 1,
    city_name,
    uf: 'SP',
    departure_at: `2026-11-21T${String(8 + index).padStart(2, '0')}:00:00Z`,
    price_to_next_cents: index < 3 ? 3000 : null,
  })),
}

const first = reservationOf({
  id: 31,
  seat_number: 12,
  origin_position: 2,
  destination_position: 3,
})
const second = reservationOf({
  id: 32,
  seat_number: 5,
  origin_position: 3,
  destination_position: 4,
})

describe('MyReservationsPage: trecho pelas cidades', () => {
  it('mostra as cidades do trecho no lugar do número da viagem', async () => {
    stubMyReservationsApi([jsonResponse([first])], [], [trip])
    renderMyReservations()

    const item = await itemFor(12)
    expect(await within(item).findByText('Campinas → Ribeirão Preto')).toBeInTheDocument()
    expect(within(item).queryByText('Viagem 7')).toBeNull()
  })

  it('mostra a data e a hora de saída da cidade de origem, no horário de São Paulo', async () => {
    stubMyReservationsApi([jsonResponse([first, second])], [], [trip])
    renderMyReservations()

    expect(
      await within(await itemFor(12)).findByText('Saída: 21/11/2026 às 06:00'),
    ).toBeInTheDocument()
    expect(
      await within(await itemFor(5)).findByText('Saída: 21/11/2026 às 07:00'),
    ).toBeInTheDocument()
  })

  it('duas reservas da mesma viagem: uma só consulta, e cada uma com o seu trecho', async () => {
    const api = stubMyReservationsApi([jsonResponse([first, second])], [], [trip])
    renderMyReservations()

    expect(
      await within(await itemFor(12)).findByText('Campinas → Ribeirão Preto'),
    ).toBeInTheDocument()
    expect(
      await within(await itemFor(5)).findByText('Ribeirão Preto → Uberaba'),
    ).toBeInTheDocument()
    expect(api.tripReads).toEqual([7])
  })

  it('se a consulta da viagem falhar, fica o número da viagem e dá para cancelar', async () => {
    const api = stubMyReservationsApi([jsonResponse([first])])
    renderMyReservations()

    const item = await itemFor(12)
    await vi.waitFor(() => expect(api.tripReads).toEqual([7]))
    expect(within(item).getByText('Viagem 7')).toBeInTheDocument()
    expect(within(item).getByRole('button', { name: 'Cancelar reserva' })).toBeInTheDocument()
    expect(within(item).queryByText(/^Saída:/)).toBeNull()
  })
})
