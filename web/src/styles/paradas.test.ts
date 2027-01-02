import { describe, expect, it } from 'vitest'
import { ruleBody } from '../test/css'
import assentos from './assentos.css?raw'

describe('CSS da linha de paradas', () => {
  it('fica escondida no celular', () => {
    expect(ruleBody(assentos, '.linha-paradas')).toMatch(/display:\s*none/)
  })

  it('aparece a partir de 48rem', () => {
    const wide = assentos.slice(assentos.indexOf('@media (min-width: 48rem)'))

    expect(wide).toMatch(/\.linha-paradas\s*{\s*display:\s*flex/)
  })

  it('o trecho se distingue pela forma, não só pela cor', () => {
    expect(ruleBody(assentos, '.linha-paradas li::before')).toMatch(/background:\s*var\(--papel\)/)
    expect(ruleBody(assentos, '.linha-paradas li.no-trecho::before')).toMatch(
      /background:\s*var\(--tinta\)/,
    )
    expect(ruleBody(assentos, '.linha-paradas li::after')).toMatch(/height:\s*1px/)
    expect(ruleBody(assentos, '.linha-paradas li.segue::after')).toMatch(/height:\s*4px/)
  })
})
