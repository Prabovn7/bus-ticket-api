import { describe, expect, it, vi } from 'vitest'
import { jsonResponse } from '../test/http'
import { getTrip, listCities, searchTrips } from './catalog'

describe('catalog', () => {
  it('listCities chama /api/cities', async () => {
    const fetchMock = vi.fn(() => Promise.resolve(jsonResponse([])))
    vi.stubGlobal('fetch', fetchMock)
    await listCities()
    expect(fetchMock).toHaveBeenCalledWith('/api/cities', undefined)
  })

  it('searchTrips monta a URL com origem, destino e data e repassa o sinal', async () => {
    const fetchMock = vi.fn(() => Promise.resolve(jsonResponse([])))
    vi.stubGlobal('fetch', fetchMock)
    const controller = new AbortController()
    await searchTrips(1, 4, '2026-10-19', controller.signal)
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/trips?origin=1&destination=4&date=2026-10-19',
      expect.objectContaining({ signal: controller.signal }),
    )
  })

  it('getTrip chama /api/trips/{id}, repassa o sinal e devolve as paradas', async () => {
    const trip = { trip_id: 7, departure_at: '2027-01-01T11:00:00Z', capacity: 40, stops: [] }
    const fetchMock = vi.fn(() => Promise.resolve(jsonResponse(trip)))
    vi.stubGlobal('fetch', fetchMock)
    const controller = new AbortController()

    await expect(getTrip(7, controller.signal)).resolves.toEqual(trip)

    expect(fetchMock).toHaveBeenCalledWith('/api/trips/7', { signal: controller.signal })
  })
})
