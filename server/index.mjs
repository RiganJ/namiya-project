import http from 'node:http'
import { DatabaseSync } from 'node:sqlite'
import { randomBytes, scryptSync, timingSafeEqual, createHash, randomUUID } from 'node:crypto'
import { mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs'
import path from 'node:path'
import { promptPassword } from './password-prompt.mjs'

const root = process.cwd()
const releaseFile = path.join(root, '.release-version')

const releaseVersion = existsSync(releaseFile)
  ? readFileSync(releaseFile, 'utf8').trim()
  : 'development'
const data = process.env.DATA_DIR || path.join(root, 'data')
mkdirSync(data, { recursive: true, mode: 0o700 })
mkdirSync(path.join(data, 'uploads'), { recursive: true })
const db = new DatabaseSync(path.join(data, 'namiya.sqlite'))
db.exec(`PRAGMA journal_mode=WAL; CREATE TABLE IF NOT EXISTS products(id TEXT PRIMARY KEY, body TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS settings(id INTEGER PRIMARY KEY, body TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS admins(email TEXT PRIMARY KEY, salt TEXT, hash TEXT);
CREATE TABLE IF NOT EXISTS sessions(token TEXT PRIMARY KEY, expires INTEGER);
CREATE TABLE IF NOT EXISTS orders(id TEXT PRIMARY KEY, request_key TEXT UNIQUE, body TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS order_sequences(day TEXT PRIMARY KEY, count INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS audit(id INTEGER PRIMARY KEY, created TEXT, action TEXT);`)
const hash = value => createHash('sha256').update(value).digest('hex')
if (!db.prepare('SELECT id FROM products LIMIT 1').get()) {
  const seed = JSON.parse(readFileSync(new URL('./seed.json', import.meta.url), 'utf8'))
  for (const product of seed) db.prepare('INSERT INTO products VALUES (?,?)').run(product.id, JSON.stringify(product))
}
const origin = process.env.APP_ORIGIN || 'http://localhost:5173'
const secure = process.env.NODE_ENV === 'production'
if (secure && !origin.startsWith('https://')) throw new Error('APP_ORIGIN must use HTTPS in production')
if (process.argv.includes('--create-admin')) {
  const email = process.env.ADMIN_EMAIL?.trim().toLowerCase()
  const password = process.env.ADMIN_PASSWORD || await promptPassword()
  if (!email || password.length < 8) throw new Error('Set ADMIN_EMAIL and ADMIN_PASSWORD (at least 8 characters)')
  const salt = randomBytes(32).toString('hex')
  db.prepare('INSERT INTO admins VALUES (?, ?, ?)').run(email, salt, scryptSync(password, salt, 64).toString('hex'))
  console.log('Admin created.'); process.exit(0)
}
const json = (res, code, body) => { res.writeHead(code, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' }); res.end(JSON.stringify(body)) }
const fail = (message, status = 400) => { throw Object.assign(new Error(message), { status }) }
const text = (value, max = 200) => { if (typeof value !== 'string' || !value.trim() || value.length > max) fail('Data teks tidak valid'); return value.trim() }
const money = value => { if (!Number.isSafeInteger(value) || value < 0 || value > 100000000) fail('Harga tidak valid'); return value }
const settings = () => {
  const saved = JSON.parse(db.prepare('SELECT body FROM settings WHERE id=1').get()?.body || '{}')
  return { whatsapp: saved.whatsapp || '', event: saved.event || 'Seasonal Edit · Special Moments', hamperTicker: saved.hamperTicker ?? 'From our kitchen, with love · A little sweetness to celebrate', whatsappOpening: saved.whatsappOpening ?? 'Halo Namiya, saya ingin memesan.', whatsappClosing: saved.whatsappClosing ?? 'Mohon konfirmasi total akhir dan pembayaran.' }
}
const products = () => db.prepare('SELECT body FROM products').all().map(row => JSON.parse(row.body))
const orders = () => db.prepare('SELECT body FROM orders ORDER BY rowid DESC').all().map(row => JSON.parse(row.body))
const audit = action => db.prepare('INSERT INTO audit(created,action) VALUES (?,?)').run(new Date().toISOString(), action)
const orderDateKey = () => {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jakarta', year: '2-digit', month: '2-digit', day: '2-digit' }).formatToParts(new Date())
  return ['year', 'month', 'day'].map(type => parts.find(part => part.type === type).value).join('-')
}
const nextOrderId = () => {
  const day = orderDateKey()
  const sequence = db.prepare('INSERT INTO order_sequences VALUES (?,1) ON CONFLICT(day) DO UPDATE SET count=count+1 RETURNING count').get(day).count
  return `NAMIYA-${day}${String(sequence).padStart(4, '0')}`
}
const limits = new Map()
function limit(key, max) {
  const now = Date.now(); const entry = limits.get(key)
  const value = !entry || entry.until < now ? { count: 0, until: now + 900000 } : entry
  value.count++; limits.set(key, value)
  if (value.count > max) fail('Terlalu banyak percobaan. Coba lagi dalam 15 menit.', 429)
}
setInterval(() => { for (const [key, value] of limits) if (value.until < Date.now()) limits.delete(key); db.prepare('DELETE FROM sessions WHERE expires < ?').run(Date.now()) }, 60000).unref()
async function body(req) {
  let size = 0; const chunks = []
  for await (const chunk of req) { size += chunk.length; if (size > 8000000) fail('File terlalu besar', 413); chunks.push(chunk) }
  try { return JSON.parse(Buffer.concat(chunks).toString()) } catch { fail('JSON tidak valid') }
}
const sessionToken = req => /(?:^|; )namiya_session=([^;]+)/.exec(req.headers.cookie || '')?.[1] || ''
const authenticated = req => !!db.prepare('SELECT token FROM sessions WHERE token=? AND expires>?').get(hash(sessionToken(req)), Date.now())
const cookie = (token, age) => `namiya_session=${token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${age}${secure ? '; Secure' : ''}`
http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, origin); const route = url.pathname
    if (route === '/api/health' && req.method === 'GET') {
  db.prepare('SELECT 1').get()

  return json(res, 200, {
    status: 'ok',
    version: releaseVersion
  })
}
    if (req.method !== 'GET' && req.headers.origin !== origin) fail('Origin tidak diizinkan', 403)
    if (route === '/api/login' && req.method === 'POST') {
      limit(`login:${req.socket.remoteAddress}`, 10)
      const input = await body(req); const email = text(input.email).toLowerCase(); limit(`account:${email}`, 10)
      const password = text(input.password, 256)
      const admin = db.prepare('SELECT * FROM admins WHERE email=?').get(email)
      const attempt = scryptSync(password, admin?.salt || 'invalid-account', 64)
      if (!admin || !timingSafeEqual(attempt, Buffer.from(admin.hash, 'hex'))) fail('Email atau password salah', 401)
      const token = randomBytes(32).toString('hex'); db.prepare('INSERT INTO sessions VALUES (?,?)').run(hash(token), Date.now() + 28800000)
      res.setHeader('Set-Cookie', cookie(token, 28800)); audit('Admin login'); return json(res, 200, { ok: true })
    }
    if (route === '/api/catalog' && req.method === 'GET') return json(res, 200, { products: products().filter(p => p.active), settings: settings() })
    if (route === '/api/orders' && req.method === 'POST') {
      limit(`checkout:${req.socket.remoteAddress}`, 30)
      const input = await body(req); const key = text(input.key, 100)
      const existing = db.prepare('SELECT body FROM orders WHERE request_key=?').get(key)
      if (existing) {
        const order = JSON.parse(existing.body)
        if (order.name !== input.name?.trim() || JSON.stringify(order.items.map(p => ({ id: p.id, quantity: p.quantity }))) !== JSON.stringify(input.items?.map(p => ({ id: p.id, quantity: p.quantity })))) fail('Keranjang berubah. Silakan checkout ulang.', 409)
        return json(res, 200, { id: order.id, whatsappUrl: order.whatsappUrl, items: order.items })
      }
      const config = settings(); if (!/^[1-9]\d{8,14}$/.test(config.whatsapp)) fail('Nomor WhatsApp toko belum diatur', 503)
      const name = text(input.name, 100); const phone = ''
      const customerId = /(?:^|; )namiya_customer=([a-f0-9]{64})(?:;|$)/.exec(req.headers.cookie || '')?.[1] || randomBytes(32).toString('hex')
      res.setHeader('Set-Cookie', `namiya_customer=${customerId}; HttpOnly; SameSite=Lax; Path=/; Max-Age=31536000${secure ? '; Secure' : ''}`)
      if (!Array.isArray(input.items) || !input.items.length || input.items.length > 100) fail('Keranjang tidak valid')
      const catalog = products(); const seen = new Set()
      const items = input.items.map(line => {
        const product = catalog.find(p => p.id === line.id && p.active)
        if (!product || seen.has(line.id) || !Number.isInteger(line.quantity) || line.quantity < 1 || line.quantity > 99) fail('Produk atau jumlah tidak valid')
        seen.add(line.id); return { id: product.id, name: product.name, price: product.price ?? null, quantity: line.quantity }
      })
      const subtotal = items.reduce((sum, p) => sum + (p.price || 0) * p.quantity, 0)
      const pending = items.some(p => p.price === null)
      const id = nextOrderId()
      const rp = value => new Intl.NumberFormat('id-ID', { style: 'currency', currency: 'IDR', maximumFractionDigits: 0 }).format(value)
      const values = {
        nomor_pesanan: id, nama: name,
        daftar_belanja: items.map((p, index) => `${index + 1}. ${p.name} × ${p.quantity}\n${p.price === null ? 'Harga perlu konfirmasi, belum termasuk subtotal' : `${rp(p.price)} / item = ${rp(p.price * p.quantity)}`}`).join('\n\n'),
        total: `${pending ? 'Subtotal sementara (menu berharga)' : 'Total produk'}: ${rp(subtotal)}`,
        catatan: `Belum termasuk ongkir${pending ? ' dan produk yang belum memiliki harga' : ''}.`,
      }
      const message = `${config.whatsappOpening}\n\nPesanan: ${id}\nNama: ${name}\n\nDAFTAR BELANJA\n${values.daftar_belanja}\n\n${values.total}\n${values.catatan}\n\n${config.whatsappClosing}`
      const order = { id, name, phone, customerId, items, subtotal, total: pending ? null : subtotal, status: 'awaiting_payment', created: new Date().toISOString(), paidAt: null, whatsappUrl: `https://wa.me/${config.whatsapp}?text=${encodeURIComponent(message)}` }
      db.prepare('INSERT INTO orders VALUES (?,?,?)').run(id, key, JSON.stringify(order))
      return json(res, 201, { id, whatsappUrl: order.whatsappUrl, items })
    }
    if (route.startsWith('/api/admin') || route === '/api/logout') {
      if (!authenticated(req)) fail('Silakan login kembali', 401)
      if (route === '/api/logout' && req.method === 'POST') { db.prepare('DELETE FROM sessions WHERE token=?').run(hash(sessionToken(req))); res.setHeader('Set-Cookie', cookie('', 0)); return json(res, 200, { ok: true }) }
      if (route === '/api/admin' && req.method === 'GET') return json(res, 200, { products: products(), orders: orders(), settings: settings() })
      if (route === '/api/admin/settings' && req.method === 'POST') {
        const input = await body(req); if (input.whatsapp !== '' && !/^[1-9]\d{8,14}$/.test(input.whatsapp)) fail('Gunakan nomor internasional, contoh 62812…')
        const hamperTicker = input.hamperTicker === undefined ? settings().hamperTicker : input.hamperTicker
        if (typeof hamperTicker !== 'string' || hamperTicker.length > 300) fail('Running text maksimal 300 karakter')
        if (input.whatsappTemplate !== undefined) fail('Template bebas tidak lagi digunakan. Edit teks pembuka dan penutup saja.')
        const whatsappOpening = text(input.whatsappOpening ?? settings().whatsappOpening, 1000)
        const whatsappClosing = text(input.whatsappClosing ?? settings().whatsappClosing, 1000)
        db.prepare('INSERT OR REPLACE INTO settings VALUES (1,?)').run(JSON.stringify({ whatsapp: input.whatsapp, event: text(input.event), hamperTicker: hamperTicker.trim(), whatsappOpening, whatsappClosing })); audit('Settings updated'); return json(res, 200, { ok: true })
      }
      if (route === '/api/admin/products' && req.method === 'POST') {
        const input = await body(req)
        if (!['bakery', 'drink', 'hamper'].includes(input.kind)) fail('Jenis produk tidak valid')
        const image = text(input.image, 300); if (!/^\/(images|uploads)\/[\w .%-]+\.(png|jpe?g|webp)$/i.test(image)) fail('Gunakan foto yang diunggah atau gambar katalog')
        const product = { id: input.id ? text(input.id, 100) : randomUUID(), name: text(input.name), category: text(input.category), image, kind: input.kind, price: input.price === null ? null : money(input.price), active: input.active === true }
        db.prepare('INSERT OR REPLACE INTO products VALUES (?,?)').run(product.id, JSON.stringify(product)); audit(`Product updated: ${product.id}`); return json(res, 200, product)
      }
      if (route === '/api/admin/upload' && req.method === 'POST') {
        const input = await body(req); const bytes = Buffer.from(text(input.base64, 7500000), 'base64')
        if (bytes.length > 5000000) fail('Maksimal ukuran foto 5 MB')
        const ext = bytes.subarray(0, 8).equals(Buffer.from([137,80,78,71,13,10,26,10])) ? 'png' : bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255 ? 'jpg' : bytes.toString('ascii', 0, 4) === 'RIFF' && bytes.toString('ascii', 8, 12) === 'WEBP' ? 'webp' : null
        if (!ext) fail('Hanya PNG, JPG, atau WebP yang diizinkan')
        const filename = `${randomUUID()}.${ext}`; writeFileSync(path.join(data, 'uploads', filename), bytes)
        return json(res, 201, { image: `/uploads/${filename}` })
      }
      if (route === '/api/admin/orders' && req.method === 'POST') {
        const input = await body(req); const row = db.prepare('SELECT body FROM orders WHERE id=?').get(text(input.id))
        if (!row) fail('Pesanan tidak ditemukan', 404)
        if (!['draft', 'awaiting_payment', 'paid', 'cancelled'].includes(input.status)) fail('Status tidak valid')
        const order = JSON.parse(row.body)
        order.total = input.total === null ? null : money(input.total)
        if (input.status === 'paid' && order.total === null) fail('Isi total akhir sebelum konfirmasi pembayaran')
        order.status = input.status; order.paidAt = input.status === 'paid' ? order.paidAt || new Date().toISOString() : null
        db.prepare('UPDATE orders SET body=? WHERE id=?').run(JSON.stringify(order), order.id); audit(`Order ${order.id}: ${order.status}, total ${order.total}`)
        return json(res, 200, { ok: true })
      }
      if (route === '/api/admin/orders/create' && req.method === 'POST') {
        const input = await body(req)
        const name = text(input.name, 100)
        if (!Array.isArray(input.items) || input.items.length < 1 || input.items.length > 100) fail('Tambahkan minimal satu menu')
        const catalog = products()
        const seen = new Set()
        const items = input.items.map(line => {
          const product = catalog.find(item => item.id === line.id)
          if (!product || seen.has(line.id) || !Number.isInteger(line.quantity) || line.quantity < 1 || line.quantity > 99) fail('Menu atau jumlah tidak valid')
          seen.add(line.id)
          return { id: product.id, name: product.name, price: product.price ?? null, quantity: line.quantity }
        })
        const subtotal = items.reduce((sum, item) => sum + (item.price ?? 0) * item.quantity, 0)
        const total = input.total === null ? null : money(input.total)
        if (!['draft', 'awaiting_payment', 'paid', 'cancelled'].includes(input.status)) fail('Status tidak valid')
        if (input.status === 'paid' && total === null) fail('Isi total akhir sebelum menandai lunas')
        const id = nextOrderId()
        const order = { id, name, phone: '', customerId: null, items, subtotal, total, status: input.status, created: new Date().toISOString(), paidAt: input.status === 'paid' ? new Date().toISOString() : null, source: 'admin', whatsappUrl: null }
        db.prepare('INSERT INTO orders VALUES (?,?,?)').run(id, `admin-${randomUUID()}`, JSON.stringify(order))
        audit(`Order created: ${id}`)
        return json(res, 201, order)
      }
      if (route === '/api/admin/orders/update' && req.method === 'POST') {
        const input = await body(req)
        const id = text(input.id, 100)
        const row = db.prepare('SELECT body FROM orders WHERE id=?').get(id)
        if (!row) fail('Pesanan tidak ditemukan', 404)
        const order = JSON.parse(row.body)
        if (!Array.isArray(input.items) || !input.items.length || input.items.length > 100) fail('Tambahkan minimal satu menu')
        const seen = new Set()
        const current = new Map(order.items.map(item => [item.id, item]))
        const catalog = new Map(products().map(item => [item.id, item]))
        order.items = input.items.map(line => {
          const product = current.get(line.id) || catalog.get(line.id)
          if (!product || seen.has(line.id) || !Number.isInteger(line.quantity) || line.quantity < 1 || line.quantity > 99) fail('Menu atau jumlah tidak valid')
          seen.add(line.id)
          return { id: product.id, name: product.name, price: product.price ?? null, quantity: line.quantity }
        })
        order.name = text(input.name, 100)
        order.subtotal = order.items.reduce((sum, item) => sum + (item.price ?? 0) * item.quantity, 0)
        order.total = input.total === null ? null : money(input.total)
        if (!['draft', 'awaiting_payment', 'paid', 'cancelled'].includes(input.status)) fail('Status tidak valid')
        if (input.status === 'paid' && order.total === null) fail('Isi total akhir sebelum menandai lunas')
        order.status = input.status
        order.paidAt = input.status === 'paid' ? order.paidAt || new Date().toISOString() : null
        db.prepare('UPDATE orders SET body=? WHERE id=?').run(JSON.stringify(order), id)
        audit(`Order updated: ${id}`)
        return json(res, 200, order)
      }
      if (route === '/api/admin/orders/delete' && req.method === 'POST') {
        const id = text((await body(req)).id, 100)
        const row = db.prepare('SELECT body FROM orders WHERE id=?').get(id)
        if (!row) fail('Pesanan tidak ditemukan', 404)
        db.prepare('DELETE FROM orders WHERE id=?').run(id)
        audit(`Order deleted: ${row.body}`)
        return json(res, 200, { ok: true })
      }
    }
    if (req.method === 'GET' && !route.startsWith('/api/')) {
      const upload = route.startsWith('/uploads/')
      if (upload && !/^\/uploads\/[a-f0-9-]+\.(png|jpg|webp)$/.test(route)) fail('Not found', 404)
      const base = upload ? path.join(data, 'uploads') : path.join(root, 'dist')
      const target = upload
  ? path.join(base, path.basename(route))
  : path.resolve(
      base,
      route === '/' ? './index.html' : `.${decodeURIComponent(route)}`
    )
      if (!target.startsWith(base + path.sep)) fail('Not found', 404)
      if (upload && !existsSync(target)) fail('Not found', 404)
      const file = existsSync(target) && path.extname(target) ? target : path.join(root, 'dist/index.html')
      const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp' }
      res.writeHead(200, { 'Content-Type': types[path.extname(file)] || 'application/octet-stream', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'same-origin', 'X-Frame-Options': 'DENY' }); return res.end(readFileSync(file))
    }
    fail('Endpoint tidak ditemukan', 404)
  } catch (error) { json(res, error.status || 500, { error: error.status ? error.message : 'Terjadi kesalahan server' }) }
}).listen(Number(process.env.PORT || 3001), '127.0.0.1', () => console.log('Namiya server ready on port ' + (process.env.PORT || 3001)))
