import { useState } from 'react'
import { FontAwesomeIcon as Icon } from '@fortawesome/react-fontawesome'
import { faCheckCircle, faCircleExclamation, faPlus, faTrash, faXmark } from '@fortawesome/free-solid-svg-icons'
import { api, type Order, type Product } from './api'

const labels: Record<string, string> = { awaiting_payment: 'Menunggu pembayaran', paid: 'Disetujui', cancelled: 'Dibatalkan' }
const money = (value: number) => new Intl.NumberFormat('id-ID', { style: 'currency', currency: 'IDR', maximumFractionDigits: 0 }).format(value)
const pageSize = 8

export function Pagination({ count, page, onPageChange }: { count: number; page: number; onPageChange: (page: number) => void }) {
  const pages = Math.max(1, Math.ceil(count / pageSize))
  return <div className="admin-pagination"><span>{count ? `${(page - 1) * pageSize + 1}–${Math.min(page * pageSize, count)} dari ${count}` : '0 data'}</span><div><button type="button" disabled={page <= 1} onClick={() => onPageChange(page - 1)}>Sebelumnya</button><span>Halaman {page} / {pages}</span><button type="button" disabled={page >= pages} onClick={() => onPageChange(page + 1)}>Berikutnya</button></div></div>
}

type Draft = { name: string; status: string; total: string; items: { id: string; quantity: number }[] }
export function OrderEditor({ order, products, onClose, onSaved }: { order?: Order; products: Product[]; onClose: () => void; onSaved: (message: string) => Promise<void> }) {
  const [draft, setDraft] = useState<Draft>(() => ({ name: order?.name || '', status: order?.status === 'draft' ? 'awaiting_payment' : order?.status || 'awaiting_payment', total: order?.total === null || order?.total === undefined ? '' : String(order.total), items: order?.items.map(item => ({ id: item.id, quantity: item.quantity })) || [{ id: '', quantity: 1 }] }))
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const options = [...products]
  for (const item of order?.items || []) if (!options.some(product => product.id === item.id)) options.push({ ...item, category: 'Produk lama', image: '', kind: 'bakery', active: false })
  const subtotal = draft.items.reduce((sum, line) => sum + (options.find(item => item.id === line.id)?.price || 0) * line.quantity, 0)
  const setLine = (index: number, patch: Partial<Draft['items'][number]>) => setDraft(current => ({ ...current, items: current.items.map((line, i) => i === index ? { ...line, ...patch } : line) }))
  const submit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault(); setError(''); setBusy(true)
    try {
      if (draft.items.some(line => !line.id)) throw new Error('Pilih menu untuk setiap baris pesanan.')
      if (new Set(draft.items.map(line => line.id)).size !== draft.items.length) throw new Error('Menu yang sama cukup ditambahkan sekali; ubah jumlahnya.')
      const payload = { id: order?.id, name: draft.name, status: draft.status, total: draft.total === '' ? null : Number(draft.total), items: draft.items }
      await api(order ? '/api/admin/orders/update' : '/api/admin/orders/create', payload)
      await onSaved(order ? 'Pesanan berhasil diperbarui.' : 'Pesanan baru berhasil dibuat.')
      onClose()
    } catch (cause) { setError((cause as Error).message) } finally { setBusy(false) }
  }
  return <form className="admin-panel order-editor" onSubmit={event => void submit(event)}><div className="admin-panel-heading"><div><h2>{order ? `Edit ${order.id}` : 'Tambah pesanan manual'}</h2><p>Perubahan pesanan tersimpan di pembukuan admin.</p></div><button type="button" onClick={onClose} aria-label="Tutup formulir"><Icon icon={faXmark} /></button></div><div className="admin-form-grid"><label>Nama customer<input required maxLength={100} value={draft.name} onChange={event => setDraft({ ...draft, name: event.target.value })} /></label><label>Status<select value={draft.status} onChange={event => setDraft({ ...draft, status: event.target.value })}>{Object.entries(labels).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></label></div><div className="order-editor-lines"><strong>Daftar menu</strong>{draft.items.map((line, index) => <div className="order-editor-line" key={index}><select aria-label={`Menu ${index + 1}`} value={line.id} onChange={event => setLine(index, { id: event.target.value })} required><option value="">Pilih menu</option>{options.map(product => <option key={product.id} value={product.id}>{product.name}{product.price === null ? ' · Harga konfirmasi' : ` · ${money(product.price)}`}</option>)}</select><input aria-label={`Jumlah menu ${index + 1}`} type="number" min="1" max="99" value={line.quantity} onChange={event => setLine(index, { quantity: Number(event.target.value) })} required /><button type="button" aria-label={`Hapus baris ${index + 1}`} disabled={draft.items.length === 1} onClick={() => setDraft({ ...draft, items: draft.items.filter((_, i) => i !== index) })}><Icon icon={faTrash} /></button></div>)}<button type="button" onClick={() => setDraft({ ...draft, items: [...draft.items, { id: '', quantity: 1 }] })}><Icon icon={faPlus} /> Tambah menu</button></div><div className="admin-form-grid"><p>Subtotal menu dengan harga: <strong>{money(subtotal)}</strong></p><label>Total akhir termasuk ongkir (Rp)<input type="number" min="0" max="100000000" step="1" placeholder="Isi setelah dikonfirmasi" value={draft.total} onChange={event => setDraft({ ...draft, total: event.target.value })} /></label></div>{error && <div className="admin-alert error" role="alert"><Icon icon={faCircleExclamation} /> {error}</div>}<div className="admin-toolbar"><button type="submit" disabled={busy}><Icon icon={faCheckCircle} /> {busy ? 'Menyimpan…' : 'Simpan pesanan'}</button><button type="button" onClick={onClose}>Batal</button></div></form>
}

export function DeleteOrderDialog({ order, onClose, onDeleted }: { order: Order; onClose: () => void; onDeleted: () => Promise<void> }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const remove = async () => { setBusy(true); setError(''); try { await api('/api/admin/orders/delete', { id: order.id }); await onDeleted(); onClose() } catch (cause) { setError((cause as Error).message) } finally { setBusy(false) } }
  return <div className="admin-modal-backdrop" onMouseDown={event => { if (event.target === event.currentTarget) onClose() }}><section className="admin-confirm" role="alertdialog" aria-modal="true" aria-labelledby="delete-order-title" aria-describedby="delete-order-description"><span className="admin-danger-icon"><Icon icon={faTrash} /></span><h2 id="delete-order-title">Hapus pesanan ini?</h2><p id="delete-order-description">Pesanan <strong>{order.id}</strong> milik {order.name} akan dihapus dari daftar dan tidak dihitung dalam laporan pendapatan. Tindakan ini tidak dapat dibatalkan.</p>{error && <div className="admin-alert error" role="alert"><Icon icon={faCircleExclamation} /> {error}</div>}<div className="admin-confirm-actions"><button type="button" onClick={onClose} disabled={busy}>Batal</button><button type="button" className="admin-danger-button" onClick={() => void remove()} disabled={busy}><Icon icon={faTrash} /> {busy ? 'Menghapus…' : 'Ya, hapus pesanan'}</button></div></section></div>
}
