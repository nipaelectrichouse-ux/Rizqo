'use client'

/**
 * রিজকো — কাস্টমার অ্যাপ (Phase 7 §৪)
 * অফলাইন-ফার্স্ট: সব প্রোডাক্ট/অর্ডার Dexie থেকে — নেটওয়ার্ক থাকুক বা না থাকুক।
 * মানসিকতা (§৪.১): প্রতিটি প্রোডাক্টে "বাজারে ৳X — আমাদের ৳Y → আপনি ৳Z সাশ্রয়";
 * কখনো দাম-বৃদ্ধির ভীতি দেখানো হয় না।
 */
import { useCallback, useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import { useAuthStore } from '@/stores/auth'
import { useCartStore, cartTotals, type CartItem } from '@/stores/cart'
import { useSyncStore } from '@/stores/sync'
import { getDb, type SyncRow } from '@/lib/db'
import { startSyncLoop } from '@/lib/sync/client'
import { insertRemote } from '@/lib/sync/outbox'
import { enqueueIntent } from '@/lib/sync/intent'
import { SyncBadge } from '@/components/sync-badge'
import { newId } from '@/lib/id'

const STATUS_BN: Record<string, string> = {
  PENDING: 'অপেক্ষমাণ', CONFIRMED: 'নিশ্চিত', PACKING: 'প্যাক হচ্ছে', READY: 'প্রস্তুত',
  ASSIGNED: 'রাইডার নিয়োগ', PICKED_UP: 'নেওয়া হয়েছে', ON_THE_WAY: 'পথে আছে',
  DELIVERED: 'ডেলিভারি সম্পন্ন', CANCELLED: 'বাতিল', RETURNED: 'রিটার্ন',
}
const STATUS_CLS: Record<string, string> = {
  DELIVERED: 'bg-green-100 text-green-700', CANCELLED: 'bg-red-100 text-red-700', RETURNED: 'bg-orange-100 text-orange-700',
  ON_THE_WAY: 'bg-blue-100 text-blue-700', PENDING: 'bg-amber-100 text-amber-700',
}

const inputCls = 'w-full rounded-lg border border-neutral-300 bg-white px-3 py-2 text-sm outline-none focus:border-teal-500'
const btnCls = 'rounded-lg bg-teal-600 px-4 py-2 text-sm font-semibold text-white hover:bg-teal-700 disabled:opacity-50'

interface Variant extends SyncRow { sku?: string; unitName?: string; price?: string; productId?: string; isActive?: boolean }
interface Product extends SyncRow { title?: string; titleBn?: string; slug?: string; categoryId?: string; retailPrice?: string; currentPrice?: string; trustBadges?: string[]; isActive?: boolean }

export default function CustomerApp() {
  const router = useRouter()
  const { status, user, wallet, init, logout, refresh } = useAuthStore()
  const sync = useSyncStore()
  const cart = useCartStore()

  const [tab, setTab] = useState<'home' | 'orders' | 'profile'>('home')
  const [products, setProducts] = useState<Product[]>([])
  const [variants, setVariants] = useState<Variant[]>([])
  const [zones, setZones] = useState<SyncRow[]>([])
  const [locations, setLocations] = useState<SyncRow[]>([])
  const [orders, setOrders] = useState<SyncRow[]>([])
  const [orderItems, setOrderItems] = useState<SyncRow[]>([])
  const [search, setSearch] = useState('')
  
  const [cartOpen, setCartOpen] = useState(false)
  const [checkout, setCheckout] = useState(false)
  const [payMethod, setPayMethod] = useState<'COD' | 'WALLET' | 'DUE'>('COD')
  const [locId, setLocId] = useState<string>('')
  const [zoneId, setZoneId] = useState<string>('')
  const [newLoc, setNewLoc] = useState({ label: '', address: '', lat: '23.7808', lng: '90.2794' })
  const [locForm, setLocForm] = useState(false)
  const [msg, setMsg] = useState<string | null>(null)

  const reload = useCallback(async () => {
    try {
      const db = getDb()
      const [p, v, z, l, o, oi] = await Promise.all([
        db.products.toArray(), db.product_variants.toArray(), db.zones.toArray(),
        db.customer_locations.toArray(), db.orders.toArray(), db.order_items.toArray(),
      ])
      setProducts(p.filter((x) => x.isActive !== false) as Product[])
      setVariants(v.filter((x) => x.isActive !== false) as Variant[])
      setZones(z)
      setLocations(l)
      setOrders([...o].sort((a, b) => String(b.createdAt ?? '').localeCompare(String(a.createdAt ?? ''))) as SyncRow[])
      setOrderItems(oi)
      if (!locId && l.length) setLocId(String(l[0].id))
      if (!zoneId && z.length) setZoneId(String(z[0].id))
    } catch { /* SSR নগণ্য */ }
  }, [locId, zoneId])

  useEffect(() => {
    void init()
    startSyncLoop()
    const t = setTimeout(() => { void reload(); void cart.load() }, 0)
    return () => clearTimeout(t)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    if (sync.status === 'idle' && sync.lastSyncAt) {
      const t = setTimeout(() => void reload(), 0)
      return () => clearTimeout(t)
    }
  }, [sync.status, sync.lastSyncAt, reload])

  useEffect(() => {
    if (status === 'guest') router.push('/login')
    if (status === 'authenticated') void refresh()
  }, [status, router, refresh])

  const { subtotal, savings, count } = cartTotals(cart.items)

  // ফিল্টার
  const q = search.trim().toLowerCase()
  const filtered = products.filter((p) => {
    if (p.isActive === false) return false
    if (!q) return true
    return (p.title ?? '').toLowerCase().includes(q) || (p.titleBn ?? '').includes(search.trim())
  })

  const variantsOf = (pid: string) => variants.filter((v) => v.productId === pid)

  const addToCart = async (p: Product, v: Variant) => {
    await cart.add({
      productId: String(p.id), variantId: String(v.id), productTitle: String(p.title ?? ''),
      unitName: String(v.unitName ?? 'পিস'), unitPrice: Number(v.price ?? 0), retailPrice: Number(p.retailPrice ?? 0), quantity: 1,
    })
    setMsg(`${p.title} কার্টে যোগ হয়েছে`)
    setTimeout(() => setMsg(null), 2000)
  }

  const placeOrder = async () => {
    if (!cart.items.length || !locId) return
    const idemKey = `order-${user?.id ?? 'g'}-${newId()}`
    const items = cart.items.map((i: CartItem) => ({ productId: i.productId, variantId: i.variantId, quantity: i.quantity }))
    await insertRemote('orders', {
      customerId: user?.id ?? '', idempotencyKey: idemKey, paymentMethod: payMethod,
      locationId: locId, zoneId: zoneId || undefined, items, status: 'PENDING', orderNo: 'local-pending',
      notes: null,
    })
    // PURCHASE ইন্টেন্ট
    for (const i of cart.items) void enqueueIntent('PURCHASE', i.productId, { total: subtotal, quantity: i.quantity })
    await cart.clear()
    setCheckout(false)
    setCartOpen(false)
    setMsg('অর্ডার গ্রহণ হয়েছে! অফলাইনে থাকলেও নেট এলেই সার্ভারে চলে যাবে।')
    void reload()
  }

  if (status === 'loading' || status === 'guest') {
    return <main className="flex flex-1 items-center justify-center p-8"><p className="animate-pulse text-neutral-500">রিজকো লোড হচ্ছে…</p></main>
  }

  return (
    <main className="mx-auto w-full max-w-3xl flex-1 pb-24">
      {/* হেডার */}
      <header className="sticky top-0 z-20 flex items-center justify-between border-b border-neutral-200 bg-white/95 px-4 py-3 backdrop-blur">
        <div className="flex items-center gap-2">
          <h1 className="text-xl font-bold text-teal-700">রিজকো</h1>
          <span className="hidden text-xs text-neutral-400 sm:inline">পাইকারি দামে ঘরে</span>
        </div>
        <div className="flex items-center gap-2">
          <SyncBadge />
          <button onClick={() => setCartOpen(true)} className="relative rounded-full bg-teal-600 px-3 py-1.5 text-sm font-medium text-white">
            কার্ট
            {count > 0 && <span className="absolute -right-1.5 -top-1.5 rounded-full bg-red-500 px-1.5 text-xs text-white">{count}</span>}
          </button>
        </div>
      </header>

      {msg && <p className="mx-4 mt-3 rounded-lg bg-teal-50 px-3 py-2 text-sm text-teal-800">{msg}</p>}

      {/* ট্যাব */}
      <nav className="flex gap-1 border-b border-neutral-200 bg-white px-4">
        {([['home', 'বাজার'], ['orders', 'আমার অর্ডার'], ['profile', 'প্রোফাইল']] as const).map(([k, lbl]) => (
          <button key={k} onClick={() => setTab(k)} className={`border-b-2 px-4 py-2.5 text-sm font-medium ${tab === k ? 'border-teal-600 text-teal-700' : 'border-transparent text-neutral-500'}`}>
            {lbl}{k === 'orders' && orders.length ? ` (${orders.length})` : ''}
          </button>
        ))}
      </nav>

      {/* ─── হোম ─── */}
      {tab === 'home' && (
        <section className="space-y-3 p-4">
          <div className="rounded-xl bg-gradient-to-r from-teal-600 to-emerald-500 p-4 text-white">
            <p className="text-sm font-semibold">আজকের পাইকারি দাম — সরাসরি ঘরে!</p>
            <p className="mt-1 text-xs opacity-90">মধ্যপাড়া নয়, পাইকারি গোডাউন থেকে। প্রতিটি অর্ডারে সাশ্রয় গোনা হয়।</p>
          </div>

          <input
            className={inputCls}
            placeholder="খুঁজুন… (যেমন: বাল্ব, তার, হাতুড়ি)"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter' && search.trim()) void enqueueIntent('SEARCH', undefined, { q: search.trim() }, search.trim()) }}
          />

          {products.length === 0 ? (
            <div className="rounded-xl border border-dashed border-neutral-300 p-8 text-center text-sm text-neutral-500">
              {sync.lastSyncAt ? 'কোনো পণ্য নেই' : 'পণ্য লোড হচ্ছে — সিঙ্ক সম্পন্ন হলে দেখা যাবে'}
              <button className={`${btnCls} ml-2`} onClick={() => void syncOnce()}>এখনই সিঙ্ক</button>
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              {filtered.map((p) => {
                const price = Number(p.currentPrice ?? 0)
                const retail = Number(p.retailPrice ?? 0)
                const save = Math.max(0, retail - price)
                const vs = variantsOf(String(p.id))
                return (
                  <article key={String(p.id)} className="rounded-xl border border-neutral-200 bg-white p-4 shadow-sm">
                    <h3 className="font-semibold">{String(p.title ?? '')}</h3>
                    {(p.trustBadges as string[] | undefined)?.length ? (
                      <div className="mt-1 flex flex-wrap gap-1">
                        {(p.trustBadges as string[]).map((b) => <span key={b} className="rounded bg-neutral-100 px-1.5 py-0.5 text-[10px] text-neutral-600">{b}</span>)}
                      </div>
                    ) : null}
                    <div className="mt-2 flex items-baseline gap-2">
                      <span className="text-lg font-bold text-teal-700">৳{price.toLocaleString('bn-BD')}</span>
                      {save > 0 && <span className="text-sm text-neutral-400 line-through">৳{retail.toLocaleString('bn-BD')}</span>}
                    </div>
                    {save > 0 && <p className="mt-0.5 text-xs font-medium text-green-700">আপনি সাশ্রয় করছেন ৳{save.toLocaleString('bn-BD')} প্রতি {vs[0]?.unitName ?? 'পিস'}</p>}

                    <div className="mt-3 space-y-1.5">
                      {vs.map((v) => (
                        <div key={String(v.id)} className="flex items-center justify-between rounded-lg bg-neutral-50 px-2.5 py-1.5">
                          <span className="text-xs">{String(v.unitName ?? '')} — ৳{Number(v.price ?? 0).toLocaleString('bn-BD')}</span>
                          <button className="rounded bg-teal-600 px-2.5 py-1 text-xs font-medium text-white" onClick={() => void addToCart(p, v)}>যোগ করুন</button>
                        </div>
                      ))}
                    </div>
                  </article>
                )
              })}
            </div>
          )}
        </section>
      )}

      {/* ─── অর্ডার ─── */}
      {tab === 'orders' && (
        <section className="space-y-3 p-4">
          {orders.length === 0 && <p className="rounded-xl border border-dashed border-neutral-300 p-8 text-center text-sm text-neutral-500">এখনো কোনো অর্ডার নেই</p>}
          {orders.map((o) => {
            const st = String(o.status ?? 'PENDING')
            const items = orderItems.filter((oi) => oi.orderId === o.id)
            const active = !['DELIVERED', 'CANCELLED', 'RETURNED'].includes(st)
            return (
              <article key={String(o.id)} className="rounded-xl border border-neutral-200 bg-white p-4 shadow-sm">
                <div className="flex items-center justify-between">
                  <div>
                    <p className="text-sm font-semibold">{String(o.orderNo)}</p>
                    <p className="text-xs text-neutral-500">{String(o.createdAt ?? '').slice(0, 10)} · সাশ্রয় ৳{Number(o.savingsAmount ?? 0).toLocaleString('bn-BD')}</p>
                  </div>
                  <span className={`rounded-full px-2.5 py-1 text-xs font-medium ${STATUS_CLS[st] ?? 'bg-neutral-100 text-neutral-600'}`}>{STATUS_BN[st] ?? st}</span>
                </div>
                <ul className="mt-2 space-y-0.5 text-sm text-neutral-700">
                  {items.map((oi) => (
                    <li key={String(oi.id)}>• {String(oi.productNameSnapshot)} × {String(oi.quantity)} {String(oi.unitName)} — ৳{Number(oi.lineTotal).toLocaleString('bn-BD')}</li>
                  ))}
                </ul>
                <div className="mt-2 flex items-center justify-between border-t border-neutral-100 pt-2">
                  <span className="text-sm font-semibold">মোট: ৳{Number(o.total ?? 0).toLocaleString('bn-BD')} <span className="text-xs font-normal text-neutral-400">({String(o.paymentMethod)})</span></span>
                  {active && typeof o.deliveryOtp === 'string' && (
                    <span className="rounded bg-teal-50 px-2 py-1 text-xs text-teal-700">ডেলিভারি OTP: <b className="tracking-widest">{String(o.deliveryOtp)}</b></span>
                  )}
                </div>
              </article>
            )
          })}
        </section>
      )}

      {/* ─── প্রোফাইল ─── */}
      {tab === 'profile' && (
        <section className="space-y-4 p-4">
          <div className="rounded-xl border border-neutral-200 bg-white p-4 shadow-sm">
            <p className="font-semibold">{user?.name} <span className="ml-1 rounded bg-teal-100 px-1.5 py-0.5 text-xs text-teal-700">কাস্টমার</span></p>
            <p className="text-sm text-neutral-500">{user?.phone}</p>
            <div className="mt-3 grid grid-cols-3 gap-2 text-center">
              <div className="rounded-lg bg-teal-50 p-2"><p className="text-xs text-neutral-500">ওয়ালেট</p><p className="font-bold text-teal-700">৳{Number(wallet?.balance ?? 0).toLocaleString('bn-BD')}</p></div>
              <div className="rounded-lg bg-green-50 p-2"><p className="text-xs text-neutral-500">মোট সাশ্রয়</p><p className="font-bold text-green-700">৳{Number(user?.totalSaved ?? 0).toLocaleString('bn-BD')}</p></div>
              <div className="rounded-lg bg-amber-50 p-2"><p className="text-xs text-neutral-500">বাকি খাতা</p><p className="font-bold text-amber-700">৳{Number(user?.dueBalance ?? 0).toLocaleString('bn-BD')}</p></div>
            </div>
          </div>

          <div className="rounded-xl border border-neutral-200 bg-white p-4 shadow-sm">
            <p className="text-sm font-semibold">রেফার করুন — দুজনেই ৳৫০ পান</p>
            <p className="mt-1 text-xs text-neutral-500">আপনার কোড:</p>
            <div className="mt-1 flex items-center gap-2">
              <code className="rounded bg-neutral-100 px-3 py-1.5 font-mono text-sm">{user?.referralCode}</code>
              <button
                className={btnGhostCls}
                onClick={() => {
                  void navigator.clipboard.writeText(`${window.location.origin}/login?ref=${user?.referralCode}`)
                  setMsg('রেফারেল লিংক কপি হয়েছে!')
                  setTimeout(() => setMsg(null), 2000)
                }}
              >লিংক কপি</button>
            </div>
          </div>

          <button onClick={() => void logout()} className="w-full rounded-lg border border-red-200 bg-white py-2.5 text-sm font-semibold text-red-600">লগআউট</button>
        </section>
      )}

      {/* ─── কার্ট ড্রয়ার ─── */}
      {cartOpen && (
        <div className="fixed inset-0 z-30 flex justify-end bg-black/40" onClick={() => setCartOpen(false)}>
          <aside className="flex w-full max-w-sm flex-col bg-white p-4" onClick={(e) => e.stopPropagation()}>
            <div className="mb-3 flex items-center justify-between">
              <h2 className="font-bold">কার্ট ({count})</h2>
              <button onClick={() => setCartOpen(false)} className="text-neutral-400">✕</button>
            </div>
            <div className="flex-1 space-y-2 overflow-y-auto">
              {cart.items.length === 0 && <p className="py-8 text-center text-sm text-neutral-400">কার্ট খালি</p>}
              {cart.items.map((i) => (
                <div key={i.id} className="flex items-center justify-between rounded-lg border border-neutral-200 p-2.5">
                  <div>
                    <p className="text-sm font-medium">{i.productTitle}</p>
                    <p className="text-xs text-neutral-500">{i.unitName} · ৳{i.unitPrice.toLocaleString('bn-BD')}</p>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button className="h-7 w-7 rounded bg-neutral-100" onClick={() => void cart.setQty(i.id, i.quantity - 1)}>−</button>
                    <span className="w-6 text-center text-sm">{i.quantity}</span>
                    <button className="h-7 w-7 rounded bg-neutral-100" onClick={() => void cart.setQty(i.id, i.quantity + 1)}>+</button>
                  </div>
                </div>
              ))}
            </div>
            <div className="border-t border-neutral-200 pt-3">
              <div className="mb-2 flex justify-between text-sm"><span>সাবটোটাল</span><b>৳{subtotal.toLocaleString('bn-BD')}</b></div>
              <div className="mb-3 flex justify-between text-sm text-green-700"><span>আপনার সাশ্রয় (বাজার দামের তুলনায়)</span><b>৳{savings.toLocaleString('bn-BD')}</b></div>
              <button className={`${btnCls} w-full`} disabled={!cart.items.length} onClick={() => setCheckout(true)}>চেকআউট →</button>
            </div>
          </aside>
        </div>
      )}

      {/* ─── চেকআউট মডাল ─── */}
      {checkout && (
        <div className="fixed inset-0 z-40 flex items-center justify-center bg-black/40 p-4" onClick={() => setCheckout(false)}>
          <div className="w-full max-w-sm rounded-xl bg-white p-5" onClick={(e) => e.stopPropagation()}>
            <h2 className="mb-3 font-bold">চেকআউট</h2>

            <label className="mb-1 block text-xs font-medium text-neutral-600">ডেলিভারি লোকেশন</label>
            <select className={inputCls} value={locId} onChange={(e) => setLocId(e.target.value)}>
              {locations.length === 0 && <option value="">লোকেশন নেই — নিচে যোগ করুন</option>}
              {locations.map((l) => <option key={String(l.id)} value={String(l.id)}>{String(l.label)} — {String(l.address ?? '')}</option>)}
            </select>
            {!locForm ? (
              <button className="mt-1 text-xs text-teal-700 underline" onClick={() => setLocForm(true)}>+ নতুন লোকেশন</button>
            ) : (
              <div className="mt-2 space-y-1.5 rounded-lg bg-neutral-50 p-2.5">
                <input className={inputCls} placeholder="লেবেল (বাড়ি/দোকান)" value={newLoc.label} onChange={(e) => setNewLoc({ ...newLoc, label: e.target.value })} />
                <input className={inputCls} placeholder="ঠিকানা" value={newLoc.address} onChange={(e) => setNewLoc({ ...newLoc, address: e.target.value })} />
                <div className="flex gap-2">
                  <input className={inputCls} value={newLoc.lat} onChange={(e) => setNewLoc({ ...newLoc, lat: e.target.value })} />
                  <input className={inputCls} value={newLoc.lng} onChange={(e) => setNewLoc({ ...newLoc, lng: e.target.value })} />
                </div>
                <button
                  className={`${btnCls} w-full`}
                  onClick={async () => {
                    const row = await insertRemote('customer_locations', {
                      customerId: user?.id ?? '', label: newLoc.label || 'লোকেশন', address: newLoc.address,
                      lat: Number(newLoc.lat), lng: Number(newLoc.lng), isDefault: locations.length === 0, isVerified: false,
                    })
                    setLocId(String(row.id))
                    setLocForm(false)
                    void reload()
                  }}
                >লোকেশন সেভ করুন</button>
                <button className="text-xs text-red-500 underline" onClick={() => setLocForm(false)}>বাতিল</button>
              </div>
            )}

            <label className="mb-1 mt-3 block text-xs font-medium text-neutral-600">জোন (ডেলিভারি চার্জ)</label>
            <select className={inputCls} value={zoneId} onChange={(e) => setZoneId(e.target.value)}>
              {zones.map((z) => <option key={String(z.id)} value={String(z.id)}>{String(z.name)} — চার্জ ৳{Number(z.deliveryCharge).toLocaleString('bn-BD')}{Number(z.freeDeliveryThreshold) > 0 ? ` · ৳${Number(z.freeDeliveryThreshold).toLocaleString('bn-BD')}+ এ ফ্রি` : ''}</option>)}
            </select>

            <label className="mb-1 mt-3 block text-xs font-medium text-neutral-600">পেমেন্ট</label>
            <div className="grid grid-cols-3 gap-1.5">
              {([['COD', 'ক্যাশ ডেলিভারি'], ['WALLET', `ওয়ালেট (৳${Number(wallet?.balance ?? 0)})`], ['DUE', 'বাকি খাতা']] as const).map(([m, lbl]) => (
                <button key={m} onClick={() => setPayMethod(m)} className={`rounded-lg border px-2 py-2 text-xs font-medium ${payMethod === m ? 'border-teal-600 bg-teal-50 text-teal-700' : 'border-neutral-200 text-neutral-600'}`}>{lbl}</button>
              ))}
            </div>

            <div className="mt-4 rounded-lg bg-neutral-50 p-3 text-sm">
              <div className="flex justify-between"><span>সাবটোটাল</span><b>৳{subtotal.toLocaleString('bn-BD')}</b></div>
              <div className="flex justify-between text-green-700"><span>সাশ্রয়</span><b>৳{savings.toLocaleString('bn-BD')}</b></div>
            </div>

            <p className="mt-2 text-[11px] text-neutral-400">চূড়ান্ত দাম সার্ভার যাচাই করবে (অফলাইনে দেওয়া অর্ডারও পরে সিঙ্ক হবে)। ডেলিভারির সময় OTP দেখান।</p>

            <button className={`${btnCls} mt-3 w-full`} disabled={!cart.items.length || !locId} onClick={() => void placeOrder()}>
              অর্ডার নিশ্চিত করুন — ৳{subtotal.toLocaleString('bn-BD')}
            </button>
          </div>
        </div>
      )}

      {/* বটম ন্যাভ */}
      <nav className="fixed bottom-0 z-20 flex w-full max-w-3xl border-t border-neutral-200 bg-white">
        {([['home', 'বাজার'], ['orders', 'অর্ডার'], ['profile', 'প্রোফাইল']] as const).map(([k, lbl]) => (
          <button key={k} onClick={() => setTab(k)} className={`flex-1 py-3 text-center text-xs font-medium ${tab === k ? 'text-teal-700' : 'text-neutral-400'}`}>
            {lbl}
          </button>
        ))}
      </nav>
    </main>
  )
}

const btnGhostCls = 'rounded-lg border border-neutral-300 bg-white px-3 py-1.5 text-xs font-medium text-neutral-700 hover:bg-neutral-100'

async function syncOnce(): Promise<void> {
  const { runSync } = await import('@/lib/sync/client')
  await runSync()
}
