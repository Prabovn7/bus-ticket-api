import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { describe, expect, it, vi } from 'vitest'
import type { Hold, Reservation, Seat, SeatMap, TripDetail, User } from '../api/types'
import { routes } from '../router'
import { authWrapper, fakeAuth } from '../test/auth'
import { jsonResponse } from '../test/http'

const ME: User = { id: 1, email: 'ana@exemplo.com', name: 'Ana' }

// Partidas em São Paulo: 08:00, 09:30, 12:30 e 14:30.
const TRIP: TripDetail = {
  trip_id: 7,
  departure_at: '2026-10-20T11:00:00Z',
  capacity: 40,
  stops: [
    ['São Paulo', 'SP', '2026-10-20T11:00:00Z', 3500],
    ['Campinas', 'SP', '2026-10-20T12:30:00Z', 6000],
    ['Ribeirão Preto', 'SP', '2026-10-20T15:30:00Z', 5500],
    ['Uberaba', 'MG', '2026-10-20T17:30:00Z', null],
  ].map(([city_name, uf, departure_at, price], index) => ({
    position: index + 1,
    city_id: index + 1,
    city_name: city_name as string,
    uf: uf as string,
    departure_at: departure_at as string,
    price_to_next_cents: price as number | null,
  })),
}

const HOLD: Hold = {
  id: 31,
  trip_id: 7,
  seat_number: 7,
  origin_position: 2,
  destination_position: 3,
  status: 'held',
  price_cents: 6000,
  expires_at: '2026-11-20T12:10:00Z',
  expires_in_seconds: 600,
}

function mapResponse(): Response {
  const seats: Seat[] = Array.from({ length: 40 }, (_, index) => ({
    seat_number: index + 1,
    status: 'free',
  }))
  const body: SeatMap = { trip_id: 7, capacity: 40, seats }
  return jsonResponse(body)
}

function stubApi(
  trip: () => Response = () => jsonResponse(TRIP),
  reservations: Reservation[] = [],
) {
  const seatUrls: string[] = []
  let list = reservations
  vi.stubGlobal(
    'fetch',
    vi.fn<typeof fetch>((input) => {
      const url = String(input)
      if (url === '/api/trips/7') return Promise.resolve(trip())
      if (url.startsWith('/api/trips/7/seats')) {
        seatUrls.push(url)
        return Promise.resolve(mapResponse())
      }
      if (url === '/api/trips/7/holds') {
        // A partir daqui o servidor passa a listar a reserva, já com menos tempo.
        list = [{ ...HOLD, expires_in_seconds: 480, payment_status: null }]
        return Promise.resolve(jsonResponse(HOLD, 201))
      }
      return Promise.resolve(jsonResponse(list))
    }),
  )
  return { seatUrls }
}

function renderAt(path: string) {
  const router = createMemoryRouter(routes, { initialEntries: [path] })
  const auth = fakeAuth({ status: 'authenticated', user: ME })
  render(<RouterProvider router={router} />, { wrapper: authWrapper(auth) })
  return { router }
}

const origin = () => screen.findByRole('combobox', { name: 'Origem' })
const destination = () => screen.findByRole('combobox', { name: 'Destino' })
const optionsOf = (select: HTMLElement) =>
  within(select)
    .getAllByRole('option')
    .map((option) => option.textContent)
const seat = () => screen.findByRole('radio', { name: 'Assento 7, livre' })

describe('TripPage: trocar o trecho', () => {
  it('sem trecho na URL, mostra a viagem inteira, com os horários de cada parada', async () => {
    stubApi()
    renderAt('/viagens/7')

    expect(await origin()).toHaveValue('1')
    expect(await destination()).toHaveValue('4')
    expect(optionsOf(await origin())).toEqual([
      'São Paulo (SP), 08:00',
      'Campinas (SP), 09:30',
      'Ribeirão Preto (SP), 12:30',
    ])
  })

  it('o destino só oferece paradas depois da origem', async () => {
    stubApi()
    renderAt('/viagens/7?de=2&ate=3')

    expect(await origin()).toHaveValue('2')
    expect(await destination()).toHaveValue('3')
    expect(optionsOf(await destination())).toEqual([
      'Ribeirão Preto (SP), 12:30',
      'Uberaba (MG), 14:30',
    ])
  })

  it('mostra o preço do trecho escolhido, somando as pernas', async () => {
    stubApi()
    renderAt('/viagens/7?de=2&ate=4')

    expect(await screen.findByText(/Preço deste trecho/)).toHaveTextContent(/R\$\s115,00/)
  })

  it('trocar o destino muda a URL sem criar histórico, e pede o mapa do novo trecho', async () => {
    const { seatUrls } = stubApi()
    const user = userEvent.setup()
    const { router } = renderAt('/viagens/7?de=2&ate=3')

    await user.selectOptions(await destination(), '4')

    expect(router.state.location.search).toBe('?de=2&ate=4')
    expect(router.state.historyAction).toBe('REPLACE')
    await seat()
    expect(seatUrls.at(-1)).toBe('/api/trips/7/seats?origin_position=2&destination_position=4')
    expect(screen.getByText(/Preço deste trecho/)).toHaveTextContent(/R\$\s115,00/)
  })

  it('origem depois do destino leva o destino para a última parada', async () => {
    stubApi()
    const user = userEvent.setup()
    const { router } = renderAt('/viagens/7?de=1&ate=2')

    await user.selectOptions(await origin(), '3')

    expect(router.state.location.search).toBe('?de=3&ate=4')
  })

  it('trocar o trecho zera o assento e mantém o foco no seletor', async () => {
    stubApi()
    const user = userEvent.setup()
    renderAt('/viagens/7?de=2&ate=3')

    await user.click(await seat())
    await user.selectOptions(await destination(), '4')
    await seat()

    expect(screen.getByText('Nenhum assento selecionado.')).toBeInTheDocument()
    expect(await destination()).toHaveFocus()
  })

  it('depois de reservar, os seletores continuam e o painel acompanha o trecho', async () => {
    stubApi()
    const user = userEvent.setup()
    renderAt('/viagens/7?de=2&ate=3')

    await user.click(await seat())
    await user.click(screen.getByRole('button', { name: 'Reservar assento 7' }))
    expect(await screen.findByText('Assento 7 reservado para você.')).toBeInTheDocument()

    await user.selectOptions(await destination(), '4')
    expect(await seat()).toBeInTheDocument()
    expect(screen.queryByRole('timer')).toBeNull()

    // De volta ao trecho da reserva: o tempo vem do servidor (08:00), não dos 10:00 iniciais.
    await user.selectOptions(await destination(), '3')
    expect(await screen.findByRole('timer')).toHaveTextContent('08:00')
  })

  it('com uma reserva retomada, os seletores aparecem junto do painel', async () => {
    stubApi(undefined, [{ ...HOLD, expires_in_seconds: 480, payment_status: null }])
    renderAt('/viagens/7?de=2&ate=3')

    expect(await screen.findByRole('timer')).toHaveTextContent('08:00')
    expect(await origin()).toHaveValue('2')
  })

  it('se as paradas não carregam, o mapa continua, sem os seletores', async () => {
    stubApi(() => jsonResponse({ code: 'boom', message: 'Falhou.' }, 500))
    renderAt('/viagens/7?de=2&ate=3')

    await seat()

    expect(screen.queryByRole('combobox')).toBeNull()
  })
})
