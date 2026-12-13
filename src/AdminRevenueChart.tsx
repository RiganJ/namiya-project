import { useState } from 'react'
import type { Order } from './api'

type Period = 'hari' | 'minggu' | 'bulan' | 'tahun'
const money = (value: number) => new Intl.NumberFormat('id-ID', { style: 'currency', currency: 'IDR', maximumFractionDigits: 0 }).format(value)
const jakartaDay = (date: Date) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jakarta', year: 'numeric', month: '2-digit', day: '2-digit' }).format(date)
const jakartaDate = (date: Date) => new Date(`${jakartaDay(date)}T00:00:00Z`)
const periodStart = (date: Date, period: Period) => {
  const start = jakartaDate(date)
  if (period === 'minggu') start.setUTCDate(start.getUTCDate() - (start.getUTCDay() + 6) % 7)
  if (period === 'bulan') start.setUTCDate(1)
  if (period === 'tahun') start.setUTCMonth(0, 1)
  return start
}
const advance = (date: Date, period: Period, count: number) => { const result = new Date(date); if (period === 'hari') result.setUTCDate(result.getUTCDate() + count); if (period === 'minggu') result.setUTCDate(result.getUTCDate() + count * 7); if (period === 'bulan') result.setUTCMonth(result.getUTCMonth() + count); if (period === 'tahun') result.setUTCFullYear(result.getUTCFullYear() + count); return result }
const label = (date: Date, period: Period) => period === 'hari' ? new Intl.DateTimeFormat('id-ID', { day: '2-digit', month: 'short', timeZone: 'UTC' }).format(date) : period === 'minggu' ? `${date.getUTCDate()} ${new Intl.DateTimeFormat('id-ID', { month: 'short', timeZone: 'UTC' }).format(date)}` : period === 'bulan' ? new Intl.DateTimeFormat('id-ID', { month: 'short', year: '2-digit', timeZone: 'UTC' }).format(date) : String(date.getUTCFullYear())

export default function AdminRevenueChart({ orders }: { orders: Order[] }) {
  const [period, setPeriod] = useState<Period>('hari')
  const [offset, setOffset] = useState(0)
  const count = period === 'hari' ? 14 : period === 'minggu' ? 12 : period === 'bulan' ? 12 : 6
  const end = advance(periodStart(new Date(), period), period, offset * count)
  const buckets = Array.from({ length: count }, (_, index) => {
    const start = advance(end, period, index - count + 1)
    const next = advance(start, period, 1)
    const payments = orders.filter(order => order.status === 'paid' && order.paidAt && jakartaDate(new Date(order.paidAt)) >= start && jakartaDate(new Date(order.paidAt)) < next && order.total !== null).map(order => order.total as number)
    let running = 0
    const snapshots = payments.map(value => { running += value; return running })
    return { date: start, open: 0, close: running, low: 0, high: Math.max(0, ...snapshots), count: payments.length }
  })
  const max = Math.max(1, ...buckets.map(bucket => bucket.high))
  const total = buckets.reduce((sum, bucket) => sum + bucket.close, 0)
  return <section className="admin-data-panel revenue-panel"><div className="admin-panel-heading"><div><h2>Grafik pendapatan</h2><p>Pembayaran lunas menurut tanggal konfirmasi admin. Batang bergaya candle menunjukkan akumulasi tiap periode.</p></div><div className="revenue-filter" aria-label="Filter periode grafik">{(['hari', 'minggu', 'bulan', 'tahun'] as Period[]).map(value => <button type="button" key={value} className={period === value ? 'active' : ''} onClick={() => { setPeriod(value); setOffset(0) }}>{value}</button>)}</div></div><div className="revenue-meta"><strong>{money(total)}</strong><span>{buckets.reduce((sum, bucket) => sum + bucket.count, 0)} pesanan lunas pada periode ini</span></div><div className="revenue-chart" role="img" aria-label={`Grafik pendapatan per ${period}. Total ${money(total)}.`}><div className="chart-grid"><span>{money(max)}</span><span>{money(Math.round(max / 2))}</span><span>Rp0</span></div><div className="chart-bars">{buckets.map(bucket => <div className="chart-column" key={bucket.date.toISOString()} title={`${label(bucket.date, period)}: ${money(bucket.close)} dari ${bucket.count} pesanan`}><div className="chart-plot"><span className="candle-wick" style={{ height: `${bucket.high ? Math.max(4, bucket.high / max * 88) : 0}%` }} /><span className={`candle-body${bucket.count ? ' has-sales' : ''}`} style={{ height: `${bucket.close ? Math.max(5, bucket.close / max * 88) : 3}%` }} /></div><small>{label(bucket.date, period)}</small></div>)}</div></div><div className="admin-pagination"><button type="button" onClick={() => setOffset(offset - 1)}>← Periode sebelumnya</button><span>{label(buckets[0].date, period)} – {label(buckets[buckets.length - 1].date, period)}</span><button type="button" disabled={offset >= 0} onClick={() => setOffset(offset + 1)}>Periode berikutnya →</button></div><p className="revenue-footnote">Grafik ini menunjukkan pendapatan, bukan laba bersih. Data modal dan biaya belum dicatat.</p></section>
}
