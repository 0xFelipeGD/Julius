// Decides which bank transactions become pending Julius items.
// Deliberately narrow: ONLY outgoing, booked supermarket purchases.
// Incoming money, transfers (to own or other accounts) and every other purchase are ignored.

export interface BankTransactionLike {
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
  merchant_category_code?: string | null
  remittance_information?: string[] | null
}

export interface SupermarketPurchase {
  external_id: string
  booking_date: string
  amount: number
  merchant: string
}

// Grocery chains in Germany (and neighbours). Drugstores (dm, Rossmann) are NOT supermarkets here.
const SUPERMARKETS: Array<{ label: string; pattern: RegExp }> = [
  { label: 'REWE', pattern: /\brewe\b/i },
  { label: 'Lidl', pattern: /\blidl\b/i },
  { label: 'Aldi', pattern: /\baldi\b/i },
  { label: 'Edeka', pattern: /\bedeka\b|\be[\s-]?center\b|\bmarktkauf\b/i },
  { label: 'Netto', pattern: /\bnetto\b/i },
  { label: 'Penny', pattern: /\bpenny\b/i },
  { label: 'Kaufland', pattern: /\bkaufland\b/i },
  { label: 'Norma', pattern: /\bnorma\b/i },
  { label: 'Globus', pattern: /\bglobus\b/i },
  { label: 'Tegut', pattern: /\btegut\b/i },
  { label: 'Nahkauf', pattern: /\bnahkauf\b/i },
  { label: 'Alnatura', pattern: /\balnatura\b/i },
  { label: "Denn's", pattern: /\bdenn'?s\b/i },
  { label: 'Bio Company', pattern: /\bbio company\b/i },
  { label: 'Hit', pattern: /\bhit (markt|ullrich)\b/i },
  { label: 'Famila', pattern: /\bfamila\b/i },
  { label: 'Combi', pattern: /\bcombi markt\b/i },
  { label: 'Real', pattern: /\breal,?-? ?(markt|gmbh)\b/i },
  { label: 'Albert Heijn', pattern: /\balbert heijn\b/i },
  { label: 'Jumbo', pattern: /\bjumbo supermarkt/i },
  { label: 'Carrefour', pattern: /\bcarrefour\b/i },
  { label: 'Spar', pattern: /\bspar\b/i },
  { label: 'Billa', pattern: /\bbilla\b/i },
  { label: 'Hofer', pattern: /\bhofer\b/i },
  { label: 'Pingo Doce', pattern: /\bpingo doce\b/i },
  { label: 'Continente', pattern: /\bcontinente\b/i },
]

const GROCERY_MCC = '5411'

function normalizeIban(iban?: string | null): string {
  return (iban ?? '').replace(/\s+/g, '').toUpperCase()
}

export function merchantText(tx: BankTransactionLike): string {
  return [tx.creditor?.name, ...(tx.remittance_information ?? [])]
    .filter((part): part is string => typeof part === 'string' && part.trim().length > 0)
    .join(' ')
}

export function supermarketLabel(text: string): string | null {
  for (const { label, pattern } of SUPERMARKETS) {
    if (pattern.test(text)) return label
  }
  return null
}

function simpleHash(value: string): string {
  let h = 5381
  for (let i = 0; i < value.length; i++) h = ((h << 5) + h + value.charCodeAt(i)) >>> 0
  return h.toString(36)
}

export function toSupermarketPurchase(
  tx: BankTransactionLike,
  ownIbans: string[],
): SupermarketPurchase | null {
  // Only money leaving the account.
  if (tx.credit_debit_indicator !== 'DBIT') return null
  // Only settled entries: pending authorisations can change or disappear.
  if (tx.status && tx.status !== 'BOOK') return null
  if (tx.transaction_amount?.currency && tx.transaction_amount.currency !== 'EUR') return null

  const amount = Math.abs(Number.parseFloat(tx.transaction_amount?.amount ?? ''))
  if (!Number.isFinite(amount) || amount <= 0) return null

  // Never a transfer between the user's own accounts.
  const own = new Set(ownIbans.map(normalizeIban).filter(Boolean))
  const creditorIban = normalizeIban(tx.creditor_account?.iban)
  if (creditorIban && own.has(creditorIban)) return null

  const text = merchantText(tx)
  const label = supermarketLabel(text) ?? (tx.merchant_category_code === GROCERY_MCC ? (tx.creditor?.name?.trim() || null) : null)
  if (!label) return null

  const date = tx.transaction_date || tx.booking_date || tx.value_date
  if (!date) return null

  const external_id =
    tx.entry_reference || tx.transaction_id || `h_${simpleHash(`${date}|${amount.toFixed(2)}|${text}`)}`

  return {
    external_id,
    booking_date: date.slice(0, 10),
    amount: Math.round(amount * 100) / 100,
    merchant: label,
  }
}

export interface ExistingTransactionLike {
  id: string
  valor: number | string
  dia: string
}

const MATCH_WINDOW_DAYS = 1

function dayDistance(a: string, b: string): number {
  return Math.abs(Date.parse(`${a}T00:00:00Z`) - Date.parse(`${b}T00:00:00Z`)) / 86_400_000
}

/**
 * Pairs bank purchases with transactions the user already logged by hand
 * (same amount, at most one day apart). Each manual transaction is used once.
 * Returns external_id -> matching transaction id.
 */
export function matchExistingTransactions(
  purchases: SupermarketPurchase[],
  existing: ExistingTransactionLike[],
): Map<string, string> {
  const used = new Set<string>()
  const matches = new Map<string, string>()
  for (const purchase of purchases) {
    let best: ExistingTransactionLike | null = null
    for (const tx of existing) {
      if (used.has(tx.id)) continue
      if (Math.abs(Number(tx.valor) - purchase.amount) >= 0.005) continue
      const distance = dayDistance(tx.dia, purchase.booking_date)
      if (distance > MATCH_WINDOW_DAYS) continue
      if (!best || distance < dayDistance(best.dia, purchase.booking_date)) best = tx
    }
    if (best) {
      used.add(best.id)
      matches.set(purchase.external_id, best.id)
    }
  }
  return matches
}
