import { SECRET_NAMES } from '../../core/secrets'
import { isRecord, readNumber, readString } from '../../core/read'
import { platform } from '../../platform'
import type { SaleIn } from './orders'

const API = 'https://api.stripe.com/v1/checkout/sessions'
const ZERO_DECIMAL = new Set(['bif', 'clp', 'djf', 'gnf', 'jpy', 'kmf', 'krw', 'mga', 'pyg', 'rwf', 'ugx', 'vnd', 'vuv', 'xaf', 'xof', 'xpf'])
const MAX_PAGES = 20

export class StripeError extends Error {
  constructor(
    message: string,
    readonly keyRefused = false,
  ) {
    super(message)
  }
}

export function saleFromSession(session: unknown): SaleIn | null {
  if (!isRecord(session)) return null
  const id = readString(session.id)
  const cents = readNumber(session.amount_total)
  const created = readNumber(session.created)
  if (!id || cents === null || cents <= 0 || created === null) return null
  if (session.payment_status !== 'paid' && session.payment_status !== 'no_payment_required') return null
  const currency = (readString(session.currency) ?? 'usd').toLowerCase()
  const meta = isRecord(session.metadata) ? session.metadata : {}
  const details = isRecord(session.customer_details) ? session.customer_details : {}
  const reference = readString(session.client_reference_id)
  const tag = (key: string) => readString(meta[key])
  return {
    externalId: id,
    amount: ZERO_DECIMAL.has(currency) ? cents : Math.round(cents) / 100,
    currency,
    at: new Date(created * 1000).toISOString(),
    email: (readString(details.email) ?? readString(session.customer_email))?.toLowerCase() ?? null,
    utmSource: tag('utm_source'),
    utmMedium: tag('utm_medium'),
    utmCampaign: tag('utm_campaign'),
    utmContent: tag('utm_content') ?? reference,
    landing: tag('landing_page') ?? tag('landing'),
  }
}

export async function stripeKey(): Promise<string | null> {
  return platform().secrets.get(SECRET_NAMES.stripe)
}

export async function readStripeSales(key: string, since?: string): Promise<SaleIn[]> {
  const sales: SaleIn[] = []
  let after: string | null = null
  for (let page = 0; page < MAX_PAGES; page++) {
    const params = new URLSearchParams({ limit: '100', status: 'complete' })
    if (since) params.set('created[gte]', String(Math.floor(new Date(since).getTime() / 1000)))
    if (after) params.set('starting_after', after)
    const response = await platform().http({ url: `${API}?${params}`, headers: { Authorization: `Bearer ${key}` }, timeoutMs: 30_000 })
    let body: unknown = null
    try {
      body = JSON.parse(response.text)
    } catch {
      body = null
    }
    if (!response.ok || !isRecord(body)) {
      const message = isRecord(body) && isRecord(body.error) ? readString(body.error.message) : null
      if (response.status === 401) throw new StripeError('Stripe did not accept the key. Save a new one in Settings.', true)
      if (response.status === 403) throw new StripeError('The Stripe key cannot read checkouts. In Stripe, give the key read access to Checkout Sessions, then save it again.', true)
      throw new StripeError(message ?? `Stripe answered ${response.status}`)
    }
    const data = Array.isArray(body.data) ? body.data : []
    for (const session of data) {
      const sale = saleFromSession(session)
      if (sale) sales.push(sale)
    }
    const last = data.length ? readString(isRecord(data[data.length - 1]) ? (data[data.length - 1] as Record<string, unknown>).id : null) : null
    if (body.has_more !== true || !last) break
    after = last
  }
  return sales
}
