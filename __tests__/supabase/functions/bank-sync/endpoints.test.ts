import { describe, expect, it } from 'vitest'
import { isAllowedEndpoint } from '@/supabase/functions/bank-sync/endpoints'

describe('Enable Banking read-only guard', () => {
  it('allows only authorisation, session and transaction reads', () => {
    expect(isAllowedEndpoint('POST', '/auth')).toBe(true)
    expect(isAllowedEndpoint('POST', '/sessions')).toBe(true)
    expect(isAllowedEndpoint('DELETE', '/sessions/abc-123')).toBe(true)
    expect(isAllowedEndpoint('GET', '/accounts/abc-123/transactions?date_from=2026-12-01')).toBe(true)
  })

  it('blocks every payment endpoint', () => {
    expect(isAllowedEndpoint('POST', '/payments')).toBe(false)
    expect(isAllowedEndpoint('GET', '/payments/abc')).toBe(false)
    expect(isAllowedEndpoint('POST', '/payments/abc/transactions')).toBe(false)
    expect(isAllowedEndpoint('DELETE', '/payments/abc')).toBe(false)
    expect(isAllowedEndpoint('POST', '/accounts/abc/transactions')).toBe(false)
  })
})
