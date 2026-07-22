import { describe, expect, it } from 'vitest'
import { buildPrompt } from '@/supabase/functions/julius-chat/prompts'

describe('buildPrompt', () => {
  it('teaches Julius to understand shorthand and spelling mistakes', () => {
    const prompt = buildPrompt([])

    expect(prompt).toContain('A purchase verb is not required')
    expect(prompt).toContain('supermarket 20')
    expect(prompt).toContain('supermaket20')
    expect(prompt).toContain('Tolerate reasonable spelling mistakes')
  })

  it('teaches Julius to calculate expense amounts automatically', () => {
    const prompt = buildPrompt([])

    expect(prompt).toContain('Automatically calculate arithmetic used as the amount')
    expect(prompt).toContain('standard operator precedence')
    expect(prompt).toContain('supermarket 20+5')
    expect(prompt).toContain('Never treat a calendar date as arithmetic')
  })

  it('treats the authenticated category list as the only source of truth', () => {
    const prompt = buildPrompt([
      { id: 'food-id', name: 'Comida', legacy_tag: 'Alimentacao' },
      { id: 'coffee-id', name: 'Cafés', is_fallback: false },
      { id: 'other-id', name: 'Outros', is_fallback: true },
    ])

    expect(prompt).toContain('Exact name: "Comida"; id: "food-id"')
    expect(prompt).toContain('familiar Portuguese label: Alimentacao')
    expect(prompt).toContain('compare the expense meaning against every Available category')
    expect(prompt).toContain('Prefer the most specific category')
    expect(prompt).toContain('fallback category')
    expect(prompt).not.toContain('supermarket, grocery, market, cafe')
  })
})
