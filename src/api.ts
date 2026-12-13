export type Product = { id: string; name: string; category: string; image: string; kind: 'bakery' | 'drink' | 'hamper'; price: number | null; active: boolean }
export type Order = { id: string; name: string; phone: string; customerId?: string; items: { id: string; name: string; price: number | null; quantity: number }[]; subtotal: number; total: number | null; status: string; created: string; paidAt: string | null }
export type Settings = { whatsapp: string; event: string; hamperTicker: string; whatsappOpening: string; whatsappClosing: string }
export class ApiError extends Error {
  status: number
  constructor(message: string, status: number) { super(message); this.status = status }
}
export async function api<T>(url: string, data?: unknown): Promise<T> {
  const response = await fetch(url, { credentials: 'same-origin', ...(data === undefined ? {} : { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) }) })
  const raw = await response.text()
  let result
  try {
    result = JSON.parse(raw)
  } catch {
    throw new ApiError('Server API tidak tersedia. Pastikan npm run server sedang berjalan, lalu coba lagi.', response.status || 503)
  }
  if (!response.ok) throw new ApiError(result.error || 'Permintaan gagal', response.status)
  return result
}
