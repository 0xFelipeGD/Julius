import { describe, expect, it } from 'vitest'
import { matchExistingTransactions, toSupermarketPurchase, type BankTransactionLike } from '@/supabase/functions/bank-sync/filter'

function tx(overrides: Partial<BankTransactionLike>): BankTransactionLike {
  return {
    entry_reference: 'ref-1',
    transaction_amount: { amount: '23.40', currency: 'EUR' },
    credit_debit_indicator: 'DBIT',
    status: 'BOOK',
    booking_date: '2026-12-05',
    creditor: { name: 'REWE Markt GmbH' },
    ...overrides,
  }
}

const OWN = ['DE89 3704 0044 0532 0130 00', 'NL91ABNA0417164300']

describe('toSupermarketPurchase', () => {
  it('imports an outgoing supermarket card purchase', () => {
    expect(toSupermarketPurchase(tx({}), OWN)).toEqual({
      external_id: 'ref-1',
      booking_date: '2026-12-05',
      amount: 23.4,
      merchant: 'REWE',
    })
  })

  it('recognises chains from remittance text and grocery MCC', () => {
    expect(toSupermarketPurchase(tx({ creditor: null, remittance_information: ['LIDL DIENSTL. 1234 BERLIN'] }), OWN)?.merchant).toBe('Lidl')
    expect(toSupermarketPurchase(tx({ creditor: { name: 'Mini Markt Kreuzberg' }, merchant_category_code: '5411' }), OWN)?.merchant).toBe('Mini Markt Kreuzberg')
  })

  it('ignores incoming money', () => {
    expect(toSupermarketPurchase(tx({ credit_debit_indicator: 'CRDT' }), OWN)).toBeNull()
  })

  it('ignores transfers to own accounts even if the text looks like a supermarket', () => {
    expect(toSupermarketPurchase(tx({ creditor_account: { iban: 'NL91 ABNA 0417 1643 00' } }), OWN)).toBeNull()
  })

  it('ignores transfers to other people and non-supermarket purchases', () => {
    expect(toSupermarketPurchase(tx({ creditor: { name: 'Maria Schmidt' }, remittance_information: ['Miete Dezember'] }), OWN)).toBeNull()
    expect(toSupermarketPurchase(tx({ creditor: { name: 'dm-drogerie markt' } }), OWN)).toBeNull()
    expect(toSupermarketPurchase(tx({ creditor: { name: 'Burger King' }, merchant_category_code: '5814' }), OWN)).toBeNull()
  })

  it('ignores pending, foreign-currency and zero entries', () => {
    expect(toSupermarketPurchase(tx({ status: 'PDNG' }), OWN)).toBeNull()
    expect(toSupermarketPurchase(tx({ transaction_amount: { amount: '10', currency: 'USD' } }), OWN)).toBeNull()
    expect(toSupermarketPurchase(tx({ transaction_amount: { amount: '0', currency: 'EUR' } }), OWN)).toBeNull()
  })

  it('builds a stable id when the bank gives none', () => {
    const a = toSupermarketPurchase(tx({ entry_reference: null, transaction_id: null }), OWN)
    const b = toSupermarketPurchase(tx({ entry_reference: null, transaction_id: null }), OWN)
    expect(a?.external_id).toMatch(/^h_/)
    expect(a?.external_id).toBe(b?.external_id)
  })
})

describe('matchExistingTransactions', () => {
  const purchase = (id: string, date: string, amount: number) => ({ external_id: id, booking_date: date, amount, merchant: 'Lidl' })

  it('matches purchases already logged by hand (same amount, within a day)', () => {
    const matches = matchExistingTransactions(
      [purchase('a', '2026-11-30', 12.27), purchase('b', '2026-12-05', 2.58)],
      [
        { id: 't1', valor: '12.27', dia: '2026-11-30' },
        { id: 't2', valor: 2.58, dia: '2026-12-06' },
      ],
    )
    expect(Object.fromEntries(matches)).toEqual({ a: 't1', b: 't2' })
  })

  it('leaves new purchases unmatched', () => {
    const matches = matchExistingTransactions(
      [purchase('a', '2026-11-23', 30.96)],
      [
        { id: 't1', valor: 30.95, dia: '2026-11-23' },
        { id: 't2', valor: 30.96, dia: '2026-11-26' },
      ],
    )
    expect(matches.size).toBe(0)
  })

  it('uses each manual transaction only once', () => {
    const matches = matchExistingTransactions(
      [purchase('a', '2026-11-23', 3.98), purchase('b', '2026-11-23', 3.98)],
      [{ id: 't1', valor: 3.98, dia: '2026-11-23' }],
    )
    expect(matches.size).toBe(1)
  })
})
