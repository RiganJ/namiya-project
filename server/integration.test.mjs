import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawn, spawnSync } from 'node:child_process'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { randomBytes } from 'node:crypto'

test('admin authorization, catalog, checkout and payment persistence', async () => {
  const port = 19371
  const origin = `http://127.0.0.1:${port}`
  const password = randomBytes(24).toString('hex')
  const env = { ...process.env, PORT: String(port), APP_ORIGIN: origin, DATA_DIR: mkdtempSync(path.join(tmpdir(), 'namiya-test-')), ADMIN_EMAIL: 'test@example.com', ADMIN_PASSWORD: password }
  const setup = spawnSync(process.execPath, ['server/index.mjs', '--create-admin'], { env, encoding: 'utf8' })
  assert.equal(setup.status, 0, setup.stderr)
  const start = () => {
    const child = spawn(process.execPath, ['server/index.mjs'], { env, stdio: ['ignore', 'pipe', 'pipe'] })
    let stderr = ''
    child.stderr.on('data', chunk => { stderr += chunk })
    return new Promise((resolve, reject) => { child.once('error', reject); child.stdout.once('data', () => resolve(child)); child.once('exit', code => reject(new Error(`Server exited ${code}: ${stderr}`))) })
  }
  let child = await start()
  let cookie = ''
  const call = async (url, data, authenticated = false, requestOrigin = origin) => {
    const response = await fetch(origin + url, { method: data === undefined ? 'GET' : 'POST', headers: { Origin: requestOrigin, 'Content-Type': 'application/json', ...(authenticated ? { Cookie: cookie } : {}) }, ...(data === undefined ? {} : { body: JSON.stringify(data) }) })
    return { response, data: await response.json() }
  }
  try {
    const health = await call('/api/health')

    assert.equal(health.response.status, 200)
    assert.equal(health.data.status, 'ok')
    assert.equal(health.data.version, 'development')

    assert.equal((await call('/api/admin')).response.status, 401)
    assert.equal((await fetch(origin + '/uploads/..%2Fnamiya.sqlite')).status, 404)
    assert.equal((await call('/api/login', { email: 'test@example.com', password: 'wrong' })).response.status, 401)
    const login = await call('/api/login', { email: 'test@example.com', password })
    assert.equal(login.response.status, 200)
    cookie = login.response.headers.get('set-cookie').split(';')[0]
    assert.match(login.response.headers.get('set-cookie'), /HttpOnly; SameSite=Strict/)
    assert.equal((await call('/api/admin/settings', { whatsapp: '6281234567890', event: 'Test' }, true, 'https://evil.example')).response.status, 403)
    assert.equal((await call('/api/admin/settings', { whatsapp: '6281234567890', event: 'Test Event' }, true)).response.status, 200)
    const catalog = (await call('/api/catalog')).data
    assert.equal(catalog.products.length, 17)
    assert.equal(catalog.settings.event, 'Test Event')
    const product = catalog.products[0]
    const input = { key: 'integration-checkout-1', name: 'Test Customer', phone: '081234567899', items: [{ id: product.id, quantity: 2, price: 1 }] }
    const checkout = await call('/api/orders', input)
    assert.equal(checkout.response.status, 201)
    assert.match(checkout.data.id, /^NAMIYA-\d{2}-\d{2}-\d{2}0001$/)
    assert.match(decodeURIComponent(checkout.data.whatsappUrl), /130\.000/)
    assert.equal((await call('/api/orders', input)).data.id, checkout.data.id)
    assert.equal((await call('/api/orders', { ...input, key: 'bad-quantity', items: [{ id: product.id, quantity: -1 }] })).response.status, 400)
    assert.equal((await call('/api/admin/orders', { id: checkout.data.id, status: 'paid', total: 130000 })).response.status, 401)
    assert.equal((await call('/api/admin/orders', { id: checkout.data.id, status: 'paid', total: null }, true)).response.status, 400)
    assert.equal((await call('/api/admin/orders', { id: checkout.data.id, status: 'paid', total: 140000 }, true)).response.status, 200)
    const edited = { ...product, name: 'Updated Cake', price: 70000 }
    assert.equal((await call('/api/admin/products', edited, true)).response.status, 200)
    assert.equal((await call('/api/catalog')).data.products.find(p => p.id === product.id).price, 70000)
    assert.equal((await call('/api/admin/upload', { base64: Buffer.from('<svg>bad</svg>').toString('base64') }, true)).response.status, 400)
    const snapshot = (await call('/api/admin', undefined, true)).data
    assert.equal(snapshot.orders.length, 1)
    assert.equal(snapshot.orders[0].items[0].price, 65000)
    assert.equal(snapshot.orders[0].total, 140000)
    assert.equal(snapshot.orders[0].status, 'paid')
    const basket = { key: 'two-menus-no-phone', name: 'Customer tanpa nomor', items: [{ id: 'product-6', quantity: 2 }, { id: 'product-11', quantity: 3 }] }
    const fullCheckout = await call('/api/orders', basket)
    assert.equal(fullCheckout.response.status, 201)
    assert.equal(fullCheckout.data.items.length, 2)
    const message = new URL(fullCheckout.data.whatsappUrl).searchParams.get('text')
    assert.match(message, /1\. Chocochip Mete × 2/)
    assert.match(message, /2\. Thai Tea × 3/)
    assert.match(message, /219\.000/)
    assert.doesNotMatch(message, /WhatsApp:/)
    assert.equal((await call('/api/orders', { ...basket, items: [{ id: 'product-11', quantity: 1 }] })).response.status, 409)
    const config = (await call('/api/admin', undefined, true)).data.settings
    assert.equal((await call('/api/admin/settings', { ...config, whatsappTemplate: 'Tidak ada daftar' }, true)).response.status, 400)
    assert.equal((await call('/api/admin/settings', { ...config, whatsappOpening: 'CUSTOM TEMPLATE', whatsappClosing: 'Terima kasih.' }, true)).response.status, 200)
    const custom = await call('/api/orders', { ...basket, key: 'custom-template-order' })
    assert.match(new URL(custom.data.whatsappUrl).searchParams.get('text'), /^CUSTOM TEMPLATE/)
    assert.match(new URL(custom.data.whatsappUrl).searchParams.get('text'), /Thai Tea × 3/)
    const mixed = await call('/api/orders', { ...input, key: 'mixed-cart', items: [{ id: 'product-9', quantity: 2 }, { id: 'hamper-1', quantity: 1 }] })
    assert.equal(mixed.response.status, 201)
    const mixedOrder = (await call('/api/admin', undefined, true)).data.orders.find(order => order.id === mixed.data.id)
    assert.equal(mixedOrder.total, null)
    assert.equal(mixedOrder.subtotal, 166000)
    assert.match(decodeURIComponent(mixed.data.whatsappUrl), /Hampers Collection 01/)
    assert.match(decodeURIComponent(mixed.data.whatsappUrl), /Harga perlu konfirmasi/)
    assert.equal((await call('/api/admin/products', { ...edited, active: false }, true)).response.status, 200)
    assert.equal((await call('/api/orders', { ...input, key: 'archived-product' })).response.status, 400)
    const image = await call('/api/admin/upload', { base64: 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aM1kAAAAASUVORK5CYII=' }, true)
    assert.equal(image.response.status, 201)
    assert.equal((await fetch(origin + image.data.image)).status, 200)
    await new Promise(resolve => { child.once('exit', resolve); child.kill() })
    child = await start()
    assert.equal((await call('/api/admin', undefined, true)).data.orders.find(order => order.id === checkout.data.id).status, 'paid')
    const manual = await call('/api/admin/orders/create', { name: 'Pesanan Manual', status: 'draft', total: null, items: [{ id: 'product-9', quantity: 2 }] }, true)
    assert.equal(manual.response.status, 201)
    assert.equal(manual.data.subtotal, 166000)
    assert.equal((await call('/api/admin/orders/create', { name: 'Bad', status: 'paid', total: null, items: [{ id: 'product-9', quantity: 1 }] }, true)).response.status, 400)
    const changed = await call('/api/admin/orders/update', { id: manual.data.id, name: 'Pesanan Diedit', status: 'paid', total: 175000, items: [{ id: 'product-9', quantity: 2 }, { id: 'hamper-1', quantity: 1 }] }, true)
    assert.equal(changed.response.status, 200)
    assert.equal(changed.data.items.length, 2)
    assert.ok(changed.data.paidAt)
    assert.equal((await call('/api/admin/orders/delete', { id: manual.data.id })).response.status, 401)
    assert.equal((await call('/api/admin/orders/delete', { id: manual.data.id }, true)).response.status, 200)
    assert.equal((await call('/api/admin', undefined, true)).data.orders.some(order => order.id === manual.data.id), false)
    await call('/api/logout', {}, true)
    assert.equal((await call('/api/admin', undefined, true)).response.status, 401)
  } finally { child.kill() }
})
