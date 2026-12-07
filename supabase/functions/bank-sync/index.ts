// bank-sync: owner-only, read-only bank import (Enable Banking / PSD2 AIS).
// Actions (POST { action }):
//   status     -> connection state + number of pending purchases
//   start      -> returns the bank authorisation URL
//   complete   -> exchanges the authorisation code for a session
//   sync       -> fetches recent transactions and stores supermarket purchases as pending
//   disconnect -> revokes the session and removes the connection
import { createClient, type SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2'
import {
  createSession,
  deleteSession,
  EnableBankingError,
  listTransactions,
  startAuthorization,
} from './enablebanking.ts'
import { matchExistingTransactions, toSupermarketPurchase, type SupermarketPurchase } from './filter.ts'

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
}

const ASPSP_NAME = 'bunq'
const ALLOWED_COUNTRIES = new Set(['DE', 'NL'])
const CONSENT_DAYS = 89
const RESYNC_OVERLAP_DAYS = 5

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  })
}

function isoDate(date: Date): string {
  return date.toISOString().slice(0, 10)
}

function daysAgo(days: number, from = new Date()): Date {
  return new Date(from.getTime() - days * 86_400_000)
}

async function getVerifiedUser(req: Request) {
  const authHeader = req.headers.get('Authorization')
  if (!authHeader?.startsWith('Bearer ')) return null
  const authClient = createClient(Deno.env.get('SUPABASE_URL') ?? '', Deno.env.get('SUPABASE_ANON_KEY') ?? '', {
    global: { headers: { Authorization: authHeader } },
  })
  const { data, error } = await authClient.auth.getUser()
  if (error || !data.user) return null
  return data.user
}

async function isAdmin(admin: SupabaseClient, userId: string): Promise<boolean> {
  const { data, error } = await admin.from('admin_users').select('user_id').eq('user_id', userId).maybeSingle()
  if (error) throw error
  return Boolean(data)
}

async function getConnection(admin: SupabaseClient, userId: string) {
  const { data, error } = await admin.from('bank_connections').select('*').eq('user_id', userId).maybeSingle()
  if (error) throw error
  return data
}

async function pendingCount(admin: SupabaseClient, userId: string): Promise<number> {
  const { count, error } = await admin
    .from('bank_pending_transactions')
    .select('id', { count: 'exact', head: true })
    .eq('user_id', userId)
    .eq('status', 'pending')
  if (error) throw error
  return count ?? 0
}

function redirectUrl(): string {
  const url = Deno.env.get('EB_REDIRECT_URL')
  if (!url) throw new Error('EB_REDIRECT_URL is not configured')
  return url
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders })
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405)

  try {
    const user = await getVerifiedUser(req)
    if (!user) return json({ error: 'Invalid session' }, 401)

    const admin = createClient(Deno.env.get('SUPABASE_URL') ?? '', Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '')

    // Owner-only feature: the Enable Banking app runs in restricted mode (own accounts only).
    if (!(await isAdmin(admin, user.id))) return json({ available: false }, 403)

    const body = await req.json().catch(() => ({}))
    const action = typeof body.action === 'string' ? body.action : 'status'
    const connection = await getConnection(admin, user.id)

    if (action === 'status') {
      const connected = Boolean(connection?.session_id)
      const expired = connected && connection.valid_until && new Date(connection.valid_until) < new Date()
      return json({
        available: true,
        connected: connected && !expired,
        expired: Boolean(expired),
        bank: connection?.aspsp_name ?? null,
        valid_until: connection?.valid_until ?? null,
        last_synced_at: connection?.last_synced_at ?? null,
        pending: await pendingCount(admin, user.id),
      })
    }

    if (action === 'start') {
      const country = ALLOWED_COUNTRIES.has(body.country) ? body.country : 'DE'
      const state = crypto.randomUUID()
      const validUntil = new Date(Date.now() + CONSENT_DAYS * 86_400_000).toISOString()
      const auth = await startAuthorization({
        aspspName: ASPSP_NAME,
        aspspCountry: country,
        redirectUrl: redirectUrl(),
        state,
        validUntil,
      })
      const { error } = await admin.from('bank_connections').upsert({
        user_id: user.id,
        aspsp_name: ASPSP_NAME,
        aspsp_country: country,
        auth_state: state,
        updated_at: new Date().toISOString(),
        // Keep an existing session until the new one replaces it.
        session_id: connection?.session_id ?? null,
      })
      if (error) throw error
      return json({ url: auth.url })
    }

    if (action === 'complete') {
      const code = typeof body.code === 'string' ? body.code : ''
      const state = typeof body.state === 'string' ? body.state : ''
      if (!code || !state || !connection?.auth_state || connection.auth_state !== state) {
        return json({ error: 'Authorisation expired. Start the connection again.' }, 400)
      }
      const session = await createSession(code)
      if (!session.accounts?.length) {
        return json({ error: 'The bank returned no accounts for this app.' }, 422)
      }
      if (connection.session_id && connection.session_id !== session.session_id) {
        await deleteSession(connection.session_id).catch(() => undefined)
      }
      const { error } = await admin
        .from('bank_connections')
        .update({
          session_id: session.session_id,
          account_uids: session.accounts.map((a) => a.uid),
          own_ibans: session.accounts.map((a) => a.account_id?.iban).filter(Boolean),
          valid_until: session.access?.valid_until ?? null,
          // Import only purchases from the first connection onwards; a reconnect keeps the original start.
          import_from: connection.import_from ?? isoDate(new Date()),
          auth_state: null,
          updated_at: new Date().toISOString(),
        })
        .eq('user_id', user.id)
      if (error) throw error
      return json({ connected: true, accounts: session.accounts.length })
    }

    if (action === 'sync') {
      if (!connection?.session_id) return json({ connected: false, imported: 0, pending: 0 })
      if (connection.valid_until && new Date(connection.valid_until) < new Date()) {
        return json({ connected: false, expired: true, imported: 0, pending: await pendingCount(admin, user.id) })
      }

      const importFrom: string = connection.import_from ?? isoDate(new Date())
      const overlapFrom = connection.last_synced_at
        ? isoDate(daysAgo(RESYNC_OVERLAP_DAYS, new Date(connection.last_synced_at)))
        : importFrom
      const dateFrom = overlapFrom > importFrom ? overlapFrom : importFrom

      const purchases: SupermarketPurchase[] = []
      for (const accountUid of connection.account_uids ?? []) {
        const transactions = await listTransactions(accountUid, dateFrom)
        for (const tx of transactions) {
          const purchase = toSupermarketPurchase(tx, connection.own_ibans ?? [])
          if (purchase && purchase.booking_date >= importFrom) purchases.push(purchase)
        }
      }

      // Skip purchases Julius already knows about.
      const { data: known, error: knownError } = await admin
        .from('bank_pending_transactions')
        .select('external_id')
        .eq('user_id', user.id)
        .in('external_id', purchases.length ? purchases.map((p) => p.external_id) : [''])
      if (knownError) throw knownError
      const knownIds = new Set((known ?? []).map((row) => row.external_id))
      const fresh = purchases.filter((p) => !knownIds.has(p.external_id))

      // Purchases the user already logged by hand are stored as resolved, never offered.
      let alreadyLogged = new Map<string, string>()
      if (fresh.length > 0) {
        const dates = fresh.map((p) => p.booking_date).sort()
        const { data: linked, error: linkedError } = await admin
          .from('bank_pending_transactions')
          .select('transaction_id')
          .eq('user_id', user.id)
          .not('transaction_id', 'is', null)
        if (linkedError) throw linkedError
        const linkedIds = new Set((linked ?? []).map((row) => row.transaction_id))
        const { data: existing, error: existingError } = await admin
          .from('transacoes')
          .select('id, valor, dia')
          .eq('user_id', user.id)
          .gte('dia', isoDate(daysAgo(1, new Date(`${dates[0]}T00:00:00Z`))))
          .lte('dia', isoDate(daysAgo(-1, new Date(`${dates[dates.length - 1]}T00:00:00Z`))))
        if (existingError) throw existingError
        alreadyLogged = matchExistingTransactions(fresh, (existing ?? []).filter((tx) => !linkedIds.has(tx.id)))
      }

      const now = new Date().toISOString()
      const rows = fresh.map((purchase) => {
        const transactionId = alreadyLogged.get(purchase.external_id)
        // Uniform keys: PostgREST bulk inserts need the same columns on every row.
        return {
          user_id: user.id,
          ...purchase,
          status: transactionId ? 'confirmed' : 'pending',
          transaction_id: transactionId ?? null,
          resolved_at: transactionId ? now : null,
        }
      })

      let imported = 0
      if (rows.length > 0) {
        // ignoreDuplicates: confirmed/dismissed purchases are never re-imported.
        const { data, error } = await admin
          .from('bank_pending_transactions')
          .upsert(rows, { onConflict: 'user_id,external_id', ignoreDuplicates: true })
          .select('id, status')
        if (error) throw error
        imported = (data ?? []).filter((row) => row.status === 'pending').length
      }

      const { error } = await admin
        .from('bank_connections')
        .update({ last_synced_at: new Date().toISOString(), updated_at: new Date().toISOString() })
        .eq('user_id', user.id)
      if (error) throw error

      // No leftovers: once a confirmed or dismissed purchase is older than the next sync
      // window it can never be fetched again, so its record is deleted.
      const { error: pruneError } = await admin
        .from('bank_pending_transactions')
        .delete()
        .eq('user_id', user.id)
        .neq('status', 'pending')
        .lt('booking_date', isoDate(daysAgo(RESYNC_OVERLAP_DAYS + 1)))
      if (pruneError) throw pruneError

      return json({ connected: true, imported, pending: await pendingCount(admin, user.id) })
    }

    if (action === 'disconnect') {
      if (connection?.session_id) await deleteSession(connection.session_id).catch(() => undefined)
      const { error: pendingError } = await admin.from('bank_pending_transactions').delete().eq('user_id', user.id)
      if (pendingError) throw pendingError
      const { error } = await admin.from('bank_connections').delete().eq('user_id', user.id)
      if (error) throw error
      return json({ connected: false })
    }

    return json({ error: 'Unknown action' }, 400)
  } catch (err) {
    if (err instanceof EnableBankingError) {
      console.error('bank-sync provider error:', err.status, err.detail)
      const expired = err.status === 401 || err.status === 403 || err.status === 422
      return json({ error: expired ? 'Bank access expired. Reconnect bunq.' : 'Bank is not responding. Try later.', expired }, 502)
    }
    console.error('bank-sync error:', err)
    return json({ error: 'Internal error' }, 500)
  }
})
