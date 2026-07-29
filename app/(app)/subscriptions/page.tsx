'use client'

import { RecurringExpensesPage } from '@/components/recurring/RecurringExpensesPage'

export default function SubscriptionsPage() {
  return (
    <RecurringExpensesPage
      expenseScope="all"
      copy={{
        addButton: 'Add recurring payment',
        createTitle: 'New recurring payment',
        editTitle: 'Edit recurring payment',
        createButton: 'Create recurring payment',
        listTitle: 'Subscriptions',
        listSubtitle: 'Services, rent, utilities, memberships, and other recurring payments.',
        emptyTitle: 'No recurring payments yet.',
        emptyDescription: 'Add subscriptions, rent, utilities, insurance, and other recurring payments.',
        forecastEmpty: 'Add a recurring payment to build the month forecast.',
        namePlaceholder: 'Netflix, rent, insurance',
        projectionAriaLabel: 'Projected recurring spend by category',
      }}
    />
  )
}
