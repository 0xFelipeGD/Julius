'use client'

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { createClient } from '@/lib/supabase/client'
import type { BankPendingTransaction, BankSyncStatus } from '@/lib/types'

export const bankStatusQueryKey = ['bank-sync', 'status']
export const bankPendingQueryKey = ['bank-sync', 'pending']

const SYNC_THROTTLE_MS = 5 * 60 * 1000
let lastSyncAt = 0

export class BankSyncError extends Error {
  constructor(message: string, public expired = false) {
    super(message)
  }
}

export async function callBankSync<T = Record<string, unknown>>(body: Record<string, unknown>): Promise<T | null> {
  const supabase = createClient()
  const {
    data: { session },
  } = await supabase.auth.getSession()
  if (!session) return null

  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL!
  const res = await fetch(`${supabaseUrl}/functions/v1/bank-sync`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${session.access_token}`,
      apikey: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(body),
  })

  // 403: not the owner account, 404: function not deployed. The feature stays hidden.
  if (res.status === 403 || res.status === 404) return null
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new BankSyncError(data.error ?? `Bank sync failed (${res.status})`, Boolean(data.expired))
  return data as T
}

export function useBankStatus() {
  return useQuery<BankSyncStatus>({
    queryKey: bankStatusQueryKey,
    queryFn: async () => (await callBankSync<BankSyncStatus>({ action: 'status' })) ?? { available: false },
    staleTime: 60_000,
    retry: false,
  })
}

export function useBankPending(enabled: boolean) {
  const supabase = createClient()
  return useQuery<BankPendingTransaction[]>({
    queryKey: bankPendingQueryKey,
    enabled,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('bank_pending_transactions')
        .select('*')
        .eq('status', 'pending')
        .order('booking_date', { ascending: false })
      if (error) throw error
      return (data ?? []).map((row: BankPendingTransaction) => ({ ...row, amount: Number(row.amount) })) as BankPendingTransaction[]
    },
  })
}

/** Pull new supermarket purchases. Runs when the app opens or returns to the foreground (throttled). */
export function useBankAutoSync() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async ({ force = false }: { force?: boolean } = {}) => {
      if (!force && Date.now() - lastSyncAt < SYNC_THROTTLE_MS) return null
      lastSyncAt = Date.now()
      return callBankSync<{ connected: boolean; imported: number; pending: number; expired?: boolean }>({ action: 'sync' })
    },
    onSettled: () => {
      queryClient.invalidateQueries({ queryKey: bankStatusQueryKey })
      queryClient.invalidateQueries({ queryKey: bankPendingQueryKey })
    },
  })
}

export function useResolveBankPending() {
  const supabase = createClient()
  const queryClient = useQueryClient()

  const invalidate = () => {
    queryClient.invalidateQueries({ queryKey: bankPendingQueryKey })
    queryClient.invalidateQueries({ queryKey: bankStatusQueryKey })
    queryClient.invalidateQueries({ queryKey: ['transactions'] })
    queryClient.invalidateQueries({ queryKey: ['stats'] })
  }

  const confirm = useMutation({
    mutationFn: async (input: { id: string; categoryId: string; amount: number; description: string }) => {
      const { error } = await supabase.rpc('confirm_bank_pending_transaction', {
        pending_id: input.id,
        target_category_id: input.categoryId,
        final_amount: input.amount,
        final_description: input.description,
      })
      if (error) throw error
    },
    onSettled: invalidate,
  })

  const dismiss = useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase.rpc('dismiss_bank_pending_transaction', { pending_id: id })
      if (error) throw error
    },
    onSettled: invalidate,
  })

  return { confirm, dismiss }
}
