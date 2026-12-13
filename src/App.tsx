import { createContext, useContext, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { gsap } from 'gsap'
import { ScrollTrigger } from 'gsap/ScrollTrigger'
import './App.css'
import { api, type Product, type Settings } from './api'
import { FontAwesomeIcon as Icon } from '@fortawesome/react-fontawesome'
import { faArrowRight } from '@fortawesome/free-solid-svg-icons'
const downArrow = <Icon icon={faArrowRight} className="hero-arrow-down" aria-hidden="true" />
const upArrow = <Icon icon={faArrowRight} className="hero-arrow-up" aria-hidden="true" />

gsap.registerPlugin(ScrollTrigger)

type CatalogItem = Product

const formatRupiah = (price: number) => new Intl.NumberFormat('id-ID', {
  style: 'currency', currency: 'IDR', maximumFractionDigits: 0,
}).format(price)

const getWhatsAppUrl = (itemName: string, number: string) => {
  const message = `Halo Namiya Cake & Co., saya ingin memesan ${itemName}. Apakah masih tersedia?`
  return number ? `https://wa.me/${number}?text=${encodeURIComponent(message)}` : '#catalog'
}

function ImageWithFallback({ item }: { item: CatalogItem }) {
  const [failed, setFailed] = useState(false)
  return failed ? (
    <div className="image-fallback" role="img" aria-label={`Foto ${item.name} tidak tersedia`}><span>N</span><small>{item.name}</small></div>
  ) : (
    <img src={item.image} alt={item.name} loading="lazy" onError={() => setFailed(true)} />
  )
}

const CartContext = createContext<(item: CatalogItem, quantity: number) => void>(() => {})
const clampQuantity = (value: number) => Math.max(1, Math.min(99, Math.floor(value) || 1))

function OrderLink({ item }: { item: CatalogItem; light?: boolean }) {
  const add = useContext(CartContext)
  const [quantity, setQuantity] = useState(1)
  return (
    <div className="purchase-controls">
      <div className="quantity-control"><button type="button" aria-label={`Kurangi jumlah ${item.name}`} disabled={quantity === 1} onClick={() => setQuantity(quantity - 1)}>−</button><input aria-label={`Jumlah ${item.name}`} type="number" min="1" max="99" value={quantity} onChange={event => setQuantity(clampQuantity(Number(event.target.value)))} /><button type="button" aria-label={`Tambah jumlah ${item.name}`} disabled={quantity === 99} onClick={() => setQuantity(quantity + 1)}>+</button></div>
      <button className="add-to-cart" type="button" onClick={() => add(item, quantity)}>Tambah ke keranjang</button>
    </div>
  )
}

function App() {
  const [allItems, setAllItems] = useState<Product[]>([])
  const [config, setConfig] = useState<Settings>({ whatsapp: '', event: 'Seasonal Edit · Special Moments', hamperTicker: '', whatsappOpening: '', whatsappClosing: '' })
  const [tickerPaused, setTickerPaused] = useState(false)
  const [catalogError, setCatalogError] = useState('')
  const [catalogLoading, setCatalogLoading] = useState(true)
  const [customerName, setCustomerName] = useState('')
  const [checkoutBusy, setCheckoutBusy] = useState(false)
  const [checkoutError, setCheckoutError] = useState('')
  const checkoutRef = useRef<{ fingerprint: string; key: string } | null>(null)
  const bakeryProducts = allItems.filter(item => item.kind === 'bakery')
  const drinkProducts = allItems.filter(item => item.kind === 'drink')
  const hampers = allItems.filter(item => item.kind === 'hamper')
  const HAMPERS_EVENT_LABEL = config.event
  useEffect(() => {
    api<{ products: Product[]; settings: Settings }>('/api/catalog')
      .then(result => { setAllItems(result.products); setConfig(result.settings) })
      .catch(error => setCatalogError(error.message))
      .finally(() => setCatalogLoading(false))
  }, [])

  const [cart, setCart] = useState<Record<string, number>>(() => {
    try {
      const saved = JSON.parse(localStorage.getItem('namiya-cart') || '{}')
      return Object.fromEntries(Object.entries(saved || {}).filter(([, value]) => Number.isInteger(value) && Number(value) > 0).map(([key, value]) => [key, clampQuantity(Number(value))]))
    } catch { return {} }
  })
  const [cartNotice, setCartNotice] = useState('')
  const cartDialog = useRef<HTMLDialogElement>(null)
  const cartItems = allItems.filter(item => cart[item.id])
  const cartCount = cartItems.reduce((sum, item) => sum + cart[item.id], 0)
  const subtotal = cartItems.reduce((sum, item) => sum + (item.price || 0) * cart[item.id], 0)
  const checkout = async () => {
    if (checkoutBusy) return
    setCheckoutBusy(true); setCheckoutError('')
    const payload = { name: customerName, items: cartItems.map(item => ({ id: item.id, quantity: cart[item.id] })) }
    const fingerprint = JSON.stringify(payload)
    try {
      if (!checkoutRef.current) {
        try { checkoutRef.current = JSON.parse(sessionStorage.getItem('namiya-checkout') || 'null') } catch { /* Storage is optional. */ }
      }
      if (checkoutRef.current?.fingerprint !== fingerprint) checkoutRef.current = { fingerprint, key: crypto.randomUUID() }
      try { sessionStorage.setItem('namiya-checkout', JSON.stringify(checkoutRef.current)) } catch { /* In-memory retries remain supported. */ }
      const result = await api<{ id: string; whatsappUrl: string; items: { id: string; quantity: number }[] }>('/api/orders', { ...payload, key: checkoutRef.current.key })
      if (JSON.stringify(result.items.map(item => ({ id: item.id, quantity: item.quantity }))) !== JSON.stringify(payload.items)) throw new Error('Daftar pesanan tidak sesuai keranjang. Silakan coba lagi.')
      window.location.assign(result.whatsappUrl)
    } catch (error) { checkoutRef.current = null; try { sessionStorage.removeItem('namiya-checkout') } catch { /* Optional storage. */ } setCheckoutError((error as Error).message) } finally { setCheckoutBusy(false) }
  }
  useEffect(() => { try { localStorage.setItem('namiya-cart', JSON.stringify(cart)) } catch { /* Cart remains usable without storage. */ } }, [cart])
  const addToCart = (item: CatalogItem, quantity: number) => {
    setCart(current => ({ ...current, [item.id]: clampQuantity((current[item.id] || 0) + quantity) }))
    setCartNotice(`${item.name} ditambahkan ke keranjang. Maksimal 99 per menu.`)
  }
  const [activeSlide, setActiveSlide] = useState(2)
  const pageRef = useRef<HTMLDivElement>(null)
  const swipeStartX = useRef<number | null>(null)

  const goToSlide = (index: number) => setActiveSlide((index + 3) % 3)

  useEffect(() => {
    const autoplay = window.setTimeout(() => {
      setActiveSlide((currentSlide) => (currentSlide + 1) % 3)
    }, 5000)
    return () => window.clearTimeout(autoplay)
  }, [activeSlide])

  useLayoutEffect(() => {
    if (activeSlide !== 1 || !pageRef.current) return

    const context = gsap.context(() => {
      const product = '.hero-slide-brownies .hero2-product'
      if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
        gsap.set(product, { xPercent: -50, yPercent: -50, x: 0, y: 0, scale: 1, rotation: 0, opacity: 1 })
        return
      }

      gsap.fromTo(product, {
        xPercent: -50,
        yPercent: -50,
        x: 0,
        y: -window.innerHeight * 1.08,
        scale: .94,
        rotation: -1.5,
        opacity: 0,
      }, {
        y: 0,
        scale: 1,
        rotation: 0,
        opacity: 1,
        duration: 1.75,
        ease: 'bounce.out',
        overwrite: true,
      })
    }, pageRef)

    return () => context.revert()
  }, [activeSlide])

  useLayoutEffect(() => {
    if (!pageRef.current) return
    const media = gsap.matchMedia()

    media.add('(prefers-reduced-motion: no-preference)', () => {
      const context = gsap.context(() => {
        gsap.timeline({ scrollTrigger: { trigger: '.benefit-bar', start: 'top 88%', once: true } })
          .from('.benefit-bar', { clipPath: 'inset(0 100% 0 0)', duration: 1, ease: 'power3.inOut' })
          .from('.benefit-bar > div', { x: -48, rotateY: -16, opacity: 0, stagger: .13, duration: .75, ease: 'back.out(1.35)' }, '-=.55')

        gsap.timeline({
          defaults: { force3D: true },
          scrollTrigger: { trigger: '.storefront-header', start: 'top 94%', once: true },
        })
          .from('.storefront-header', {
            clipPath: 'inset(0 0 100% 0)',
            y: 42,
            duration: 1.45,
            ease: 'power3.inOut',
          })
          .from('.storefront-watermark', {
            clipPath: 'inset(0 0 0 100%)',
            x: 72,
            skewX: -9,
            autoAlpha: 0,
            duration: 1.3,
            ease: 'power3.inOut',
          }, '-=1.06')
          .from('.storefront-header > div:first-child', {
            x: -36,
            y: 22,
            autoAlpha: 0,
            duration: 1,
            ease: 'power3.out',
          }, '-=.9')
          .from('.storefront-summary', {
            x: 36,
            y: 18,
            autoAlpha: 0,
            duration: 1,
            ease: 'power3.out',
          }, '-=.86')

        gsap.utils.toArray<HTMLElement>('.product-shelf').forEach((shelf) => {
          const heading = shelf.querySelector('.shelf-heading')
          const grid = shelf.querySelector('.shelf-grid')

          if (heading) {
            gsap.from(heading, {
              scrollTrigger: { trigger: heading, start: 'top 90%', once: true },
              scaleX: .72,
              x: -24,
              transformOrigin: 'left center',
              opacity: 0,
              duration: .8,
              ease: 'power3.out',
            })
          }

          if (grid) {
            gsap.from(shelf.querySelectorAll('.shelf-card'), {
              scrollTrigger: { trigger: grid, start: 'top 80%', once: true },
              y: 96,
              rotationY: 9,
              rotationX: 5,
              opacity: 0,
              transformOrigin: 'center bottom',
              stagger: .1,
              duration: 1,
              ease: 'power4.out',
            })
          }
        })

        gsap.timeline({ scrollTrigger: { trigger: '.storefront-break', start: 'top 82%', once: true } })
          .from('.storefront-break', { clipPath: 'inset(0 100% 0 0 round 18px)', duration: 1.15, ease: 'power4.inOut' })
          .from('.storefront-break-image img', { scale: 1.18, xPercent: -7, duration: 1.35, ease: 'power3.out' }, '-=.85')
          .from('.storefront-break > div:last-child > *', { x: 48, opacity: 0, stagger: .12, duration: .7, ease: 'power3.out' }, '-=.72')

        gsap.timeline({ scrollTrigger: { trigger: '.hampers-intro', start: 'top 84%', once: true } })
          .from('.hampers-intro .section-index', { x: -45, opacity: 0, duration: .65, ease: 'power3.out' })
          .from('.hampers-intro h2', { y: 70, rotate: 1.5, opacity: 0, duration: .85, ease: 'expo.out' }, '-=.42')
          .from('.hampers-intro > p:last-child', { x: 42, opacity: 0, duration: .7, ease: 'power3.out' }, '-=.55')

        gsap.from('.hamper-card', {
          scrollTrigger: { trigger: '.hampers-grid', start: 'top 82%', once: true },
          y: 90,
          x: (index) => index % 2 === 0 ? -24 : 24,
          rotation: (index) => index % 2 === 0 ? -1.8 : 1.8,
          opacity: 0,
          stagger: .13,
          duration: 1,
          ease: 'power4.out',
        })

        gsap.timeline({
          scrollTrigger: { trigger: '.final-cta', start: 'top 94%', once: true },
          defaults: { force3D: true },
        })
          .from('.final-cta .kicker', {
            x: -64,
            autoAlpha: 0,
            duration: .65,
            ease: 'power3.out',
          })
          .from('.final-cta h2', {
            clipPath: 'inset(0 0 100% 0)',
            y: 38,
            autoAlpha: 0,
            duration: .9,
            ease: 'power4.out',
          }, '-=.42')
          .from('.final-cta .closing-actions', {
            x: 64,
            scaleX: .82,
            transformOrigin: 'right center',
            autoAlpha: 0,
            duration: .72,
            ease: 'power3.out',
          }, '-=.58')

        gsap.from('footer > *', {
          scrollTrigger: { trigger: 'footer', start: 'top 94%', once: true },
          y: 30,
          opacity: 0,
          stagger: .12,
          duration: .7,
          ease: 'power3.out',
        })
      }, pageRef)

      return () => context.revert()
    })

    return () => media.revert()
  }, [allItems])

  const finishSwipe = (endX: number) => {
    if (swipeStartX.current === null) return
    const distance = endX - swipeStartX.current
    if (Math.abs(distance) > 50) goToSlide(activeSlide + (distance < 0 ? 1 : -1))
    swipeStartX.current = null
  }

  return (
    <CartContext.Provider value={addToCart}>
    <div className="page-shell" ref={pageRef}>
      <header className={`navbar ${activeSlide === 0 ? 'navbar-on-light' : 'navbar-on-dark'}`} id="top">
        <a className="brand" href="#top" aria-label="Namiya Cake & Co. — beranda"><img className="brand-seal" src="/favicon.svg" alt="" /><span>Namiya <small>Cake &amp; Co.</small></span></a>
        <nav aria-label="Navigasi utama"><a href="#story">Tentang</a><a href="#catalog">Katalog</a><a href="#hampers">Hampers</a></nav>
        <a className="nav-cta" href="#catalog">Pilih favorit {downArrow}</a>
      </header>

      <main>
        <section
          className="hero hero-carousel"
          aria-roledescription="carousel"
          aria-label="Pilihan utama Namiya Cake & Co."
          onPointerDown={(event) => { swipeStartX.current = event.clientX }}
          onPointerUp={(event) => finishSwipe(event.clientX)}
          onPointerCancel={() => { swipeStartX.current = null }}
        >
          <div className={`hero-slide hero-slide-main${activeSlide === 0 ? ' is-active' : ''}`} aria-hidden={activeSlide !== 0} inert={activeSlide !== 0}>
            <div className="hero-copy">
              <div className="hero-copy-heading">
                <p className="kicker"><span /> Homemade with heart</p>
                <h1 id="hero-title">A little joy,<br /><em>beautifully baked.</em></h1>
              </div>
              <div className="hero-copy-details">
                <p>Kue rumahan dan minuman pilihan, dibuat dalam batch kecil untuk merayakan momen sederhana yang terasa istimewa.</p>
                <div className="hero-actions"><a className="button-primary" href="#catalog">Jelajahi katalog</a><a className="text-link" href="#hampers">Lihat hampers {downArrow}</a></div>
              </div>
              <div className="mobile-hero-curation" aria-label="Pilihan signature Namiya">
                <span>Signature selection</span>
                <p>Bolu pandan · Brownies fudgy · Cookies · Brown sugar coffee</p>
              </div>
              <div className="hero-note"><b>Made fresh</b><span>untuk setiap pesanan</span></div>
            </div>
            <div className="hero-stage">
              <figure className="hero-product-composition">
                <picture>
                  <source media="(max-width: 840px)" srcSet="/images/heromobile.png" />
                  <img src="/images/namiya-hero-fullscreen.png" alt="Bolu pandan, brownies, cookies, dan minuman Namiya Cake & Co. di atas podium" />
                </picture>
              </figure>
            </div>
          </div>

          <div className={`hero-slide hero-slide-brownies${activeSlide === 1 ? ' is-active' : ''}`} aria-hidden={activeSlide !== 1} inert={activeSlide !== 1}>
            <div className="brownies-glow" aria-hidden="true" />
            <img className="hero2-product" src="/images/hero2.png" alt="Tiga potong brownies Namiya dengan topping kacang" />
            <div className="slide-copy slide-copy-left">
              <p className="kicker"><span /> Brownies collection</p>
              <h2>Rich cocoa,<br /><em>made to share.</em></h2>
            </div>
            <div className="slide-copy slide-copy-right">
              <p>Brownies Namiya untuk teman berbagi, waktu istirahat, dan momen manis di rumah.</p>
              <div className="hero-actions"><a className="button-primary" href="#bakery">Lihat koleksi</a><a className="text-link" href={getWhatsAppUrl('Brownies Fudgy', config.whatsapp)} target="_blank" rel="noreferrer">Pesan brownies {upArrow}</a></div>
            </div>
          </div>

          <div className={`hero-slide hero-slide-coffee${activeSlide === 2 ? ' is-active' : ''}`} aria-hidden={activeSlide !== 2} inert={activeSlide !== 2}>
            <div className="coffee-halo" aria-hidden="true" />
            <div className="coffee-beans" aria-hidden="true">
              <img className="coffee-bean coffee-bean-left" src="/images/kopihero3.png" alt="" />
              <img className="coffee-bean coffee-bean-right-top" src="/images/kopihero3.png" alt="" />
              <img className="coffee-bean coffee-bean-right-bottom" src="/images/kopihero3.png" alt="" />
            </div>
            <div className="coffee-word coffee-word-back" aria-hidden="true">NAMIYA</div>
            <img className="hero3-product" src="/images/hero3.png" alt="Brown Sugar Coffee Namiya dalam botol berembun" />
            <div className="coffee-word coffee-word-front" aria-hidden="true"><span>NA</span><strong>MI</strong><span>YA</span></div>
            <div className="coffee-copy">
              <p className="kicker"><span /> Brown Sugar Coffee</p>
              <h2>Coffee for your<br /><em>everyday ritual.</em></h2>
            </div>
            <div className="coffee-actions hero-actions">
              <a className="button-primary" href="#drinks">Lihat minuman</a>
              <a className="text-link" href={getWhatsAppUrl('Brown Sugar / Aren Coffee', config.whatsapp)} target="_blank" rel="noreferrer">Pesan coffee {upArrow}</a>
            </div>
          </div>

          <div className="hero-carousel-controls" aria-label="Navigasi hero">
            <div className="carousel-dots">
              {[0, 1, 2].map((index) => <button key={index} type="button" className={activeSlide === index ? 'is-active' : ''} onClick={() => goToSlide(index)} aria-label={`Buka hero ${index + 1}`} aria-current={activeSlide === index ? 'true' : undefined}><span aria-hidden="true" /></button>)}
            </div>
          </div>
        </section>

        <section className="benefit-bar" id="story" aria-label="Keunggulan Namiya">
          <div><span>01</span><p><strong>Freshly made</strong><small>Dibuat segar untuk pesananmu</small></p></div>
          <div><span>02</span><p><strong>Small batch</strong><small>Perhatian penuh di setiap adonan</small></p></div>
          <div><span>03</span><p><strong>Packed with care</strong><small>Siap hadir di momen istimewa</small></p></div>
        </section>

        <section className="storefront" id="catalog" aria-labelledby="catalog-title">
          {catalogLoading && <p role="status">Memuat katalog…</p>}
          {catalogError && <p role="alert">Katalog belum bisa dimuat. Silakan muat ulang halaman. {catalogError}</p>}
          <header className="storefront-header">
            <span className="storefront-watermark" aria-hidden="true">NAMIYA MENU</span>
            <div><p className="section-index">01 / Our menu</p><h2 id="catalog-title">Made to make<br /><em>your day sweeter.</em></h2></div>
            <div className="storefront-summary"><p>Cake, cookies, dan minuman rumahan yang dibuat dalam batch kecil untuk momen sehari-hari.</p><nav aria-label="Kategori katalog"><a href="#signature">Signature</a><a href="#bakery">Bakery &amp; cookies</a><a href="#drinks">Drinks</a></nav></div>
          </header>

          <div className="product-shelf" id="bakery">
            <div className="shelf-heading"><div><p className="section-index">Bakery &amp; cookies</p><h3>Teman untuk setiap jeda.</h3></div><span>{bakeryProducts.length} pilihan</span></div>
            <div className="shelf-grid bakery-shelf">
              {bakeryProducts.map((product, index) => (
                <article className={`shelf-card shelf-card-${index + 1}`} id={index === 0 ? 'signature' : undefined} key={product.id}>
                  <div className="shelf-photo"><ImageWithFallback item={product} /><span>{String(index + 1).padStart(2, '0')}</span></div>
                  <div className="shelf-info"><p className="category">{product.category}</p><h3>{product.name}</h3><div><strong>{product.price !== null ? formatRupiah(product.price) : 'Hubungi kami untuk harga'}</strong><OrderLink item={product} /></div></div>
                </article>
              ))}
            </div>
          </div>

          <aside className="storefront-break" aria-label="Cerita Namiya">
            <div className="storefront-break-image"><img src="/images/namiya-cake.jpg" alt="Cake rumahan Namiya dengan topping cokelat dan kacang" loading="lazy" /></div>
            <div><p className="section-index">Made close to home</p><h3>Sederhana, hangat,<br /><em>selalu terasa personal.</em></h3><p>Resep rumahan yang dibuat teliti, dikemas rapi, dan siap menemani obrolan panjang.</p></div>
          </aside>

          <div className="product-shelf drinks-shelf" id="drinks">
            <div className="shelf-heading"><div><p className="section-index">Coffee &amp; tea</p><h3>Pour a little comfort.</h3></div><span>{drinkProducts.length} pilihan</span></div>
            <div className="shelf-grid">
              {drinkProducts.map((product, index) => (
                <article className={`shelf-card drink-shelf-card-${index + 1}`} key={product.id}>
                  <div className="shelf-photo"><ImageWithFallback item={product} /><span>{String(index + 9).padStart(2, '0')}</span></div>
                  <div className="shelf-info"><p className="category">{product.category}</p><h3>{product.name}</h3><div><strong>{product.price !== null ? formatRupiah(product.price) : 'Hubungi kami untuk harga'}</strong><OrderLink item={product} /></div></div>
                </article>
              ))}
            </div>
          </div>
        </section>

        <section className="hampers" id="hampers" aria-labelledby="hampers-title">
          <div className="hampers-intro"><p className="section-index">03 / {HAMPERS_EVENT_LABEL}</p><h2 id="hampers-title">Momen istimewa.<br /><em>Hadiah penuh cerita.</em></h2><p>Untuk keluarga, sahabat, dan mereka yang membuat harimu berarti. Rayakan momen pilihanmu dengan bingkisan manis dari Namiya.</p></div>
          {config.hamperTicker && <div className={`hampers-ticker${tickerPaused ? ' is-paused' : ''}`}><p className="ticker-accessible">{config.hamperTicker}</p><div className="ticker-window" aria-hidden="true"><div className="ticker-track">{[0, 1].map(group => <div className="ticker-group" key={group}>{[0, 1, 2].map(copy => <span key={copy}>{config.hamperTicker}<i>✧</i></span>)}</div>)}</div></div><button type="button" aria-label={tickerPaused ? 'Lanjutkan running text' : 'Jeda running text'} aria-pressed={tickerPaused} onClick={() => setTickerPaused(!tickerPaused)}>{tickerPaused ? 'Lanjut' : 'Jeda'}</button></div>}
          <div className="hampers-grid">
            {hampers.map((item, index) => (
              <article className={`hamper-card hamper-${index + 1}`} key={item.id}><div className="hamper-photo"><span className="hamper-edition">The gift edit / {String(index + 1).padStart(2, '0')}</span><ImageWithFallback item={item} /></div><div className="hamper-caption"><p>{index === 0 ? 'A sweet celebration' : 'Wrapped with love'}</p><h3>{item.name}</h3><strong>{item.price !== null ? formatRupiah(item.price) : 'Hubungi kami untuk harga'}</strong><OrderLink item={item} light /></div></article>
            ))}
          </div>
          <div className="hampers-concierge"><div><p className="section-index">Make their day</p><h3>Sudah punya momen untuk dirayakan?</h3><p>Tanyakan isi paket, harga, dan ketersediaan koleksi untuk event kamu.</p></div><a className="button-primary" href={getWhatsAppUrl('Hampers untuk event', config.whatsapp)} target="_blank" rel="noreferrer">Diskusikan hampersmu <span aria-hidden="true">↗</span></a></div>
        </section>

        <section className="final-cta" aria-labelledby="closing-title">
          <div className="closing-copy"><p className="kicker"><span /> Make room for a little joy</p><h2 id="closing-title">Hal kecil.<br /><em>Bahagia yang besar.</em></h2><div className="closing-bottom"><p className="closing-description">Teman untuk jeda sore, pelengkap obrolan, atau hadiah kecil untuk orang tersayang. Momen manismu dimulai di sini.</p><div className="closing-actions"><a className="button-primary" href="#catalog">Temukan favoritmu <span aria-hidden="true">↗</span></a><a className="closing-gift-link" href="#hampers">Kirim sebagai hadiah <span aria-hidden="true">→</span></a></div></div><div className="closing-signoff"><span>Namiya <em>Cake &amp; Co.</em></span><span>Dari dapur kami, untuk cerita manismu.</span></div></div>
        </section>
      </main>

      <footer><a className="brand" href="#top"><img className="brand-seal" src="/favicon.svg" alt="" /><span>Namiya <small>Cake &amp; Co.</small></span></a><p>Homemade happiness, one bite at a time.</p><div><a href="#catalog">Katalog</a><a href="#hampers">Hampers</a><a href="#top">Kembali ke atas ↑</a></div></footer>
      <button type="button" className="cart-launcher" onClick={() => cartDialog.current?.showModal()}>Keranjang <span>{cartCount}</span></button>
      <p className="cart-announcement" role="status">{cartNotice}</p>
      <dialog className="cart-dialog" ref={cartDialog}>
        <div className="cart-heading"><h2>Keranjangmu</h2><button type="button" aria-label="Tutup keranjang" onClick={() => cartDialog.current?.close()}>✕</button></div>
        {cartItems.length === 0 ? <p>Keranjang masih kosong. Pilih kue, minuman, atau hampers favoritmu.</p> : <>
          <div className="cart-items">{cartItems.map(item => <div className="cart-row" key={item.id}><img src={item.image} alt="" /><div><h3>{item.name}</h3><p>{item.price !== null ? formatRupiah(item.price * cart[item.id]) : 'Harga dikonfirmasi saat pemesanan'}</p><label>Jumlah <input type="number" min="1" max="99" value={cart[item.id]} onChange={event => setCart(current => ({ ...current, [item.id]: clampQuantity(Number(event.target.value)) }))} /></label><button type="button" className="cart-remove" aria-label={`Hapus ${item.name}`} onClick={() => setCart(current => { const next = { ...current }; delete next[item.id]; return next })}>Hapus</button></div></div>)}</div>
          <div className="cart-summary"><strong>{cartItems.some(item => item.price === null) ? 'Subtotal sementara' : 'Total produk'} <span>{formatRupiah(subtotal)}</span></strong><p>Belum termasuk ongkir{cartItems.some(item => item.price === null) ? ' dan menu yang harganya perlu dikonfirmasi' : ''}. Harga akhir dan ketersediaan dikonfirmasi oleh Namiya.</p>{!config.whatsapp ? <p>Checkout WhatsApp belum tersedia. Nomor pemesanan toko belum diatur.</p> : <form onSubmit={event => { event.preventDefault(); void checkout() }}><label>Nama pemesan<input required maxLength={100} autoComplete="name" value={customerName} onChange={event => setCustomerName(event.target.value)} /></label><p>Nama digunakan untuk memproses pesanan. Pesanan tersimpan sebagai draft sebelum WhatsApp dibuka.</p><p role="alert">{checkoutError}</p><button className="add-to-cart" disabled={checkoutBusy}>{checkoutBusy ? 'Menyimpan pesanan…' : 'Pesan melalui WhatsApp ↗'}</button></form>}</div>
        </>}
      </dialog>
    </div>
    </CartContext.Provider>
  )
}

export default App
