import { screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'
import type { TripDetail } from '../api/types'
import { jsonResponse, stubRoutes } from '../test/http'
import { approved, payButton, renderPayment, reservationOf } from '../test/payment'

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
    departure_at: '2026-11-21T08:00:00Z',
    price_to_next_cents: index < 3 ? 3000 : null,
  })),
}

const reservation = reservationOf({ origin_position: 2, destination_position: 3 })
const STRETCH = 'Trecho: Campinas → Ribeirão Preto'

describe('PaymentPage: trecho pelas cidades', () => {
  it('a reserva à espera do pagamento mostra as cidades do trecho', async () => {
    stubRoutes({
      '/api/reservations/31': [jsonResponse(reservation)],
      '/api/trips/7': [jsonResponse(trip)],
    })
    renderPayment()

    expect(await screen.findByText(STRETCH)).toBeInTheDocument()
  })

  it('a viagem confirmada também mostra o trecho', async () => {
    stubRoutes({
      '/api/reservations/31': [jsonResponse(reservation)],
      '/api/reservations/31/pay': [jsonResponse(approved)],
      '/api/trips/7': [jsonResponse(trip), jsonResponse(trip)],
    })
    const user = userEvent.setup()
    renderPayment()

    await user.click(await payButton())

    expect(await screen.findByRole('heading', { name: 'Viagem confirmada' })).toBeInTheDocument()
    expect(await screen.findByText(STRETCH)).toBeInTheDocument()
  })

  it('se a consulta da viagem falhar, o pagamento continua, sem o trecho', async () => {
    stubRoutes({ '/api/reservations/31': [jsonResponse(reservation)] })
    renderPayment()

    expect(await payButton()).toBeInTheDocument()
    expect(screen.queryByText(/^Trecho:/)).toBeNull()
  })
})
