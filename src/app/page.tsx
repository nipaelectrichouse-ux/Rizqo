'use client'

/**
 * রিজকো — কাস্টমার অ্যাপ (Phase 7 §৪ + শপ-গ্রিড UI)
 * অফলাইন-ফার্স্ট: সব ডাটা Dexie থেকে — নেটওয়ার্ক থাকুক বা না থাকুক।
 *
 * হোম = দোকানের মতো: ব্যানার ক্যারোসেল → ক্যাটাগরি চিপ → ২/৩-কলাম প্রোডাক্ট গ্রিড
 * (ছবি, ছাড় ব্যাজ, বাজার-দাম কাটা) → ট্যাপে প্রোডাক্ট বিস্তারিত (ভ্যারিয়েন্ট,
 * দাম-ইতিহাস, "দাম কমলে জানান")। মানসিকতা (§৪.১): প্রতিটি প্রোডাক্টে
 * "বাজারে ৳X — আমাদের ৳Y → সাশ্রয় ৳Z"; কখনো দাম-বৃদ্ধির ভীতি নয়।
 *
 * এখানে আছে: Notification Center (ঘণ্টা), অর্ডার টাইমলাইন, সাশ্রয়ের ইতিহাস,
 * বাকি খাতা, ওয়ালেট লেনদেন, প্রাইস-ওয়াচ, প্রথম-অর্ডার সিকিউরিটি-ভেরিফিকেশন।
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import Link from 'next/link'
import { useAuthStore } from '@/stores/auth'
import { useCartStore, cartTotals, type CartItem } from '@/stores/cart'
import { useSyncStore } from '@/stores/sync'
import { getDb, getMeta, setMeta, type SyncRow } from '@/lib/db'
import { startSyncLoop } from '@/lib/sync/client'
import { insertRemote } from '@/lib/sync/outbox'
import { ApiError } from '@/lib/api-client'
import { enqueueIntent } from '@/lib/sync/intent'
import { SyncBadge } from '@/components/sync-badge'
import { apiFetch } from '@/lib/api-client'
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
const TXN_BN: Record<string, string> = {
  WELCOME_GIFT: 'স্বাগত উপহার', REFERRAL_BONUS: 'রেফারেল বোনাস', SAVINGS_REWARD: 'সাশ্রয় পুরস্কার',
  ORDER_PAYMENT: 'অর্ডার পেমেন্ট', REFUND: 'রিফান্ড', ADJUSTMENT: 'সমন্বয়',
}
const CAT_COLORS = ['from-teal-500 to-emerald-400', 'from-amber-500 to-orange-400', 'from-rose-500 to-pink-400', 'from-indigo-500 to-blue-400', 'from-violet-500 to-purple-400', 'from-sky-500 to-cyan-400', 'from-orange-500 to-red-400', 'from-emerald-500 to-green-400']

const SEC_QUESTIONS = [
  'আপনার প্রথম স্কুলের নাম?',
  'শৈশবের প্রিয় খেলা কী ছিল?',
  'মায়ের জন্ম এলাকার নাম?',
  'প্রথম মোবাইলের মডেল?',
  'প্রিয় শিক্ষকের নাম?',
]

const inputCls = 'w-full rounded-lg border border-neutral-300 bg-white px-3 py-2 text-sm outline-none focus:border-teal-500'
const btnCls = 'rounded-lg bg-teal-600 px-4 py-2 text-sm font-semibold text-white hover:bg-teal-700 disabled:opacity-50'
const btnGhost = 'rounded-lg border border-neutral-300 bg-white px-3 py-1.5 text-xs font-medium text-neutral-700 hover:bg-neutral-100'

interface Variant extends SyncRow { sku?: string; unitName?: string; price?: string; productId?: string; isActive?: boolean }
interface Product extends SyncRow {
  title?: string; titleBn?: string; slug?: string; categoryId?: string
  retailPrice?: string; currentPrice?: string; description?: string; trustBadges?: string[]
  imagesJson?: string[] | string; isActive?: boolean
}
interface CategoryRow extends SyncRow { name?: string; nameBn?: string; slug?: string; iconUrl?: string; isActive?: boolean; sortOrder?: number }
interface BannerRow extends SyncRow { title?: string; image?: string; deepLink?: string; isActive?: boolean; startsAt?: string; endsAt?: string }
interface OfferRow extends SyncRow { title?: string; titleBn?: string; type?: string; value?: string; isActive?: boolean; startsAt?: string; endsAt?: string }
interface TimelineRow extends SyncRow { orderId?: string; fromStatus?: string | null; toStatus?: string; actorRole?: string; note?: string }
interface SavingsRow extends SyncRow { orderId?: string; amount?: string; percentage?: string; createdAt?: string }
interface DueRow extends SyncRow { orderId?: string; amount?: string; paidAmount?: string; status?: string; dueDate?: string; settledAt?: string }
interface WalletTxnRow extends SyncRow { type?: string; status?: string; amount?: string; orderId?: string; note?: string }
interface NotifRow extends SyncRow { title?: string; body?: string; imageUrl?: string; deepLink?: string; priority?: string; status?: string; sentAt?: string }
interface WatchRow extends SyncRow { productId?: string; notifyOnDrop?: boolean; isActive?: boolean }
interface PriceHistRow extends SyncRow { productId?: string; previousPrice?: string; price?: string; reason?: string; changedAt?: string }

const taka = (n: unknown): string => `৳${Number(n ?? 0).toLocaleString('bn-BD')}`
function bnTime(iso: unknown): string {
  const t = Date.parse(String(iso ?? ''))
  if (Number.isNaN(t)) return ''
  const diff = Date.now() - t
  const m = Math.floor(diff / 60_000)
  if (m < 1) return 'এইমাত্র'
  if (m < 60) return `${m.toLocaleString('bn-BD')} মিনিট আগে`
  const h = Math.floor(m / 60)
  if (h < 24) return `${h.toLocaleString('bn-BD')} ঘণ্টা আগে`
  return new Date(t).toLocaleDateString('bn-BD', { day: 'numeric', month: 'short' })
}
function firstImage(p: Product): string | null {
  const raw = p.imagesJson
  if (Array.isArray(raw) && raw.length) return String(raw[0])
  if (typeof raw === 'string' && raw.startsWith('[')) {
    try { const arr = JSON.parse(raw); if (Array.isArray(arr) && arr.length) return String(arr[0]) } catch { /* উপেক্ষা */ }
  }
  return null
}

export default function CustomerApp() {
  const router = useRouter()
  const { status, user, wallet, init, logout, refresh } = useAuthStore()
  const sync = useSyncStore()
  const cart = useCartStore()

  const [tab, setTab] = useState<'home' | 'orders' | 'profile'>('home')
  const [products, setProducts] = useState<Product[]>([])
  const [variants, setVariants] = useState<Variant[]>([])
  const [categories, setCategories] = useState<CategoryRow[]>([])
  const [banners, setBanners] = useState<BannerRow[]>([])
  const [offers, setOffers] = useState<OfferRow[]>([])
  const [zones, setZones] = useState<SyncRow[]>([])
  const [locations, setLocations] = useState<SyncRow[]>([])
  const [orders, setOrders] = useState<SyncRow[]>([])
  const [orderItems, setOrderItems] = useState<SyncRow[]>([])
  const [timelines, setTimelines] = useState<TimelineRow[]>([])
  const [savingsLogs, setSavingsLogs] = useState<SavingsRow[]>([])
  const [dueEntries, setDueEntries] = useState<DueRow[]>([])
  const [walletTxns, setWalletTxns] = useState<WalletTxnRow[]>([])
  const [notifs, setNotifs] = useState<NotifRow[]>([])
  const [watches, setWatches] = useState<WatchRow[]>([])
  const [priceHists, setPriceHists] = useState<PriceHistRow[]>([])
  const [lastRead, setLastRead] = useState<number>(0)
  const [nowTick, setNowTick] = useState<number>(0)

  const [search, setSearch] = useState('')
  const [activeCat, setActiveCat] = useState<string>('all')
  const [bannerIdx, setBannerIdx] = useState(0)

  const [cartOpen, setCartOpen] = useState(false)
  const [checkout, setCheckout] = useState(false)
  const [notifOpen, setNotifOpen] = useState(false)
  const [detail, setDetail] = useState<Product | null>(null)
  const [expanded, setExpanded] = useState<string | null>(null)
  const [payMethod, setPayMethod] = useState<'COD' | 'WALLET' | 'DUE'>('COD')
  const [locId, setLocId] = useState<string>('')
  const [zoneId, setZoneId] = useState<string>('')
  const [newLoc, setNewLoc] = useState({ label: '', address: '', lat: '23.7808', lng: '90.2794' })
  const [locForm, setLocForm] = useState(false)
  const [couponInput, setCouponInput] = useState('')
  const [couponInfo, setCouponInfo] = useState<{ code: string; discount: number; freeDelivery: boolean; message: string; valid: boolean } | null>(null)
  const [msg, setMsg] = useState<string | null>(null)

  // প্রথম-অর্ডার ভেরিফিকেশন (সিকিউরিটি প্রশ্ন)
  const [secQs, setSecQs] = useState<{ id: string; question: string }[]>([])
  const [secAnswer, setSecAnswer] = useState('')
  // প্রোফাইল — সিকিউরিটি প্রশ্ন সেট আপ
  const [sqForm, setSqForm] = useState({ question: SEC_QUESTIONS[0], answer: '' })
  const [sqSaved, setSqSaved] = useState(false)
  const bannerTimer = useRef<ReturnType<typeof setInterval> | null>(null)

  const reload = useCallback(async () => {
    try {
      setNowTick(Date.now())
      const db = getDb()
      const [p, v, c, b, of, z, l, o, oi, tl, sl, de, wt, nt, pw, phist] = await Promise.all([
        db.products.toArray(), db.product_variants.toArray(), db.categories.toArray(),
        db.banners.toArray(), db.offers.toArray(), db.zones.toArray(), db.customer_locations.toArray(),
        db.orders.toArray(), db.order_items.toArray(), db.order_timelines.toArray(),
        db.savings_logs.toArray(), db.due_ledgers.toArray(), db.wallet_txns.toArray(),
        db.notifications.toArray(), db.price_watches.toArray(), db.price_history.toArray(),
      ])
      setProducts(p.filter((x) => x.isActive !== false) as Product[])
      setVariants(v.filter((x) => x.isActive !== false) as Variant[])
      setCategories(c.filter((x) => x.isActive !== false).sort((a, b) => Number(a.sortOrder ?? 0) - Number(b.sortOrder ?? 0)) as CategoryRow[])
      setBanners(b.filter((x) => x.isActive !== false) as BannerRow[])
      setOffers(of.filter((x) => x.isActive !== false) as OfferRow[])
      setZones(z)
      setLocations(l)
      setOrders([...o].sort((a, b) => String(b.createdAt ?? '').localeCompare(String(a.createdAt ?? ''))) as SyncRow[])
      setOrderItems(oi)
      setTimelines(tl)
      setSavingsLogs([...(sl as SavingsRow[])].sort((a, b) => String(b.createdAt ?? '').localeCompare(String(a.createdAt ?? ''))))
      setDueEntries(de as DueRow[])
      setWalletTxns([...(wt as WalletTxnRow[])].sort((a, b) => String(b.createdAt ?? '').localeCompare(String(a.createdAt ?? ''))))
      setNotifs([...(nt as NotifRow[])].sort((a, b) => String(b.updatedAt ?? '').localeCompare(String(a.updatedAt ?? ''))))
      setWatches(pw.filter((x) => x.isActive !== false) as WatchRow[])
      setPriceHists([...(phist as PriceHistRow[])].sort((a, b) => String(b.changedAt ?? '').localeCompare(String(a.changedAt ?? ''))))
      if (!locId && l.length) setLocId(String(l[0].id))
      if (!zoneId && z.length) setZoneId(String(z[0].id))
    } catch { /* SSR নগণ্য */ }
  }, [locId, zoneId])

  useEffect(() => {
    void init()
    void getMeta<number>('notif_last_read').then((v) => setLastRead(v ?? 0))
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

  // ব্যানার অটো-রোটেট (৪ সেকেন্ড)
  useEffect(() => {
    if (banners.length > 1) {
      bannerTimer.current = setInterval(() => setBannerIdx((i) => (i + 1) % banners.length), 4000)
      return () => { if (bannerTimer.current) clearInterval(bannerTimer.current) }
    }
  }, [banners.length])

  const { subtotal, savings, count } = cartTotals(cart.items)

  // চেকআউট প্রিভিউ — জোনের ডেলিভারি চার্জ + কুপন ছাড় (চূড়ান্ত হিসাব সার্ভার করবে)
  const selZone = zones.find((z) => String(z.id) === zoneId)
  const deliveryPreview = selZone
    ? (Number(selZone.freeDeliveryThreshold) > 0 && subtotal >= Number(selZone.freeDeliveryThreshold) ? 0 : Number(selZone.deliveryCharge))
    : 0
  const couponDiscount = couponInfo?.valid ? (couponInfo.freeDelivery ? 0 : Math.min(couponInfo.discount, subtotal)) : 0
  const deliveryFinal = couponInfo?.valid && couponInfo.freeDelivery ? 0 : deliveryPreview
  const grandTotal = Math.max(subtotal + deliveryFinal - couponDiscount, 0)

  // ─── ফিল্টার + ক্যাটাগরি ──────────────────────────────────────────────────────
  const q = search.trim().toLowerCase()
  const filtered = useMemo(() => products.filter((p) => {
    if (p.isActive === false) return false
    if (activeCat !== 'all' && p.categoryId !== activeCat) return false
    if (!q) return true
    return (p.title ?? '').toLowerCase().includes(q) || (p.titleBn ?? '').includes(search.trim())
  }), [products, activeCat, q, search])

  const activeBanners = useMemo(() => banners.filter((b) => {
    const now = nowTick || Number.MAX_SAFE_INTEGER // প্রথম রেন্ডারে সব দেখায় — সিঙ্কের পরেই উইন্ডো-ফিল্টার
    if (b.startsAt && Date.parse(b.startsAt) > now) return false
    if (b.endsAt && Date.parse(b.endsAt) < now) return false
    return true
  }), [banners, nowTick])

  const activeOffers = useMemo(() => offers.filter((o) => {
    const now = nowTick || Number.MAX_SAFE_INTEGER
    if (o.startsAt && Date.parse(o.startsAt) > now) return false
    if (o.endsAt && Date.parse(o.endsAt) < now) return false
    return true
  }), [offers, nowTick])

  const catOf = (cid: unknown): CategoryRow | undefined => categories.find((c) => String(c.id) === String(cid))
  const catColor = (cid: unknown): string => {
    const idx = categories.findIndex((c) => String(c.id) === String(cid))
    return CAT_COLORS[(idx < 0 ? 0 : idx) % CAT_COLORS.length]
  }
  const variantsOf = (pid: string): Variant[] => variants.filter((v) => v.productId === pid)
  const priceHistoryOf = (pid: string): PriceHistRow[] =>
    priceHists.filter((h) => String(h.productId) === String(pid))
  const timelineOf = (oid: unknown): TimelineRow[] =>
    timelines.filter((t) => String(t.orderId) === String(oid)).sort((a, b) => String(a.createdAt ?? '').localeCompare(String(b.createdAt ?? '')))
  const unreadCount = notifs.filter((n) => Date.parse(String(n.updatedAt ?? '')) > lastRead).length

  const toast = (m: string): void => { setMsg(m); setTimeout(() => setMsg(null), 2200) }

  const addToCart = async (p: Product, v: Variant | null): Promise<void> => {
    const unitPrice = Number(v?.price ?? p.currentPrice ?? 0)
    await cart.add({
      productId: String(p.id), variantId: String(v?.id ?? p.id), productTitle: String(p.title ?? ''),
      unitName: String(v?.unitName ?? 'পিস'), unitPrice, retailPrice: Number(p.retailPrice ?? 0), quantity: 1,
    })
    void enqueueIntent('ADD_TO_CART', String(p.id))
    toast(`${p.title} কার্টে যোগ হয়েছে`)
  }

  const openDetail = (p: Product): void => {
    setDetail(p)
    void enqueueIntent('VIEW', String(p.id))
  }

  const markNotifsRead = async (): Promise<void> => {
    const now = Date.now()
    await setMeta('notif_last_read', now)
    setLastRead(now)
  }

  const toggleWatch = async (p: Product): Promise<void> => {
    const existing = watches.find((w) => String(w.productId) === String(p.id))
    if (existing) {
      await insertRemote('price_watches', { ...existing, userId: user?.id ?? '', productId: String(p.id), isActive: false })
      toast('দাম-জানানো বন্ধ করা হয়েছে')
    } else {
      await insertRemote('price_watches', { userId: user?.id ?? '', productId: String(p.id), notifyOnDrop: true, isActive: true })
      void enqueueIntent('PRICE_WATCH', String(p.id))
      toast('দাম কমলে আপনাকে জানানো হবে')
    }
    void reload()
  }

  const saveSecurityQuestions = async (): Promise<void> => {
    if (!sqForm.answer.trim()) { toast('উত্তর লিখুন'); return }
    try {
      await apiFetch('/api/auth/security-questions', { body: { questions: [{ question: sqForm.question, answer: sqForm.answer.trim() }] } })
      setSqSaved(true)
      toast('সিকিউরিটি প্রশ্ন সেট হয়েছে — প্রথম অর্ডারে এই উত্তরই লাগবে')
    } catch { toast('সেভ ব্যর্থ — নেট চেক করুন') }
  }

  const placeOrder = async (): Promise<void> => {
    if (!cart.items.length || !locId) return
    const needVerify = user ? !user.isVerified : false
    const idemKey = `order-${user?.id ?? 'g'}-${newId()}`
    const items = cart.items.map((i: CartItem) => ({ productId: i.productId, variantId: i.variantId, quantity: i.quantity }))
    await insertRemote('orders', {
      customerId: user?.id ?? '', idempotencyKey: idemKey, paymentMethod: payMethod,
      locationId: locId, zoneId: zoneId || undefined, items, status: 'PENDING', orderNo: 'local-pending',
      notes: null,
      ...(couponInfo?.valid && couponInfo.code ? { couponCode: couponInfo.code } : {}),
      ...(needVerify && secAnswer.trim() ? { securityAnswer: secAnswer.trim() } : {}),
    })
    for (const i of cart.items) void enqueueIntent('PURCHASE', i.productId, { total: subtotal, quantity: i.quantity })
    await cart.clear()
    setCheckout(false)
    setCartOpen(false)
    setSecAnswer('')
    setCouponInput('')
    setCouponInfo(null)
    toast(needVerify ? 'অর্ডার গ্রহণ! ভেরিফিকেশন সঠিক হলে নিশ্চিত হবে।' : 'অর্ডার গ্রহণ হয়েছে! অফলাইনে থাকলেও নেট এলেই সার্ভারে চলে যাবে।')
    void reload()
  }

  /** কুপন প্রিভিউ — সার্ভারে যাচাই, ছাড় কত হবে সেটা দেখায় */
  const applyCoupon = async (): Promise<void> => {
    if (!couponInput.trim()) return
    try {
      const res = await apiFetch<{ valid: boolean; message: string; discount: number; freeDelivery: boolean; code: string }>('/api/coupons/validate', { body: { code: couponInput.trim(), subtotal } })
      setCouponInfo(res.valid
        ? { code: res.code, discount: res.discount, freeDelivery: res.freeDelivery, message: res.message, valid: true }
        : { code: '', discount: 0, freeDelivery: false, message: res.message, valid: false })
    } catch (e) {
      setCouponInfo({ code: '', discount: 0, freeDelivery: false, message: e instanceof ApiError ? e.message : 'কুপন যাচাই ব্যর্থ — নেট চেক করুন', valid: false })
    }
  }

  // চেকআউট খুললে ভেরিফিকেশন প্রশ্ন আনা (অযাচাইকৃত কাস্টমার)
  const openCheckout = async (): Promise<void> => {
    setCheckout(true)
    if (user && !user.isVerified) {
      try {
        const res = await apiFetch<{ questions: { id: string; question: string }[] }>(`/api/auth/security-questions?phone=${encodeURIComponent(user.phone)}`, { auth: true, timeoutMs: 6000 })
        setSecQs(res.questions ?? [])
      } catch { setSecQs([]) }
    }
  }

  if (status === 'loading' || status === 'guest') {
    return <main className="flex flex-1 items-center justify-center p-8"><p className="animate-pulse text-neutral-500">রিজকো লোড হচ্ছে…</p></main>
  }

  return (
    <main className="mx-auto w-full max-w-3xl flex-1 pb-24">
      {/* হেডার */}
      <header className="sticky top-0 z-20 flex items-center justify-between border-b border-neutral-200 bg-white/95 px-4 py-2.5 backdrop-blur">
        <div className="flex items-center gap-2">
          <h1 className="text-xl font-bold text-teal-700">রিজকো</h1>
          <span className="hidden text-xs text-neutral-400 sm:inline">পাইকারি দামে ঘরে</span>
        </div>
        <div className="flex items-center gap-2">
          <SyncBadge />
          <button
            onClick={() => { setNotifOpen(true); void markNotifsRead() }}
            className="relative rounded-full border border-neutral-200 p-2 text-neutral-600 hover:bg-neutral-50"
            aria-label="নোটিফিকেশন"
          >
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9" /><path d="M13.73 21a2 2 0 0 1-3.46 0" /></svg>
            {unreadCount > 0 && <span className="absolute -right-1 -top-1 rounded-full bg-red-500 px-1.5 text-[10px] font-bold text-white">{unreadCount}</span>}
          </button>
          <button onClick={() => setCartOpen(true)} className="relative rounded-full bg-teal-600 px-3.5 py-1.5 text-sm font-medium text-white">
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

      {/* ═══ হোম — শপ গ্রিড ═══ */}
      {tab === 'home' && (
        <section className="space-y-3 p-4">
          {/* ব্যানার ক্যারোসেল */}
          {activeBanners.length > 0 ? (
            <div className="relative overflow-hidden rounded-xl">
              <div
                className="flex aspect-[21/8] transition-transform duration-500 ease-out"
                style={{ transform: `translateX(-${bannerIdx * 100}%)` }}
              >
                {activeBanners.map((b) => (
                  <div key={String(b.id)} className="flex w-full flex-none items-center justify-center bg-gradient-to-r from-teal-600 to-emerald-500">
                    {b.image ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={String(b.image)} alt={String(b.title ?? '')} className="h-full w-full object-cover" />
                    ) : (
                      <div className="px-6 text-center text-white">
                        <p className="text-lg font-bold">{String(b.title ?? '')}</p>
                        <p className="mt-1 text-xs opacity-90">পাইকারি গোডাউন থেকে সরাসরি ঘরে</p>
                      </div>
                    )}
                  </div>
                ))}
              </div>
              {activeBanners.length > 1 && (
                <div className="absolute bottom-2 left-1/2 flex -translate-x-1/2 gap-1.5">
                  {activeBanners.map((_, i) => (
                    <button key={i} onClick={() => setBannerIdx(i)} className={`h-1.5 rounded-full transition-all ${i === bannerIdx ? 'w-4 bg-white' : 'w-1.5 bg-white/50'}`} aria-label={`ব্যানার ${i + 1}`} />
                  ))}
                </div>
              )}
            </div>
          ) : (
            <div className="rounded-xl bg-gradient-to-r from-teal-600 to-emerald-500 p-4 text-white">
              <p className="text-sm font-semibold">আজকের পাইকারি দাম — সরাসরি ঘরে!</p>
              <p className="mt-1 text-xs opacity-90">মধ্যপাড়া নয়, পাইকারি গোডাউন থেকে। প্রতিটি অর্ডারে সাশ্রয় গোনা হয়।</p>
            </div>
          )}

          {/* অফার স্ট্রিপ */}
          {activeOffers.length > 0 && (
            <div className="flex gap-2 overflow-x-auto pb-1">
              {activeOffers.map((o) => (
                <div key={String(o.id)} className="flex-none rounded-full border border-amber-200 bg-amber-50 px-3 py-1.5 text-xs font-medium text-amber-800">
                  {String(o.titleBn ?? o.title ?? 'অফার')}
                  {o.value ? ` — ${String(o.value)}` : ''}
                </div>
              ))}
            </div>
          )}

          <input
            className={inputCls}
            placeholder="খুঁজুন… (যেমন: বাল্ব, তার, হাতুড়ি)"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter' && search.trim()) void enqueueIntent('SEARCH', undefined, { q: search.trim() }, search.trim()) }}
          />

          {/* ক্যাটাগরি চিপ */}
          {categories.length > 0 && (
            <div className="flex gap-1.5 overflow-x-auto pb-1">
              <button
                onClick={() => setActiveCat('all')}
                className={`flex-none rounded-full px-3.5 py-1.5 text-xs font-semibold ${activeCat === 'all' ? 'bg-teal-600 text-white' : 'border border-neutral-200 bg-white text-neutral-600'}`}
              >সব</button>
              {categories.map((c) => (
                <button
                  key={String(c.id)}
                  onClick={() => setActiveCat(String(c.id))}
                  className={`flex-none rounded-full px-3.5 py-1.5 text-xs font-semibold ${activeCat === String(c.id) ? 'bg-teal-600 text-white' : 'border border-neutral-200 bg-white text-neutral-600'}`}
                >{String(c.nameBn ?? c.name ?? '')}</button>
              ))}
            </div>
          )}

          {/* প্রোডাক্ট গ্রিড — দোকানের মতো */}
          {products.length === 0 ? (
            <div className="rounded-xl border border-dashed border-neutral-300 p-8 text-center text-sm text-neutral-500">
              {sync.lastSyncAt ? 'কোনো পণ্য নেই' : 'পণ্য লোড হচ্ছে — সিঙ্ক সম্পন্ন হলে দেখা যাবে'}
              <button className={`${btnCls} ml-2`} onClick={() => void syncOnce()}>এখনই সিঙ্ক</button>
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-4">
              {filtered.map((p) => {
                const price = Number(p.currentPrice ?? 0)
                const retail = Number(p.retailPrice ?? 0)
                const save = Math.max(0, retail - price)
                const discPct = retail > 0 && save > 0 ? Math.round((save / retail) * 100) : 0
                const vs = variantsOf(String(p.id))
                const img = firstImage(p)
                return (
                  <article
                    key={String(p.id)}
                    onClick={() => openDetail(p)}
                    className="cursor-pointer overflow-hidden rounded-xl border border-neutral-200 bg-white shadow-sm transition hover:shadow-md"
                  >
                    {/* ছবি / ফলব্যাক */}
                    <div className={`relative aspect-square ${img ? '' : `bg-gradient-to-br ${catColor(p.categoryId)}`}`}>
                      {img ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={img} alt={String(p.title ?? '')} className="h-full w-full object-cover" loading="lazy" />
                      ) : (
                        <div className="flex h-full w-full flex-col items-center justify-center text-white">
                          <span className="text-4xl font-extrabold opacity-95">{(p.title ?? 'র').charAt(0)}</span>
                          <span className="mt-1 px-3 text-center text-[11px] opacity-90">{catOf(p.categoryId)?.nameBn ?? catOf(p.categoryId)?.name ?? ''}</span>
                        </div>
                      )}
                      {discPct > 0 && <span className="absolute left-1.5 top-1.5 rounded-md bg-green-600 px-1.5 py-0.5 text-[10px] font-bold text-white">-{discPct}%</span>}
                      {vs.length > 1 && <span className="absolute bottom-1.5 right-1.5 rounded-md bg-black/55 px-1.5 py-0.5 text-[10px] text-white">{vs.length} প্যাক</span>}
                    </div>
                    {/* তথ্য */}
                    <div className="p-2.5">
                      <h3 className="line-clamp-2 min-h-[2.1rem] text-[13px] font-semibold leading-snug">{String(p.title ?? '')}</h3>
                      <div className="mt-1 flex items-baseline gap-1.5">
                        <span className="text-[15px] font-bold text-teal-700">{taka(price)}</span>
                        {save > 0 && <span className="text-xs text-neutral-400 line-through">{taka(retail)}</span>}
                      </div>
                      {save > 0 && <p className="mt-0.5 text-[11px] font-medium text-green-700">সাশ্রয় {taka(save)}</p>}
                      <button
                        className="mt-2 w-full rounded-lg bg-teal-600 py-1.5 text-xs font-semibold text-white hover:bg-teal-700"
                        onClick={(e) => { e.stopPropagation(); if (vs.length > 1) openDetail(p); else void addToCart(p, vs[0] ?? null) }}
                      >যোগ করুন</button>
                    </div>
                  </article>
                )
              })}
              {filtered.length === 0 && (
                <p className="col-span-2 rounded-xl border border-dashed border-neutral-300 p-6 text-center text-sm text-neutral-500 sm:col-span-3 lg:col-span-4">এই খোঁজে কিছু পাওয়া যায়নি</p>
              )}
            </div>
          )}
        </section>
      )}

      {/* ═══ অর্ডার + টাইমলাইন ═══ */}
      {tab === 'orders' && (
        <section className="space-y-3 p-4">
          {orders.length === 0 && <p className="rounded-xl border border-dashed border-neutral-300 p-8 text-center text-sm text-neutral-500">এখনো কোনো অর্ডার নেই</p>}
          {orders.map((o) => {
            const st = String(o.status ?? 'PENDING')
            const items = orderItems.filter((oi) => oi.orderId === o.id)
            const active = !['DELIVERED', 'CANCELLED', 'RETURNED'].includes(st)
            const tl = timelineOf(o.id)
            const isOpen = expanded === String(o.id)
            return (
              <article key={String(o.id)} className="rounded-xl border border-neutral-200 bg-white p-4 shadow-sm">
                <div className="flex items-center justify-between">
                  <div>
                    <p className="text-sm font-semibold">{String(o.orderNo)}</p>
                    <p className="text-xs text-neutral-500">{String(o.createdAt ?? '').slice(0, 10)} · সাশ্রয় {taka(o.savingsAmount)}</p>
                  </div>
                  <span className={`rounded-full px-2.5 py-1 text-xs font-medium ${STATUS_CLS[st] ?? 'bg-neutral-100 text-neutral-600'}`}>{STATUS_BN[st] ?? st}</span>
                </div>
                <ul className="mt-2 space-y-0.5 text-sm text-neutral-700">
                  {items.map((oi) => (
                    <li key={String(oi.id)}>• {String(oi.productNameSnapshot)} × {String(oi.quantity)} {String(oi.unitName)} — {taka(oi.lineTotal)}</li>
                  ))}
                </ul>
                <div className="mt-2 flex items-center justify-between border-t border-neutral-100 pt-2">
                  <span className="text-sm font-semibold">মোট: {taka(o.total)} <span className="text-xs font-normal text-neutral-400">({String(o.paymentMethod)})</span></span>
                  <div className="flex items-center gap-2">
                    {active && typeof o.deliveryOtp === 'string' && (
                      <span className="rounded bg-teal-50 px-2 py-1 text-xs text-teal-700">OTP: <b className="tracking-widest">{String(o.deliveryOtp)}</b></span>
                    )}
                    {tl.length > 0 && (
                      <button className={btnGhost} onClick={() => setExpanded(isOpen ? null : String(o.id))}>{isOpen ? 'টাইমলাইন বন্ধ' : 'টাইমলাইন'}</button>
                    )}
                  </div>
                </div>
                {isOpen && (
                  <ol className="mt-3 space-y-0 border-l-2 border-teal-200 pl-4">
                    {tl.map((t, i) => (
                      <li key={String(t.id)} className="relative pb-3">
                        <span className={`absolute -left-[1.42rem] top-1 h-2.5 w-2.5 rounded-full ${i === tl.length - 1 ? 'bg-teal-600' : 'bg-teal-300'}`} />
                        <p className="text-sm font-medium">{STATUS_BN[String(t.toStatus)] ?? String(t.toStatus)}</p>
                        <p className="text-xs text-neutral-500">{bnTime(t.createdAt)}{t.note ? ` · ${String(t.note)}` : ''}{t.actorRole ? ` · ${String(t.actorRole)}` : ''}</p>
                      </li>
                    ))}
                  </ol>
                )}
              </article>
            )
          })}
        </section>
      )}

      {/* ═══ প্রোফাইল ═══ */}
      {tab === 'profile' && (
        <section className="space-y-4 p-4">
          <div className="rounded-xl border border-neutral-200 bg-white p-4 shadow-sm">
            <p className="font-semibold">{user?.name} <span className="ml-1 rounded bg-teal-100 px-1.5 py-0.5 text-xs text-teal-700">কাস্টমার</span>{user?.isVerified && <span className="ml-1 rounded bg-green-100 px-1.5 py-0.5 text-xs text-green-700">ভেরিফাইড</span>}</p>
            <p className="text-sm text-neutral-500">{user?.phone}</p>
            <div className="mt-3 grid grid-cols-3 gap-2 text-center">
              <div className="rounded-lg bg-teal-50 p-2"><p className="text-xs text-neutral-500">ওয়ালেট</p><p className="font-bold text-teal-700">{taka(wallet?.balance)}</p></div>
              <div className="rounded-lg bg-green-50 p-2"><p className="text-xs text-neutral-500">মোট সাশ্রয়</p><p className="font-bold text-green-700">{taka(user?.totalSaved)}</p></div>
              <div className="rounded-lg bg-amber-50 p-2"><p className="text-xs text-neutral-500">বাকি খাতা</p><p className="font-bold text-amber-700">{taka(user?.dueBalance)}</p></div>
            </div>
          </div>

          {/* সিকিউরিটি প্রশ্ন — ভেরিফিকেশন + পাসওয়ার্ড রিসেট */}
          {!sqSaved && (
            <div className="rounded-xl border border-teal-200 bg-teal-50/60 p-4">
              <p className="text-sm font-semibold text-teal-800">সিকিউরিটি প্রশ্ন সেট করুন</p>
              <p className="mt-0.5 text-xs text-teal-700">{user?.isVerified ? 'পাসওয়ার্ড ভুলে গেলে এই প্রশ্ন দিয়েই রিসেট করবেন (OTP নেই)।' : 'প্রথম অর্ডারের সময় এই উত্তর দিয়েই আপনার অ্যাকাউন্ট ভেরিফাই হবে — কোনো OTP লাগবে না।'}</p>
              <select className={`${inputCls} mt-2`} value={sqForm.question} onChange={(e) => setSqForm({ ...sqForm, question: e.target.value })}>
                {SEC_QUESTIONS.map((qn) => <option key={qn} value={qn}>{qn}</option>)}
              </select>
              <div className="mt-2 flex gap-2">
                <input className={inputCls} placeholder="আপনার উত্তর" value={sqForm.answer} onChange={(e) => setSqForm({ ...sqForm, answer: e.target.value })} />
                <button className={btnCls} onClick={() => void saveSecurityQuestions()}>সেভ</button>
              </div>
            </div>
          )}

          {/* সাশ্রয়ের ইতিহাস (SavingsLog) */}
          <div className="rounded-xl border border-neutral-200 bg-white p-4 shadow-sm">
            <p className="text-sm font-semibold">সাশ্রয়ের ইতিহাস <span className="text-xs font-normal text-neutral-400">({savingsLogs.length} অর্ডারে {taka(savingsLogs.reduce((s, x) => s + Number(x.amount ?? 0), 0))})</span></p>
            {savingsLogs.length === 0 ? (
              <p className="mt-2 text-xs text-neutral-400">অর্ডার করলেই প্রতিটিতে কত সাশ্রয় হলো এখানে জমা হবে</p>
            ) : (
              <ul className="mt-2 divide-y divide-neutral-100">
                {savingsLogs.slice(0, 8).map((s) => (
                  <li key={String(s.id)} className="flex items-center justify-between py-1.5 text-sm">
                    <span className="text-neutral-600">{bnTime(s.createdAt)}</span>
                    <b className="text-green-700">+{taka(s.amount)}</b>
                  </li>
                ))}
              </ul>
            )}
          </div>

          {/* বাকি খাতা (DueLedger) */}
          <div className="rounded-xl border border-neutral-200 bg-white p-4 shadow-sm">
            <p className="text-sm font-semibold">বাকির খাতা</p>
            {dueEntries.length === 0 ? (
              <p className="mt-2 text-xs text-neutral-400">বাকিতে কিছু নেই — DUE পেমেন্ট করলে এখানে দেখা যাবে</p>
            ) : (
              <ul className="mt-2 divide-y divide-neutral-100">
                {dueEntries.map((d) => {
                  const paid = Number(d.paidAmount ?? 0)
                  const amt = Number(d.amount ?? 0)
                  return (
                    <li key={String(d.id)} className="flex items-center justify-between py-1.5 text-sm">
                      <div>
                        <span className="text-neutral-700">{taka(amt)}</span>
                        {paid > 0 && <span className="ml-1 text-xs text-green-700">(পরিশোধিত {taka(paid)})</span>}
                        <span className="ml-2 rounded bg-neutral-100 px-1.5 py-0.5 text-[10px] text-neutral-500">{String(d.status) === 'PAID' ? 'পরিশোধিত' : String(d.status) === 'PARTIAL' ? 'আংশিক' : 'বাকি'}</span>
                      </div>
                      <span className="text-xs text-neutral-400">{bnTime(d.createdAt)}</span>
                    </li>
                  )
                })}
              </ul>
            )}
          </div>

          {/* ওয়ালেট লেনদেন */}
          <div className="rounded-xl border border-neutral-200 bg-white p-4 shadow-sm">
            <p className="text-sm font-semibold">ওয়ালেট লেনদেন</p>
            {walletTxns.length === 0 ? (
              <p className="mt-2 text-xs text-neutral-400">এখনো কোনো লেনদেন নেই</p>
            ) : (
              <ul className="mt-2 divide-y divide-neutral-100">
                {walletTxns.slice(0, 8).map((t) => (
                  <li key={String(t.id)} className="flex items-center justify-between py-1.5 text-sm">
                    <div>
                      <span className="text-neutral-700">{TXN_BN[String(t.type)] ?? String(t.type)}</span>
                      <span className="ml-2 text-xs text-neutral-400">{bnTime(t.createdAt)}</span>
                    </div>
                    <b className={String(t.type) === 'ORDER_PAYMENT' ? 'text-red-600' : 'text-green-700'}>
                      {String(t.type) === 'ORDER_PAYMENT' ? '−' : '+'}{taka(t.amount)}
                    </b>
                  </li>
                ))}
              </ul>
            )}
          </div>

          {/* দাম-ওয়াচ লিস্ট */}
          {watches.length > 0 && (
            <div className="rounded-xl border border-neutral-200 bg-white p-4 shadow-sm">
              <p className="text-sm font-semibold">দাম কমলে জানান — আপনার তালিকা</p>
              <ul className="mt-2 divide-y divide-neutral-100">
                {watches.map((w) => {
                  const p = products.find((x) => String(x.id) === String(w.productId))
                  return (
                    <li key={String(w.id)} className="flex items-center justify-between py-1.5 text-sm">
                      <span className="text-neutral-700">{p?.title ?? 'প্রোডাক্ট'}</span>
                      <button className="text-xs text-red-500 underline" onClick={() => void toggleWatch(p ?? ({ id: String(w.productId) } as Product))}>বন্ধ করুন</button>
                    </li>
                  )
                })}
              </ul>
            </div>
          )}

          {/* রেফারেল */}
          <div className="rounded-xl border border-neutral-200 bg-white p-4 shadow-sm">
            <p className="text-sm font-semibold">রেফার করুন — দুজনেই ৳৫০ পান</p>
            <p className="mt-1 text-xs text-neutral-500">আপনার কোড:</p>
            <div className="mt-1 flex items-center gap-2">
              <code className="rounded bg-neutral-100 px-3 py-1.5 font-mono text-sm">{user?.referralCode}</code>
              <button
                className={btnGhost}
                onClick={() => {
                  void navigator.clipboard.writeText(`${window.location.origin}/login?ref=${user?.referralCode}`)
                  toast('রেফারেল লিংক কপি হয়েছে!')
                }}
              >লিংক কপি</button>
            </div>
          </div>

          {/* স্টাফ প্যানেল লিংক — রোল অনুযায়ী (লগইন করে প্যানেল খুঁজতে না ঘোরাতে হয়) */}
          {(() => {
            const r = user?.role ?? ''
            const staffPanels: { href: string; label: string; roles: string[] }[] = [
              { href: '/admin', label: 'অ্যাডমিন প্যানেল খুলুন', roles: ['super_admin', 'admin', 'manager', 'staff_sales', 'staff_warehouse'] },
              { href: '/warehouse', label: 'ওয়্যারহাউস প্যানেল খুলুন', roles: ['staff_warehouse'] },
              { href: '/rider', label: 'রাইডার ডিউটি প্যানেল খুলুন', roles: ['rider'] },
            ]
            const mine = staffPanels.find((p) => p.roles.includes(r))
            if (!mine) return null
            return (
              <Link href={mine.href} className="mb-3 block w-full rounded-lg bg-teal-600 py-2.5 text-center text-sm font-semibold text-white hover:bg-teal-700">
                {mine.label}
              </Link>
            )
          })()}

          <button onClick={() => void logout()} className="w-full rounded-lg border border-red-200 bg-white py-2.5 text-sm font-semibold text-red-600">লগআউট</button>
        </section>
      )}

      {/* ═══ নোটিফিকেশন সেন্টার (স্লাইড-ওভার) ═══ */}
      {notifOpen && (
        <div className="fixed inset-0 z-30 flex justify-end bg-black/40" onClick={() => setNotifOpen(false)}>
          <aside className="flex w-full max-w-sm flex-col bg-white p-4" onClick={(e) => e.stopPropagation()}>
            <div className="mb-3 flex items-center justify-between">
              <h2 className="font-bold">নোটিফিকেশন</h2>
              <button onClick={() => setNotifOpen(false)} className="text-neutral-400">✕</button>
            </div>
            <div className="flex-1 space-y-2 overflow-y-auto">
              {notifs.length === 0 && <p className="py-8 text-center text-sm text-neutral-400">কোনো নোটিফিকেশন নেই</p>}
              {notifs.map((n) => {
                const unread = Date.parse(String(n.updatedAt ?? '')) > lastRead
                return (
                  <div key={String(n.id)} className={`rounded-xl border p-3 ${unread ? 'border-teal-200 bg-teal-50/70' : 'border-neutral-200 bg-white'}`}>
                    <div className="flex items-start justify-between gap-2">
                      <p className="text-sm font-semibold">{String(n.title ?? '')}</p>
                      {String(n.priority) === 'HIGH' && <span className="rounded bg-red-100 px-1.5 py-0.5 text-[10px] font-bold text-red-600">জরুরি</span>}
                    </div>
                    <p className="mt-0.5 text-xs text-neutral-600">{String(n.body ?? '')}</p>
                    <p className="mt-1 text-[11px] text-neutral-400">{bnTime(n.sentAt ?? n.updatedAt)}</p>
                  </div>
                )
              })}
            </div>
          </aside>
        </div>
      )}

      {/* ═══ প্রোডাক্ট বিস্তারিত মডাল ═══ */}
      {detail && (
        <div className="fixed inset-0 z-40 flex items-end justify-center bg-black/40 sm:items-center" onClick={() => setDetail(null)}>
          <div className="max-h-[88vh] w-full max-w-md overflow-y-auto rounded-t-2xl bg-white p-5 sm:rounded-2xl" onClick={(e) => e.stopPropagation()}>
            {(() => {
              const p = detail
              const price = Number(p.currentPrice ?? 0)
              const retail = Number(p.retailPrice ?? 0)
              const save = Math.max(0, retail - price)
              const vs = variantsOf(String(p.id))
              const img = firstImage(p)
              const ph = priceHistoryOf(String(p.id))
              const drops = ph.filter((h) => Number(h.price) < Number(h.previousPrice ?? 0)).length
              const watching = watches.some((w) => String(w.productId) === String(p.id))
              return (
                <>
                  <div className={`relative mb-3 flex aspect-[16/9] items-center justify-center overflow-hidden rounded-xl ${img ? '' : `bg-gradient-to-br ${catColor(p.categoryId)}`}`}>
                    {img ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={img} alt={String(p.title ?? '')} className="h-full w-full object-cover" />
                    ) : (
                      <span className="text-6xl font-extrabold text-white opacity-95">{(p.title ?? 'র').charAt(0)}</span>
                    )}
                    {save > 0 && retail > 0 && <span className="absolute left-2 top-2 rounded-md bg-green-600 px-2 py-0.5 text-xs font-bold text-white">-{Math.round((save / retail) * 100)}%</span>}
                    <button className="absolute right-2 top-2 rounded-full bg-black/40 px-2 py-1 text-xs text-white" onClick={() => setDetail(null)}>✕</button>
                  </div>
                  <h2 className="text-lg font-bold">{String(p.title ?? '')}</h2>
                  {(p.trustBadges as string[] | undefined)?.length ? (
                    <div className="mt-1.5 flex flex-wrap gap-1">
                      {(p.trustBadges as string[]).map((b) => <span key={b} className="rounded bg-neutral-100 px-2 py-0.5 text-[10px] text-neutral-600">{b}</span>)}
                    </div>
                  ) : null}
                  <div className="mt-2 flex items-baseline gap-2">
                    <span className="text-2xl font-bold text-teal-700">{taka(price)}</span>
                    {save > 0 && <span className="text-sm text-neutral-400 line-through">{taka(retail)}</span>}
                    {save > 0 && <span className="text-sm font-semibold text-green-700">সাশ্রয় {taka(save)}</span>}
                  </div>
                  {p.description && <p className="mt-2 text-sm leading-relaxed text-neutral-600">{String(p.description)}</p>}
                  {/* দামের ইতিহাস — বিশ্বাসের হুক */}
                  {ph.length > 0 && (
                    <div className="mt-3 rounded-lg bg-neutral-50 p-3 text-xs text-neutral-600">
                      {drops > 0 && <p className="font-semibold text-green-700">গত রেকর্ডে দাম {drops} বার কমেছে — কেনার সেরা সময়</p>}
                      <p className="mt-0.5">সর্বশেষ দাম বদল: {taka(ph[0]?.previousPrice ?? 0)} → <b>{taka(ph[0]?.price)}</b> ({bnTime(ph[0]?.changedAt ?? ph[0]?.createdAt)}){ph[0]?.reason ? ` · ${String(ph[0].reason)}` : ''}</p>
                    </div>
                  )}
                  {/* ভ্যারিয়েন্ট */}
                  <p className="mt-3 text-sm font-semibold">প্যাক ও সাইজ</p>
                  <div className="mt-1.5 space-y-1.5">
                    {vs.length === 0 && (
                      <div className="flex items-center justify-between rounded-lg border border-neutral-200 px-3 py-2">
                        <span className="text-sm">পিস — {taka(price)}</span>
                        <button className="rounded bg-teal-600 px-3 py-1.5 text-xs font-medium text-white" onClick={() => { void addToCart(p, null); setDetail(null) }}>যোগ করুন</button>
                      </div>
                    )}
                    {vs.map((v) => (
                      <div key={String(v.id)} className="flex items-center justify-between rounded-lg border border-neutral-200 px-3 py-2">
                        <span className="text-sm">{String(v.unitName ?? '')} — {taka(v.price)}</span>
                        <button className="rounded bg-teal-600 px-3 py-1.5 text-xs font-medium text-white" onClick={() => { void addToCart(p, v); setDetail(null) }}>যোগ করুন</button>
                      </div>
                    ))}
                  </div>
                  {/* প্রাইস-ওয়াচ */}
                  <button
                    className={`mt-4 w-full rounded-lg border py-2.5 text-sm font-semibold ${watching ? 'border-green-300 bg-green-50 text-green-700' : 'border-teal-300 bg-white text-teal-700'}`}
                    onClick={() => void toggleWatch(p)}
                  >{watching ? 'দাম কমলে জানানো চালু আছে — বন্ধ করতে চাপুন' : 'দাম কমলে জানান'}</button>
                </>
              )
            })()}
          </div>
        </div>
      )}

      {/* ═══ কার্ট ড্রয়ার ═══ */}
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
                    <p className="text-xs text-neutral-500">{i.unitName} · {taka(i.unitPrice)}</p>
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
              <div className="mb-1 flex justify-between text-sm"><span>সাবটোটাল</span><b>{taka(subtotal)}</b></div>
              {deliveryPreview > 0 && <div className="mb-1 flex justify-between text-xs text-neutral-500"><span>ডেলিভারি চার্জ (চেকআউটে)</span><b>{taka(deliveryPreview)}</b></div>}
              <div className="mb-3 flex justify-between text-sm text-green-700"><span>আপনার সাশ্রয় (বাজার দামের তুলনায়)</span><b>{taka(savings)}</b></div>
              <button className={`${btnCls} w-full`} disabled={!cart.items.length} onClick={() => void openCheckout()}>চেকআউট →</button>
            </div>
          </aside>
        </div>
      )}

      {/* ═══ চেকআউট মডাল ═══ */}
      {checkout && (
        <div className="fixed inset-0 z-40 flex items-center justify-center bg-black/40 p-4" onClick={() => setCheckout(false)}>
          <div className="max-h-[90vh] w-full max-w-sm overflow-y-auto rounded-xl bg-white p-5" onClick={(e) => e.stopPropagation()}>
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
              {zones.map((z) => <option key={String(z.id)} value={String(z.id)}>{String(z.name)} — চার্জ {taka(z.deliveryCharge)}{Number(z.freeDeliveryThreshold) > 0 ? ` · ${taka(z.freeDeliveryThreshold)}+ এ ফ্রি` : ''}</option>)}
            </select>

            <label className="mb-1 mt-3 block text-xs font-medium text-neutral-600">পেমেন্ট</label>
            <div className="grid grid-cols-3 gap-1.5">
              {([['COD', 'ক্যাশ ডেলিভারি'], ['WALLET', `ওয়ালেট (${taka(wallet?.balance)})`], ['DUE', 'বাকি খাতা']] as const).map(([m, lbl]) => (
                <button key={m} onClick={() => setPayMethod(m)} className={`rounded-lg border px-2 py-2 text-xs font-medium ${payMethod === m ? 'border-teal-600 bg-teal-50 text-teal-700' : 'border-neutral-200 text-neutral-600'}`}>{lbl}</button>
              ))}
            </div>

            {/* কুপন/প্রোমো কোড */}
            <label className="mb-1 mt-3 block text-xs font-medium text-neutral-600">কুপন/প্রোমো কোড</label>
            <div className="flex gap-1.5">
              <input
                className={inputCls}
                placeholder="যেমন EID50"
                value={couponInput}
                onChange={(e) => { setCouponInput(e.target.value.toUpperCase()); setCouponInfo(null) }}
                onKeyDown={(e) => { if (e.key === 'Enter') void applyCoupon() }}
              />
              <button className={`${btnCls} shrink-0 px-4`} disabled={!couponInput.trim()} onClick={() => void applyCoupon()}>প্রয়োগ</button>
            </div>
            {couponInfo && <p className={`mt-1 text-xs ${couponInfo.valid ? 'text-green-700' : 'text-red-600'}`}>{couponInfo.message}</p>}

            {/* প্রথম-অর্ডার ভেরিফিকেশন — OTP নেই, সিকিউরিটি প্রশ্ন */}
            {user && !user.isVerified && (
              <div className="mt-3 rounded-lg border border-amber-200 bg-amber-50 p-3">
                <p className="text-xs font-semibold text-amber-800">প্রথম অর্ডার — ভেরিফিকেশন দরকার (OTP নেই)</p>
                {secQs.length > 0 ? (
                  <>
                    <p className="mt-1 text-xs text-amber-700">{secQs[0].question}</p>
                    <input className={`${inputCls} mt-1.5`} placeholder="আপনার উত্তর" value={secAnswer} onChange={(e) => setSecAnswer(e.target.value)} />
                  </>
                ) : (
                  <p className="mt-1 text-xs text-amber-700">আগে প্রোফাইল ট্যাবে সিকিউরিটি প্রশ্ন সেট করুন — তারপর অর্ডার করা যাবে।</p>
                )}
              </div>
            )}

            <div className="mt-3 rounded-lg bg-neutral-50 p-3 text-sm">
              <div className="flex justify-between"><span>সাবটোটাল</span><b>{taka(subtotal)}</b></div>
              <div className="flex justify-between"><span>ডেলিভারি চার্জ{selZone ? ` (${String(selZone.name)})` : ''}</span><b>{deliveryFinal === 0 && selZone ? 'ফ্রি' : deliveryPreview === 0 && !selZone ? 'জোন বাছুন' : taka(deliveryFinal)}</b></div>
              {couponDiscount > 0 && <div className="flex justify-between text-green-700"><span>কুপন ছাড় ({couponInfo?.code})</span><b>-{taka(couponDiscount)}</b></div>}
              <div className="flex justify-between text-green-700"><span>সাশ্রয় (বাজার দামের তুলনায়)</span><b>{taka(savings)}</b></div>
              <div className="mt-1.5 flex justify-between border-t border-neutral-200 pt-1.5"><span>সর্বমোট (ক্যাশ ডেলিভারিতে)</span><b>{taka(grandTotal)}</b></div>
            </div>

            <p className="mt-2 text-[11px] text-neutral-400">চূড়ান্ত দাম সার্ভার যাচাই করবে (অফলাইনে দেওয়া অর্ডারও পরে সিঙ্ক হবে)। ডেলিভারির সময় OTP দেখান।</p>

            <button
              className={`${btnCls} mt-3 w-full`}
              disabled={!cart.items.length || !locId || Boolean(user && !user.isVerified && secQs.length === 0)}
              onClick={() => void placeOrder()}
            >
              অর্ডার নিশ্চিত করুন — {taka(grandTotal)}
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

async function syncOnce(): Promise<void> {
  const { runSync } = await import('@/lib/sync/client')
  await runSync()
}
