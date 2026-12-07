'use client'

import { Landmark, RefreshCw, ShieldCheck, Unplug } from 'lucide-react'
import { useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { ConfirmDialog } from '@/components/ui/ConfirmDialog'
import { bankStatusQueryKey, callBankSync, useBankAutoSync, useBankStatus } from '@/hooks/useBankSync'

const COUNTRY_KEY = 'julius.bank.country'

function formatDate(value?: string | null): string {
  if (!value) return '—'
  return new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }).format(new Date(value))
}

function formatDateTime(value?: string | null): string {
  if (!value) return 'Never'
  return new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }).format(new Date(value))
}

/** Owner-only settings block. Renders nothing for every other account. */
export function BankConnectionSection() {
  const status = useBankStatus()
  const sync = useBankAutoSync()
  const queryClient = useQueryClient()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [confirmDisconnect, setConfirmDisconnect] = useState(false)

  const data = status.data
  if (!data?.available) return null

  async function connect(country: 'DE' | 'NL') {
    setBusy(true)
    setError('')
    try {
      window.localStorage.setItem(COUNTRY_KEY, country)
      const res = await callBankSync<{ url: string }>({ action: 'start', country })
      if (!res?.url) throw new Error('Could not start the connection.')
      window.location.assign(res.url)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not start the connection.')
      setBusy(false)
    }
  }

  async function disconnect() {
    setBusy(true)
    setError('')
    try {
      await callBankSync({ action: 'disconnect' })
      await queryClient.invalidateQueries({ queryKey: bankStatusQueryKey })
      setConfirmDisconnect(false)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not disconnect.')
    } finally {
      setBusy(false)
    }
  }

  async function syncNow() {
    setError('')
    try {
      const res = await sync.mutateAsync({ force: true })
      if (res?.expired) setError('Bank access expired. Reconnect bunq.')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Sync failed.')
    }
  }

  const connected = Boolean(data.connected)

  return (
    <section className="rounded-[24px] bg-julius-card p-4 shadow-[0_18px_42px_rgba(56,42,77,0.10)]">
      <div className="mb-3 flex items-center gap-3">
        <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-julius-accent-soft text-julius-accent">
          <Landmark className="h-5 w-5" strokeWidth={1.9} />
        </div>
        <div className="min-w-0">
          <h2 className="text-base font-semibold text-julius-text">Supermarket import</h2>
          <p className="text-[11px] text-julius-muted">bunq · only your account</p>
        </div>
      </div>

      <p className="flex items-start gap-2 rounded-xl bg-julius-raised px-3 py-2 text-[12px] text-julius-muted">
        <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-julius-success" />
        Read-only access. Julius can see transactions but can never pay or transfer. Only supermarket card purchases are
        offered, and nothing is saved until you confirm it. Transfers and incoming money are ignored.
      </p>

      {connected ? (
        <div className="mt-3 space-y-2 text-sm">
          <div className="flex justify-between"><span className="text-julius-muted">Status</span><span className="font-semibold text-julius-success">Connected</span></div>
          <div className="flex justify-between"><span className="text-julius-muted">Last check</span><span className="text-julius-text">{formatDateTime(data.last_synced_at)}</span></div>
          <div className="flex justify-between"><span className="text-julius-muted">Access until</span><span className="text-julius-text">{formatDate(data.valid_until)}</span></div>
          <div className="flex gap-2 pt-1">
            <button
              type="button"
              onClick={syncNow}
              disabled={busy || sync.isPending}
              className="flex min-h-11 flex-1 items-center justify-center gap-2 rounded-xl border border-julius-border bg-julius-raised text-sm font-semibold text-julius-text disabled:opacity-45"
            >
              <RefreshCw className={`h-4 w-4 ${sync.isPending ? 'animate-spin' : ''}`} />
              Check now
            </button>
            <button
              type="button"
              onClick={() => setConfirmDisconnect(true)}
              disabled={busy}
              className="flex min-h-11 items-center justify-center gap-2 rounded-xl border border-julius-danger/30 bg-julius-danger-soft px-3 text-sm font-semibold text-julius-danger disabled:opacity-45"
            >
              <Unplug className="h-4 w-4" />
              Disconnect
            </button>
          </div>
        </div>
      ) : (
        <div className="mt-3 space-y-2">
          {data.expired && <p className="text-[12px] font-medium text-julius-warning">Bank access expired. Connect again to keep importing.</p>}
          <button
            type="button"
            onClick={() => connect('DE')}
            disabled={busy}
            className="flex min-h-11 w-full items-center justify-center gap-2 rounded-xl bg-julius-accent text-sm font-semibold text-julius-on-accent disabled:opacity-45"
          >
            <Landmark className="h-4 w-4" />
            Connect bunq
          </button>
          <button
            type="button"
            onClick={() => connect('NL')}
            disabled={busy}
            className="w-full text-center text-[11px] font-medium text-julius-muted underline-offset-2 hover:underline disabled:opacity-45"
          >
            Dutch bunq account (NL IBAN)? Connect via Netherlands
          </button>
        </div>
      )}

      {error && <p className="mt-2 text-[12px] text-julius-danger" role="alert">{error}</p>}

      <ConfirmDialog
        open={confirmDisconnect}
        title="Disconnect bunq?"
        message="Julius stops importing supermarket purchases and the bank access is revoked. Saved expenses stay untouched."
        confirmLabel="Disconnect"
        destructive
        busy={busy}
        onClose={() => setConfirmDisconnect(false)}
        onConfirm={disconnect}
      />
    </section>
  )
}
