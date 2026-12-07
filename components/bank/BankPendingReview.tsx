'use client'

import { Check, ChevronDown, ChevronUp, Landmark, X } from 'lucide-react'
import { useMemo, useState } from 'react'
import { useBankPending, useBankStatus, useResolveBankPending } from '@/hooks/useBankSync'
import { useCategories } from '@/hooks/useCategories'
import { formatCurrency } from '@/lib/utils/currency'
import type { BankPendingTransaction, Category } from '@/lib/types'

function defaultGroceryCategory(categories: Category[]): Category | undefined {
  return (
    categories.find((c) => c.legacy_tag === 'Alimentacao') ??
    categories.find((c) => c.name.toLowerCase() === 'food') ??
    categories.find((c) => c.is_fallback) ??
    categories[0]
  )
}

function formatDay(date: string): string {
  return new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short' }).format(new Date(`${date}T12:00:00`))
}

function PendingRow({
  item,
  categories,
  fallbackCategoryId,
}: {
  item: BankPendingTransaction
  categories: Category[]
  fallbackCategoryId: string
}) {
  const { confirm, dismiss } = useResolveBankPending()
  const [categoryId, setCategoryId] = useState(fallbackCategoryId)
  const [error, setError] = useState('')
  const busy = confirm.isPending || dismiss.isPending

  async function handleConfirm() {
    setError('')
    try {
      await confirm.mutateAsync({ id: item.id, categoryId, amount: item.amount, description: item.merchant })
    } catch {
      setError('Could not save. Try again.')
    }
  }

  async function handleDismiss() {
    setError('')
    try {
      await dismiss.mutateAsync(item.id)
    } catch {
      setError('Could not dismiss. Try again.')
    }
  }

  return (
    <li className="rounded-2xl bg-julius-raised px-3 py-2.5">
      <div className="flex items-center gap-3">
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-semibold text-julius-text">{item.merchant}</p>
          <p className="text-[11px] text-julius-muted">{formatDay(item.booking_date)}</p>
        </div>
        <p className="shrink-0 text-sm font-semibold tabular-nums text-julius-text">{formatCurrency(item.amount)}</p>
      </div>
      <div className="mt-2 flex items-center gap-2">
        <label className="sr-only" htmlFor={`bank-category-${item.id}`}>Category</label>
        <select
          id={`bank-category-${item.id}`}
          value={categoryId}
          onChange={(event) => setCategoryId(event.target.value)}
          disabled={busy}
          className="min-h-11 min-w-0 flex-1 rounded-xl border border-julius-border bg-julius-card px-3 text-sm text-julius-text"
        >
          {categories.map((category) => (
            <option key={category.id} value={category.id}>{category.name}</option>
          ))}
        </select>
        <button
          type="button"
          onClick={handleDismiss}
          disabled={busy}
          aria-label={`Ignore ${item.merchant} ${formatCurrency(item.amount)}`}
          className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-julius-border bg-julius-card text-julius-muted transition active:scale-[0.98] disabled:opacity-45"
        >
          <X className="h-4 w-4" />
        </button>
        <button
          type="button"
          onClick={handleConfirm}
          disabled={busy || !categoryId}
          aria-label={`Save ${item.merchant} ${formatCurrency(item.amount)}`}
          className="flex h-11 shrink-0 items-center gap-1.5 rounded-xl bg-julius-accent px-3 text-sm font-semibold text-julius-on-accent transition active:scale-[0.98] disabled:opacity-45"
        >
          <Check className="h-4 w-4" />
          Save
        </button>
      </div>
      {error && <p className="mt-1 text-[11px] text-julius-danger" role="alert">{error}</p>}
    </li>
  )
}

/** Supermarket purchases imported from the bank, waiting for the user's confirmation. */
export function BankPendingReview() {
  const status = useBankStatus()
  const available = Boolean(status.data?.available)
  const pending = useBankPending(available)
  const { categories } = useCategories()
  const [open, setOpen] = useState(true)
  const fallback = useMemo(() => defaultGroceryCategory(categories ?? []), [categories])

  const items = pending.data ?? []
  if (!available || items.length === 0 || !fallback) return null

  const total = items.reduce((sum, item) => sum + item.amount, 0)

  return (
    <section className="relative z-10 border-b border-julius-border bg-julius-card px-4 py-3" aria-label="Purchases from bunq">
      <button
        type="button"
        onClick={() => setOpen((value) => !value)}
        aria-expanded={open}
        className="flex w-full items-center gap-3 text-left"
      >
        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-julius-accent-soft text-julius-accent">
          <Landmark className="h-5 w-5" strokeWidth={1.9} />
        </div>
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold text-julius-text">
            {items.length} supermarket {items.length === 1 ? 'purchase' : 'purchases'} from bunq
          </p>
          <p className="text-[11px] text-julius-muted">{formatCurrency(total)} · confirm to save</p>
        </div>
        {open ? <ChevronUp className="h-4 w-4 text-julius-muted" /> : <ChevronDown className="h-4 w-4 text-julius-muted" />}
      </button>
      {open && (
        <ul className="mt-3 max-h-[45vh] space-y-2 overflow-y-auto no-scrollbar">
          {items.map((item) => (
            <PendingRow key={item.id} item={item} categories={categories ?? []} fallbackCategoryId={fallback.id} />
          ))}
        </ul>
      )}
    </section>
  )
}
