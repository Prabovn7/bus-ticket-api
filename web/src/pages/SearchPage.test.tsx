import { act, fireEvent, screen, waitFor, within } from '@testing-library/react'
import userEvent, { type UserEvent } from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import type { City, TripResult } from '../api/types'
import { todayInSaoPaulo } from '../lib/formatting'
import { jsonResponse } from '../test/http'
import { render } from '../test/render'
import SearchPage from './SearchPage'

// Na mesma ordem em que a API devolve (alfabética).
const cities: City[] = [
  { id: 2, name: 'Campinas', uf: 'SP' },
  { id: 3, name: 'Ribeirão Preto', uf: 'SP' },
  { id: 1, name: 'São Paulo', uf: 'SP' },
  { id: 4, name: 'Uberaba', uf: 'MG' },
]

// 08:00 e 14:30 em São Paulo.
const morningTrip: TripResult = {
  trip_id: 1,
  departure_at: '2026-10-20T11:00:00Z',
  arrival_at: '2026-10-20T17:30:00Z',
  origin_position: 1,
  destination_position: 4,
  price_cents: 14500,
  capacity: 40,
}

// 23:00 de um dia e 05:30 do dia seguinte em São Paulo.
const nightTrip: TripResult = {
  trip_id: 2,
  departure_at: '2026-10-21T02:00:00Z',
  arrival_at: '2026-10-21T08:30:00Z',
  origin_position: 1,
  destination_position: 4,
  price_cents: 14500,
  capacity: 40,
}

/** Consulta de assentos livres: todas as viagens pedidas, com todos os lugares livres. */
function allFree(ids: number[]) {
  return Promise.resolve(jsonResponse(ids.map((id) => ({ trip_id: id, capacity: 40, free: 40 }))))
}

function stubApi(
  tripsResponse: () => Promise<Response>,
  availabilityResponse: (ids: number[]) => Promise<Response> = allFree,
) {
  const fetchMock = vi.fn((input: RequestInfo | URL) => {
    const url = String(input)
    if (url === '/api/cities') return Promise.resolve(jsonResponse(cities))
    if (url.startsWith('/api/trips/availability')) {
      const ids = new URL(url, 'http://localhost').searchParams
        .getAll('stretch')
        .map((value) => Number(value.split(':')[0]))
      return availabilityResponse(ids)
    }
    if (url.startsWith('/api/trips')) return tripsResponse()
    return Promise.reject(new Error(`URL inesperada: ${url}`))
  })
  vi.stubGlobal('fetch', fetchMock)
  return fetchMock
}

function tripCalls(fetchMock: ReturnType<typeof stubApi>) {
  return fetchMock.mock.calls
    .map(([input]) => String(input))
    .filter((url) => url.startsWith('/api/trips?'))
}

function availabilityCalls(fetchMock: ReturnType<typeof stubApi>) {
  return fetchMock.mock.calls
    .map(([input]) => String(input))
    .filter((url) => url.startsWith('/api/trips/availability'))
}

async function waitForCities() {
  await screen.findAllByRole('option', { name: 'Uberaba (MG)' })
}

async function search(
  user: UserEvent,
  { origin, destination, date }: { origin: string; destination: string; date: string },
) {
  await waitForCities()
  await user.selectOptions(screen.getByLabelText('Origem'), origin)
  await user.selectOptions(screen.getByLabelText('Destino'), destination)
  fireEvent.change(screen.getByLabelText('Data'), { target: { value: date } })
  await user.click(screen.getByRole('button', { name: 'Buscar viagens' }))
}

const saoPauloToUberaba = {
  origin: 'São Paulo (SP)',
  destination: 'Uberaba (MG)',
  date: '2026-10-20',
}

describe('SearchPage', () => {
  it('carrega as cidades nos selects e começa a data em hoje, em São Paulo', async () => {
    stubApi(() => Promise.resolve(jsonResponse([])))
    render(<SearchPage />)
    await waitForCities()
    expect(within(screen.getByLabelText('Origem')).getAllByRole('option')).toHaveLength(4)
    expect(within(screen.getByLabelText('Destino')).getAllByRole('option')).toHaveLength(4)
    expect(screen.getByLabelText('Data')).toHaveValue(todayInSaoPaulo())
  })

  it('mostra as viagens no quadro, com horário, duração, lugares e preço', async () => {
    const fetchMock = stubApi(() => Promise.resolve(jsonResponse([morningTrip, nightTrip])))
    const user = userEvent.setup()
    render(<SearchPage />)
    await search(user, saoPauloToUberaba)

    const table = await screen.findByRole('table')
    expect(table).toHaveAccessibleName(/São Paulo para Uberaba/)
    const board = within(table)
    expect(board.getByText('08:00')).toBeInTheDocument()
    expect(board.getByText('14:30')).toBeInTheDocument()
    expect(board.getAllByText('6h30')).toHaveLength(2)
    expect(board.getAllByText('R$ 145,00')).toHaveLength(2)
    expect(await board.findAllByText('40 livres')).toHaveLength(2)

    const list = screen.getByRole('list', { name: 'Viagens disponíveis' })
    expect(within(list).getAllByRole('listitem')).toHaveLength(2)

    expect(tripCalls(fetchMock)).toEqual(['/api/trips?origin=1&destination=4&date=2026-10-20'])
  })

  it('avisa "no dia seguinte" só na viagem que chega depois da meia-noite', async () => {
    stubApi(() => Promise.resolve(jsonResponse([morningTrip, nightTrip])))
    const user = userEvent.setup()
    render(<SearchPage />)
    await search(user, saoPauloToUberaba)

    const board = within(await screen.findByRole('table'))
    expect(board.getByText('05:30')).toBeInTheDocument()
    expect(board.getAllByText('no dia seguinte')).toHaveLength(1)
  })

  it('sem viagens no dia, mostra atalhos para os dois dias seguintes', async () => {
    const fetchMock = stubApi(() => Promise.resolve(jsonResponse([])))
    const user = userEvent.setup()
    render(<SearchPage />)
    await search(user, saoPauloToUberaba)

    expect(await screen.findByText(/Nenhuma viagem em/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /22 de outubro/ })).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: /21 de outubro/ }))

    expect(tripCalls(fetchMock).at(-1)).toBe('/api/trips?origin=1&destination=4&date=2026-10-21')
    expect(screen.getByLabelText('Data')).toHaveValue('2026-10-21')
  })

  it('com cidades iguais, mostra o erro e não chama a API', async () => {
    const fetchMock = stubApi(() => Promise.resolve(jsonResponse([])))
    const user = userEvent.setup()
    render(<SearchPage />)
    await search(user, { ...saoPauloToUberaba, destination: 'São Paulo (SP)' })

    expect(await screen.findByRole('alert')).toHaveTextContent('Escolha cidades diferentes')
    expect(tripCalls(fetchMock)).toHaveLength(0)
  })

  it('mostra a mensagem da API quando a cidade não existe', async () => {
    stubApi(() =>
      Promise.resolve(
        jsonResponse({ code: 'city_not_found', message: 'Cidade não encontrada.' }, 404),
      ),
    )
    const user = userEvent.setup()
    render(<SearchPage />)
    await search(user, saoPauloToUberaba)

    expect(await screen.findByRole('alert')).toHaveTextContent('Cidade não encontrada.')
  })

  it('com falha de rede, oferece "Tentar de novo" e busca outra vez', async () => {
    let attempts = 0
    const fetchMock = stubApi(() => {
      attempts += 1
      return attempts === 1
        ? Promise.reject(new TypeError('Failed to fetch'))
        : Promise.resolve(jsonResponse([morningTrip]))
    })
    const user = userEvent.setup()
    render(<SearchPage />)
    await search(user, saoPauloToUberaba)

    await user.click(await screen.findByRole('button', { name: 'Tentar de novo' }))

    expect(await screen.findByRole('table')).toBeInTheDocument()
    expect(tripCalls(fetchMock)).toHaveLength(2)
  })

  it('mostra "Buscando viagens" enquanto espera a resposta', async () => {
    stubApi(() => new Promise<Response>(() => {}))
    const user = userEvent.setup()
    render(<SearchPage />)
    await search(user, saoPauloToUberaba)

    expect(await screen.findByText('Buscando viagens')).toBeInTheDocument()
  })

  it('o botão de inverter troca origem e destino', async () => {
    stubApi(() => Promise.resolve(jsonResponse([])))
    const user = userEvent.setup()
    render(<SearchPage />)
    await waitForCities()
    await user.selectOptions(screen.getByLabelText('Origem'), 'São Paulo (SP)')
    await user.selectOptions(screen.getByLabelText('Destino'), 'Uberaba (MG)')

    await user.click(screen.getByRole('button', { name: 'Inverter origem e destino' }))

    expect(screen.getByLabelText('Origem')).toHaveValue('4')
    expect(screen.getByLabelText('Destino')).toHaveValue('1')
  })

  it('se as cidades não carregam, mostra o erro com "Tentar de novo"', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(() => Promise.reject(new TypeError('Failed to fetch'))),
    )
    render(<SearchPage />)

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Não foi possível falar com o servidor',
    )
    expect(screen.getByRole('button', { name: 'Tentar de novo' })).toBeInTheDocument()
  })
})

// O HoloCard só pode ficar em área de leitura: nunca dentro de controles, dos resultados ou de avisos de erro.
const FORBIDDEN_AROUND_NOTICE =
  'form, table, ul, ol, [role="alert"], [role="status"], .quadro, .resultado'

function expectOneSafeNotice(container: HTMLElement) {
  const cards = container.querySelectorAll('[data-holo]')
  expect(cards).toHaveLength(1)
  expect(cards[0].closest(FORBIDDEN_AROUND_NOTICE)).toBeNull()
}

describe('SearchPage: aviso de pagamentos simulados', () => {
  it('diz que os pagamentos são simulados e que nada é cobrado', async () => {
    stubApi(() => Promise.resolve(jsonResponse([])))
    render(<SearchPage />)
    await waitForCities()

    expect(screen.getByText(/pagamentos simulados/i)).toBeInTheDocument()
    expect(screen.getByText(/nada é cobrado/i)).toBeInTheDocument()
  })

  it('aparece antes de as cidades carregarem, em área segura', () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(() => new Promise<Response>(() => {})),
    )
    const { container } = render(<SearchPage />)

    expectOneSafeNotice(container)
  })

  it('continua aparecendo, em área segura, se as cidades não carregam', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(() => Promise.reject(new TypeError('Failed to fetch'))),
    )
    const { container } = render(<SearchPage />)
    await screen.findByRole('alert')

    expectOneSafeNotice(container)
  })

  it('continua aparecendo, em área segura, com os resultados no quadro', async () => {
    stubApi(() => Promise.resolve(jsonResponse([morningTrip, nightTrip])))
    const user = userEvent.setup()
    const { container } = render(<SearchPage />)
    await search(user, saoPauloToUberaba)
    await screen.findByRole('table')

    expectOneSafeNotice(container)
  })

  it('continua aparecendo, em área segura, quando a busca dá erro', async () => {
    stubApi(() => Promise.resolve(jsonResponse([])))
    const user = userEvent.setup()
    const { container } = render(<SearchPage />)
    await search(user, { ...saoPauloToUberaba, destination: 'São Paulo (SP)' })
    await screen.findByRole('alert')

    expectOneSafeNotice(container)
  })

  it('uma nova busca não remonta o aviso', async () => {
    stubApi(() => Promise.resolve(jsonResponse([morningTrip])))
    const user = userEvent.setup()
    const { container } = render(<SearchPage />)
    await waitForCities()
    const before = container.querySelector('[data-holo]')

    await search(user, saoPauloToUberaba)
    await screen.findByRole('table')

    expect(before).not.toBeNull()
    expect(container.querySelector('[data-holo]')).toBe(before)
  })
})

describe('SearchPage: assentos livres', () => {
  it('mostra quantos assentos livres há em cada viagem, e não a capacidade', async () => {
    const fetchMock = stubApi(
      () => Promise.resolve(jsonResponse([morningTrip, nightTrip])),
      () =>
        Promise.resolve(
          jsonResponse([
            { trip_id: 1, capacity: 40, free: 37 },
            { trip_id: 2, capacity: 40, free: 1 },
          ]),
        ),
    )
    const user = userEvent.setup()
    render(<SearchPage />)
    await search(user, saoPauloToUberaba)

    const board = within(await screen.findByRole('table'))

    expect(await board.findByText('37 livres')).toBeInTheDocument()
    expect(board.getByText('1 livre')).toBeInTheDocument()
    expect(availabilityCalls(fetchMock)).toEqual([
      '/api/trips/availability?stretch=1%3A1%3A4&stretch=2%3A1%3A4',
    ])
  })

  it('enquanto os livres não chegam, mostra os lugares totais sem dizer "livres"', async () => {
    stubApi(
      () => Promise.resolve(jsonResponse([morningTrip])),
      () => new Promise<Response>(() => {}),
    )
    const user = userEvent.setup()
    render(<SearchPage />)
    await search(user, saoPauloToUberaba)

    const board = within(await screen.findByRole('table'))

    expect(board.getByText('40 lugares')).toBeInTheDocument()
    expect(board.queryByText(/livre/)).toBeNull()
  })

  it('se a consulta de livres falha, o quadro continua, com os lugares totais', async () => {
    const fetchMock = stubApi(
      () => Promise.resolve(jsonResponse([morningTrip])),
      () => Promise.resolve(jsonResponse({ code: 'unknown', message: 'Falha.' }, 500)),
    )
    const user = userEvent.setup()
    render(<SearchPage />)
    await search(user, saoPauloToUberaba)
    await screen.findByRole('table')
    await waitFor(() => expect(availabilityCalls(fetchMock)).toHaveLength(1))
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 20))
    })

    expect(screen.queryByRole('alert')).toBeNull()
    expect(within(screen.getByRole('table')).getByText('40 lugares')).toBeInTheDocument()
  })

  it('buscar de novo as mesmas viagens consulta os livres de novo', async () => {
    let calls = 0
    const fetchMock = stubApi(
      () => Promise.resolve(jsonResponse([morningTrip])),
      () => {
        calls += 1
        return Promise.resolve(
          jsonResponse([{ trip_id: 1, capacity: 40, free: calls === 1 ? 37 : 30 }]),
        )
      },
    )
    const user = userEvent.setup()
    render(<SearchPage />)
    await search(user, saoPauloToUberaba)
    expect(await screen.findAllByText('37 livres')).toHaveLength(2)

    await user.click(screen.getByRole('button', { name: 'Buscar viagens' }))

    expect(await screen.findAllByText('30 livres')).toHaveLength(2)
    expect(availabilityCalls(fetchMock)).toHaveLength(2)
  })
})
