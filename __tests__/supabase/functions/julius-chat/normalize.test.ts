import { describe, expect, it } from 'vitest'
import { normalizeExpenseAmountText } from '@/supabase/functions/julius-chat/normalize'

describe('normalizeExpenseAmountText', () => {
  it('normalizes leading decimal amounts without converting whole euro amounts', () => {
    expect(normalizeExpenseAmountText('.89 coffee')).toBe('0.89 coffee')
    expect(normalizeExpenseAmountText('paid ,75 no cafe')).toBe('paid 0.75 no cafe')
    expect(normalizeExpenseAmountText('paid 3.89 coffee')).toBe('paid 3.89 coffee')
    expect(normalizeExpenseAmountText('paguei 2,50 no cafe')).toBe('paguei 2.50 no cafe')
  })

  it('normalizes cent amount words in English and Portuguese', () => {
    expect(normalizeExpenseAmountText('89 centimos cafe')).toBe('0.89 EUR cafe')
    expect(normalizeExpenseAmountText('89 cêntimos cafe')).toBe('0.89 EUR cafe')
    expect(normalizeExpenseAmountText('5 cents gum')).toBe('0.05 EUR gum')
  })

  it('calculates arithmetic amounts using operator precedence', () => {
    expect(normalizeExpenseAmountText('supermarket 20+5')).toBe('supermarket 25.00 EUR')
    expect(normalizeExpenseAmountText('dinner €18 / 2')).toBe('dinner 9.00 EUR')
    expect(normalizeExpenseAmountText('fuel 10+2*3')).toBe('fuel 16.00 EUR')
    expect(normalizeExpenseAmountText('paguei 2,50+0,50')).toBe('paguei 3.00 EUR')
    expect(normalizeExpenseAmountText('89 cêntimos + 11 centimos')).toBe('1.00 EUR')
  })

  it('adds spacing around calculated amounts in compressed messages', () => {
    expect(normalizeExpenseAmountText('supermarket20+3')).toBe('supermarket 23.00 EUR')
    expect(normalizeExpenseAmountText('20+3supermarket')).toBe('23.00 EUR supermarket')
  })

  it('does not calculate dates or unsafe arithmetic', () => {
    expect(normalizeExpenseAmountText('10/07 supermarket 20')).toBe('10/07 supermarket 20')
    expect(normalizeExpenseAmountText('2026-07-10 supermarket 20')).toBe('2026-07-10 supermarket 20')
    expect(normalizeExpenseAmountText('coffee 20 / 0')).toBe('coffee 20 / 0')
    expect(normalizeExpenseAmountText('refund 20-25')).toBe('refund 20-25')
  })
})
