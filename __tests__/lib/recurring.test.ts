import { describe, expect, it } from 'vitest'
import {
  getDefaultRecurringExpenseType,
  getRecurringExpenseTypes,
} from '@/lib/recurring'

describe('recurring expense scopes', () => {
  it('includes subscriptions and fixed costs in the unified scope', () => {
    expect(getRecurringExpenseTypes('all')).toEqual(['subscription', 'fixed_cost'])
  })

  it('keeps filtered scopes available for existing consumers', () => {
    expect(getRecurringExpenseTypes('subscription')).toEqual(['subscription'])
    expect(getRecurringExpenseTypes('fixed_cost')).toEqual(['fixed_cost'])
  })

  it('creates unified recurring payments as subscriptions', () => {
    expect(getDefaultRecurringExpenseType('all')).toBe('subscription')
  })
})
