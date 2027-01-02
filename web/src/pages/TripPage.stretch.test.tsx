import { act, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { describe, expect, it, vi } from 'vitest'
import type { Hold, Seat, SeatMap, User } from '../api/types'
import type { AuthContextValue } from '../auth/authContext'
import { routes } from '../router'
import { authWrapper, fakeAuth } from '../test/auth'
import { jsonResponse } from '../test/http'

const ME: User = { id: 1, email: 'ana@exemplo.com', name: 'Ana' }
const LOGGED_IN = fakeAuth({ status: 'authenticated', user: ME })

function mapResponse(): Response {
  const seats: Seat[] = Array.from({ length: 40 }, (_, index) => ({
    seat_number: index + 1,
    status: 'free',
  }))
  const body: SeatMap = { trip_id: 7, capacity: 40, seats }
  return jsonResponse(body)
}

function holdResponse(): Response {
  const body: Hold = {
    id: 31,
    trip_id: 7,
    seat_number: 7,
    origin_position: 2,
    destination_position: 3,
    status: 'held',
    price_cents: 3000,
    expires_at: '2026-11-20T12:10:00Z',
    expires_in_seconds: 600,
  }
  return jsonResponse(body, 201)
}

/** Anota os pedidos de mapa e de reserva da viagem 7, com o que veio na URL. */
function stubApi(hold: () => Response = holdResponse) {
  const seatUrls: string[] = []
  const holdBodies: unknown[] = []
  vi.stubGlobal(
    'fetch',
    vi.fn<typeof fetch>((input, init) => {
      const url = String(input)
      if (url.startsWith('/api/trips/7/seats')) {
        seatUrls.push(url)
        return Promise.resolve(mapResponse())
      }
      if (url === '/api/trips/7/holds') {
        holdBodies.push(JSON.parse(String(init?.body)))
        return Promise.resolve(hold())
      }
      return Promise.resolve(jsonResponse([]))
    }),
  )
  return { seatUrls, holdBodies }
}

function renderAt(path: string, auth: AuthContextValue = LOGGED_IN) {
  const router = createMemoryRouter(routes, { initialEntries: [path] })
  render(<RouterProvider router={router} />, { wrapper: authWrapper(auth) })
  return { router }
}

const radio = (name: string) => screen.findByRole('radio', { name })

describe('TripPage: trecho da viagem', () => {
  it('pede o mapa só do trecho que está na URL', async () => {
    const { seatUrls } = stubApi()
    renderAt('/viagens/7?de=2&ate=3')

    await radio('Assento 7, livre')

    expect(seatUrls).toEqual(['/api/trips/7/seats?origin_position=2&destination_position=3'])
  })

  it('reserva o assento só no trecho que está na URL', async () => {
    const { holdBodies } = stubApi()
    const user = userEvent.setup()
    renderAt('/viagens/7?de=2&ate=3')

    await user.click(await radio('Assento 7, livre'))
    await user.click(screen.getByRole('button', { name: 'Reservar assento 7' }))

    expect(holdBodies).toEqual([{ seat_number: 7, origin_position: 2, destination_position: 3 }])
  })

  it('assento tomado (409): avisa e recarrega o mapa do mesmo trecho', async () => {
    const { seatUrls } = stubApi(() =>
      jsonResponse({ code: 'seat_unavailable', message: 'Assento indisponível.' }, 409),
    )
    const user = userEvent.setup()
    renderAt('/viagens/7?de=2&ate=3')

    await user.click(await radio('Assento 7, livre'))
    await user.click(screen.getByRole('button', { name: 'Reservar assento 7' }))

    expect(await screen.findByRole('alert')).toHaveTextContent('Esse assento acabou de ser')
    await radio('Assento 7, livre')
    const url = '/api/trips/7/seats?origin_position=2&destination_position=3'
    expect(seatUrls).toEqual([url, url])
  })

  it('sem login, o Entrar guarda o caminho com o trecho', async () => {
    stubApi()
    const user = userEvent.setup()
    const { router } = renderAt('/viagens/7?de=2&ate=3', fakeAuth())

    await user.click(await radio('Assento 7, livre'))
    await user.click(screen.getByRole('button', { name: 'Entrar para reservar o assento 7' }))

    expect(router.state.location.pathname).toBe('/entrar')
    expect(router.state.location.state).toEqual({ from: '/viagens/7?de=2&ate=3' })
  })

  it.each(['?de=2', '?ate=3', '?de=3&ate=2', '?de=2&ate=2', '?de=0&ate=3', '?de=a&ate=3'])(
    'com o trecho inválido "%s", vale a viagem inteira',
    async (query) => {
      const { seatUrls } = stubApi()
      renderAt(`/viagens/7${query}`)

      await radio('Assento 7, livre')

      expect(seatUrls).toEqual(['/api/trips/7/seats'])
    },
  )

  it('trocar de trecho na mesma viagem pede outro mapa e zera o assento escolhido', async () => {
    const { seatUrls } = stubApi()
    const user = userEvent.setup()
    const { router } = renderAt('/viagens/7?de=1&ate=2')

    await user.click(await radio('Assento 7, livre'))
    await act(() => router.navigate('/viagens/7?de=2&ate=3'))

    expect(await screen.findByText('Nenhum assento selecionado.')).toBeInTheDocument()
    expect(seatUrls.at(-1)).toBe('/api/trips/7/seats?origin_position=2&destination_position=3')
  })
})
