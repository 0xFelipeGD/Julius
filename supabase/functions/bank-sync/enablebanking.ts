// Minimal Enable Banking client (AIS only: read-only account information).
// Auth: RS256 JWT signed with the application's private key (secret EB_PRIVATE_KEY).

import { isAllowedEndpoint } from './endpoints.ts'

const API = 'https://api.enablebanking.com'

function base64url(bytes: Uint8Array | string): string {
  const data = typeof bytes === 'string' ? new TextEncoder().encode(bytes) : bytes
  let binary = ''
  for (const b of data) binary += String.fromCharCode(b)
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

function pemToDer(pem: string): Uint8Array<ArrayBuffer> {
  const body = pem
    .replace(/\\n/g, '\n')
    .replace(/-----BEGIN [^-]+-----/, '')
    .replace(/-----END [^-]+-----/, '')
    .replace(/\s+/g, '')
  const binary = atob(body)
  const out = new Uint8Array(new ArrayBuffer(binary.length))
  for (let i = 0; i < binary.length; i++) out[i] = binary.charCodeAt(i)
  return out
}

let cachedKey: CryptoKey | null = null

async function signingKey(): Promise<CryptoKey> {
  if (cachedKey) return cachedKey
  const pem = Deno.env.get('EB_PRIVATE_KEY')
  if (!pem) throw new Error('EB_PRIVATE_KEY is not configured')
  cachedKey = await crypto.subtle.importKey(
    'pkcs8',
    pemToDer(pem),
    { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
    false,
    ['sign'],
  )
  return cachedKey
}

async function jwt(): Promise<string> {
  const appId = Deno.env.get('EB_APP_ID')
  if (!appId) throw new Error('EB_APP_ID is not configured')
  const iat = Math.floor(Date.now() / 1000)
  const header = base64url(JSON.stringify({ typ: 'JWT', alg: 'RS256', kid: appId }))
  const body = base64url(JSON.stringify({ iss: 'enablebanking.com', aud: 'api.enablebanking.com', iat, exp: iat + 3600 }))
  const signature = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', await signingKey(), new TextEncoder().encode(`${header}.${body}`))
  return `${header}.${body}.${base64url(new Uint8Array(signature))}`
}

export class EnableBankingError extends Error {
  constructor(public status: number, public detail: string) {
    super(`Enable Banking ${status}: ${detail}`)
  }
}

async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
  if (!isAllowedEndpoint(method, path)) throw new Error(`Blocked non read-only call: ${method} ${path.split('?')[0]}`)
  const res = await fetch(`${API}${path}`, {
    method,
    headers: { Authorization: `Bearer ${await jwt()}`, 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  const text = await res.text()
  if (!res.ok) throw new EnableBankingError(res.status, text.slice(0, 300))
  return (text ? JSON.parse(text) : {}) as T
}

export interface EbAccount {
  uid: string
  account_id?: { iban?: string | null } | null
  currency?: string
}

export interface EbSession {
  session_id: string
  accounts: EbAccount[]
  access: { valid_until: string }
}

export interface EbTransaction {
  entry_reference?: string | null
  transaction_id?: string | null
  transaction_amount: { amount: string; currency: string }
  credit_debit_indicator: 'CRDT' | 'DBIT'
  status?: string
  booking_date?: string | null
  value_date?: string | null
  transaction_date?: string | null
  creditor?: { name?: string | null } | null
  creditor_account?: { iban?: string | null } | null
  debtor_account?: { iban?: string | null } | null
  bank_transaction_code?: { description?: string | null; code?: string | null; sub_code?: string | null } | null
  merchant_category_code?: string | null
  remittance_information?: string[] | null
  note?: string | null
}

export function startAuthorization(params: {
  aspspName: string
  aspspCountry: string
  redirectUrl: string
  state: string
  validUntil: string
}) {
  return request<{ url: string; authorization_id: string }>('POST', '/auth', {
    access: { valid_until: params.validUntil },
    aspsp: { name: params.aspspName, country: params.aspspCountry },
    state: params.state,
    redirect_url: params.redirectUrl,
    psu_type: 'personal',
  })
}

export function createSession(code: string) {
  return request<EbSession>('POST', '/sessions', { code })
}

export function deleteSession(sessionId: string) {
  return request<unknown>('DELETE', `/sessions/${sessionId}`)
}

export async function listTransactions(accountUid: string, dateFrom: string): Promise<EbTransaction[]> {
  const all: EbTransaction[] = []
  let continuationKey: string | undefined
  for (let page = 0; page < 20; page++) {
    const qs = new URLSearchParams({ date_from: dateFrom })
    if (continuationKey) qs.set('continuation_key', continuationKey)
    const res = await request<{ transactions: EbTransaction[]; continuation_key?: string | null }>(
      'GET',
      `/accounts/${accountUid}/transactions?${qs}`,
    )
    all.push(...(res.transactions ?? []))
    if (!res.continuation_key) break
    continuationKey = res.continuation_key
  }
  return all
}
