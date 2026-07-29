import type { RecurringExpenseType } from '@/lib/types'

export type RecurringExpenseScope = RecurringExpenseType | 'all'

const recurringExpenseTypes: RecurringExpenseType[] = ['subscription', 'fixed_cost']

export function getRecurringExpenseTypes(scope: RecurringExpenseScope): RecurringExpenseType[] {
  return scope === 'all' ? [...recurringExpenseTypes] : [scope]
}

export function getDefaultRecurringExpenseType(scope: RecurringExpenseScope): RecurringExpenseType {
  return scope === 'all' ? 'subscription' : scope
}
