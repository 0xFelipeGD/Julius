'use client'

import Link from 'next/link'
import { useRouter, useSearchParams } from 'next/navigation'
import { Suspense, useEffect, useRef, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { bankPendingQueryKey, bankStatusQueryKey, callBankSync } from '@/hooks/useBankSync'

const BANK_ERRORS: Record<string, string> = {
  access_denied: 'You cancelled the authorisation in bunq.',
  server_error: 'bunq could not finish the authorisation. Try again in a moment.',
  invalid_request: 'bunq rejected the request. If your account has a Dutch IBAN, use “Connect via Netherlands”.',
}

function BankCallback() {
  const params = useSearchParams()
  const router = useRouter()
  const queryClient = useQueryClient()
  const started = useRef(false)
  const [message, setMessage] = useState('Finishing bunq connection…')
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    if (started.current) return
    started.current = true

    const code = params.get('code')
    const state = params.get('state')
    const bankError = params.get('error')

    async function finish() {
      if (bankError || !code || !state) {
        setFailed(true)
        setMessage(BANK_ERRORS[bankError ?? ''] ?? 'The bank did not return an authorisation. Try again.')
        return
      }
      try {
        await callBankSync({ action: 'complete', code, state })
        await callBankSync({ action: 'sync' })
        await queryClient.invalidateQueries({ queryKey: bankStatusQueryKey })
        await queryClient.invalidateQueries({ queryKey: bankPendingQueryKey })
        setMessage('bunq connected. Checking your supermarket purchases…')
        router.replace('/chat')
      } catch (err) {
        setFailed(true)
        setMessage(err instanceof Error ? err.message : 'Could not finish the connection.')
      }
    }
    finish()
  }, [params, queryClient, router])

  return (
    <div className="px-4 py-6">
      <div className="rounded-[24px] bg-julius-card p-5 shadow-[0_18px_42px_rgba(56,42,77,0.10)]">
        <p className={`text-sm font-medium ${failed ? 'text-julius-danger' : 'text-julius-text'}`} role={failed ? 'alert' : 'status'}>
          {message}
        </p>
        {failed && (
          <Link href="/settings" className="mt-4 inline-flex min-h-11 items-center rounded-xl bg-julius-accent px-4 text-sm font-semibold text-julius-on-accent">
            Back to settings
          </Link>
        )}
      </div>
    </div>
  )
}

export default function BankCallbackPage() {
  return (
    <Suspense fallback={null}>
      <BankCallback />
    </Suspense>
  )
}
