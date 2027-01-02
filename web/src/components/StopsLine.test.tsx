import { render } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import type { Stop } from '../api/types'
import StopsLine from './StopsLine'

const STOPS: Stop[] = ['São Paulo', 'Campinas', 'Ribeirão Preto', 'Uberaba'].map(
  (city_name, index) => ({
    position: index + 1,
    city_id: index + 1,
    city_name,
    uf: 'SP',
    departure_at: `2026-10-20T1${index + 1}:00:00Z`,
    price_to_next_cents: 1000,
  }),
)

function renderLine(origin: number, destination: number) {
  const { container } = render(<StopsLine stops={STOPS} stretch={{ origin, destination }} />)
  return {
    line: container.querySelector('ol')!,
    items: Array.from(container.querySelectorAll('li')),
  }
}

describe('StopsLine', () => {
  it('lista todas as paradas, em ordem, com o horário de cada uma', () => {
    const { items } = renderLine(1, 4)

    expect(items.map((item) => item.textContent)).toEqual([
      'São Paulo08:00',
      'Campinas09:00',
      'Ribeirão Preto10:00',
      'Uberaba11:00',
    ])
  })

  it('marca as paradas do trecho, da origem ao destino', () => {
    const { items } = renderLine(2, 3)

    expect(items.map((item) => item.classList.contains('no-trecho'))).toEqual([
      false,
      true,
      true,
      false,
    ])
  })

  it('marca as ligações do trecho, sem a que sai do destino', () => {
    const { items } = renderLine(2, 4)

    expect(items.map((item) => item.classList.contains('segue'))).toEqual([
      false,
      true,
      true,
      false,
    ])
  })

  it('fica fora da árvore de acessibilidade: os seletores já dizem o trecho', () => {
    const { line } = renderLine(1, 4)

    expect(line).toHaveAttribute('aria-hidden', 'true')
  })
})
