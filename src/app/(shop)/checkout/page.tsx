'use client'

/**
 * রিজকো — /checkout — চেকআউট পেজ
 * লোকেশন/জোন/পেমেন্ট/কুপন/প্রথম-অর্ডার ভেরিফিকেশন — সব সার্ভার-ট্রাস্টেড।
 * অর্ডার আউটবক্সে যায় (অফলাইনে দেওয়া হলেও নেট এলেই সিঙ্ক হয়)।
 */
import { useCallback, useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import Image from 'next/image'
import dynamic from 'next/dynamic'
import { useRouter } from 'next/navigation'
import { useAuthStore } from '@/stores/auth'
import { useCartStore, cartTotals, type CartItem } from '@/stores/cart'
import { useSyncStore } from '@/stores/sync'
import { getDb, getMeta, type SyncRow } from '@/lib/db'
import { startSyncLoop, runSync } from '@/lib/sync/client'
import { insertRemote } from '@/lib/sync/outbox'
import { enqueueIntent } from '@/lib/sync/intent'
import { apiFetch, ApiError } from '@/lib/api-client'
import { newId } from '@/lib/id'
import { taka, tokenAmt, tokensForTk } from '@/lib/format'
import { matchZone } from '@/lib/geo'
import { toast } from '@/components/shop/Toast'
// ULTRA-FAST: Leaflet (ম্যাপ) চেকআউট-বান্ডল থেকে বাদ — চাপার সময় লোড হয় (আগে
// ~৪৫KB gz JS+CSS প্রতিটা মোবাইল-অর্ডার দিতে বাধ্য হত, ম্যাপ খুঁজলেই তবে দরকার)
const MapPicker = dynamic(
  () => import('@/components/shop/MapPicker').then((m) => m.MapPicker),
  { ssr: false, loading: () => <div className="h-[240px] w-full animate-pulse rounded-xl bg-neutral-100" /> },
)
import { useLiveSync } from '@/lib/realtime'
import type { GrowthConfig } from '@/lib/growth'

// text-base মোবাইলে — iOS Safari 14px ইনপুটে অটো-জুম করে (সাইট ভাঙা দেখায়); ≥16px নিরাপদ
const inputCls = 'w-full rounded-lg border border-neutral-300 bg-white px-3 py-2 text-base outline-none focus:border-teal-500 sm:text-sm'
const btnCls = 'rounded-lg bg-teal-600 px-4 py-2 text-sm font-semibold text-white hover:bg-teal-700 disabled:opacity-50'

export default function CheckoutPage() {
  const router = useRouter()
  const { status, user, refresh } = useAuthStore()
  const sync = useSyncStore()
  const cart = useCartStore()

  const [products, setProducts] = useState<SyncRow[]>([])
  const [zones, setZones] = useState<SyncRow[]>([])
  const [locations, setLocations] = useState<SyncRow[]>([])
  const [payMethod, setPayMethod] = useState<'COD'>('COD')
  const [locId, setLocId] = useState('')
  const [zoneId, setZoneId] = useState('')
  const [locForm, setLocForm] = useState(false)
  const [newLoc, setNewLoc] = useState({ label: '', address: '', landmarkNote: '', lat: 23.7808, lng: 90.2794, receiverName: '', receiverPhone: '', accuracy: null as number | null })
  const [couponInput, setCouponInput] = useState('')
  const [couponInfo, setCouponInfo] = useState<{ code: string; discount: number; freeDelivery: boolean; message: string; valid: boolean } | null>(null)
  const [placed, setPlaced] = useState(false)
  const [placing, setPlacing] = useState(false)
  const [placedNo, setPlacedNo] = useState<string | null>(null)
  const [placedOtp, setPlacedOtp] = useState('')
  const [earnedPoints, setEarnedPoints] = useState(0)
  /** সার্ভার অর্ডার বাতিল করলে (স্টক/উত্তর/ব্যালেন্স) — কারণসহ দেখানো হয়, কার্ট ফিরিয়ে দেওয়া হয় */
  const [placeError, setPlaceError] = useState<string | null>(null)
  // Hormozi গ্রোথ কনফিগ — পাবলিক /api/growth (ক্যাশড) থেকে
  const [referralCfg, setReferralCfg] = useState<GrowthConfig['referral'] | null>(null)
  const [pointsCfg, setPointsCfg] = useState<GrowthConfig['points'] | null>(null)
  const [deliveryCfg, setDeliveryCfg] = useState<GrowthConfig['delivery'] | null>(null)
  // পয়েন্ট বদলানো (Hormozi loyalty) — X পয়েন্ট = ১ টাকা
  const [redeemInput, setRedeemInput] = useState('')

  // চালু টোকেন-ডিলের পণ্য-তালিকা — কার্টে স্টেল ক্লোন-লাইন (ডিল শেষ হয়ে গেছে) আগেই ধরতে
  const [activeTokenDeals, setActiveTokenDeals] = useState<{ pid: string; endsAt: string | null }[] | null>(null)

  // প্রথম-অর্ডার ভেরিফিকেশন
  const [secQs, setSecQs] = useState<{ id: string; question: string }[]>([])
  const [secAnswer, setSecAnswer] = useState('')

  const reload = useCallback(async () => {
    try {
      const db = getDb()
      const [z, l, p] = await Promise.all([db.zones.toArray(), db.customer_locations.toArray(), db.products.toArray()])
      // নিষ্ক্রিয় জোন বাদ — বন্ধ জোনের চার্জ প্রিভিউ/অটো-ম্যাচে ঢুকলে সার্ভারের হিসাবের সাথে অমিল হয়
      const activeZ = z.filter((x) => x.isActive !== false)
      setZones(activeZ)
      setLocations(l)
      setProducts(p)
      const lrows = l as SyncRow[]
      const zrows = activeZ as SyncRow[]
      // ডিফল্ট — isDefault লোকেশন, না থাকলে প্রথম
      const def = lrows.find((x) => x.isDefault === true) ?? lrows[0]
      setLocId((prev) => prev || String(def?.id ?? ''))
      // জোন ডিফল্ট — কাস্টমারের নিজের জোন (session_user), না পেলে প্রথম জোন;
      // আগে সবসময় প্রথম জোন বসত — ভুল জোনের ডেলিভারি-চার্জ প্রিভিউ দেখাত
      let suZone: string | null | undefined
      try { suZone = (await getMeta<{ zoneId?: string | null }>('session_user'))?.zoneId ?? null } catch { /* ignore */ }
      const suValid = suZone && zrows.some((z) => String(z.id) === String(suZone))
      setZoneId((prev) => prev || (suValid ? String(suZone) : String(zrows[0]?.id ?? '')))
    } catch { /* ignore */ }
  }, [])

  useEffect(() => {
    const t = setTimeout(() => { void cart.load(); void reload(); void startSyncLoop(); void fetch('/api/growth').then((r) => r.json()).then((j: { ok?: boolean; growth?: GrowthConfig }) => { if (j.ok && j.growth) { setReferralCfg(j.growth.referral); setPointsCfg(j.growth.points); setDeliveryCfg(j.growth.delivery) } }).catch(() => undefined); void fetch('/api/deals/active').then((r) => r.json()).then((j: { ok?: boolean; tokenDeals?: { productId: string; endsAt: string | null }[] }) => { if (j.ok) setActiveTokenDeals((j.tokenDeals ?? []).map((d) => ({ pid: d.productId, endsAt: d.endsAt }))) }).catch(() => undefined) }, 0)
    return () => clearTimeout(t)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // ম্যানুয়াল জোন-ওভাররাইড মনে রাখা — ইউজার নিজে জোন বাছলে অটো-ম্যাচ আর তার ওপর লিখবে না
  const zoneTouchedRef = useRef(false)

  // জোন অটো-ম্যাচ — নির্বাচিত ঠিকানার পিন কোনো জোনের ব্যাসার্ধে পড়লে সেই জোনের
  // চার্জ অটো বসে (অ্যাডমিন জোন+ব্যাসার্ধ সেট করলেই); কোনো জোনে না পড়লে
  // 'জোনের বাইরে' — অ্যাডমিন-সেট কাস্টম চার্জ (deliveryCfg.outsideCharge) লাগবে
  useEffect(() => {
    if (zoneTouchedRef.current) return
    const t = setTimeout(() => {
      const loc = locations.find((l) => String(l.id) === locId)
      const lat = Number(loc?.lat)
      const lng = Number(loc?.lng)
      if (!loc || !Number.isFinite(lat) || !Number.isFinite(lng) || zones.length === 0) return
      const m = matchZone(lat, lng, zones as unknown as { lat?: number | null; lng?: number | null; radiusKm?: number | null }[])
      if (!m) {
        // পিন কোনো জোনে না পড়লে সেশন-ইউজারের অ্যাসাইন জোন থাকলে সেটাই রাখি —
        // সার্ভারও একই প্রায়োরিটি মানে (auto-match → user.zoneId), তাই প্রিভিউ=চার্জ মিলবে
        setZoneId((prev) => (prev && zones.some((z) => String(z.id) === prev) ? prev : ''))
        return
      }
      const mz = String((m.zone as { id: unknown }).id)
      setZoneId((prev) => (prev === mz ? prev : mz))
    }, 0)
    return () => clearTimeout(t)
  }, [locId, locations, zones])

  useEffect(() => {
    if (status !== 'authenticated') return
    const t = setTimeout(() => { void refresh() }, 0)
    return () => clearTimeout(t)
  }, [status, refresh])

  // লাইভ — জোন/লোকেশন বদলালে প্রিভিউ অটো-আপডেট (রিফ্রেশ ছাড়াই)
  useLiveSync((tables) => {
    void reload()
    if (tables.includes('orders')) void refresh()
  }, 4000, [reload, refresh])

  // প্রথম-অর্ডার ভেরিফিকেশনের প্রশ্ন — একবার ফেল হলেও অনলাইন এলে/বাটনে আবার চেষ্টা হয়
  const fetchSecQs = useCallback(async (): Promise<void> => {
    if (!user || user.isVerified) return
    try {
      const res = await apiFetch<{ questions: { id: string; question: string }[] }>(`/api/auth/security-questions?phone=${encodeURIComponent(user.phone)}`, { auth: true, timeoutMs: 8000 })
      setSecQs(res.questions ?? [])
    } catch { setSecQs([]) }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [status])

  useEffect(() => {
    const t = setTimeout(() => { void fetchSecQs() }, 0)
    const on = () => { void fetchSecQs() }
    window.addEventListener('online', on)
    return () => { clearTimeout(t); window.removeEventListener('online', on) }
  }, [fetchSecQs])

  // লগইন ছাড়া চেকআউট — লগইনে পাঠান
  useEffect(() => {
    if (status === 'guest') router.replace('/login?next=/checkout')
  }, [status, router])

  const { subtotal, savings, count } = cartTotals(cart.items)
  // টাকা-লাইনের সাবটোটাল — সার্ভারও শুধু টাকা-লাইন গুনে; সব-টোকেন কার্টে টোকেন-ছাড় প্রযোজ্য নয়
  const moneySubtotal = cart.items.filter((i) => !i.tokenOnly).reduce((s, i) => s + i.unitPrice * i.quantity, 0)

  // জোন চার্জ প্রিভিউ — চূড়ান্ত হিসাব সার্ভার করবে (একই নিয়ম: জোনে পড়লে জোনের চার্জ,
  // সব জোনের বাইরে হলে অ্যাডমিন-সেট কাস্টম চার্জ)
  const selZone = zones.find((z) => String(z.id) === zoneId)
  const outsideZone = !selZone
  // পয়েন্ট-রেট ঘোষণা আগে — নিচের tokenTokens-এ এই রেট লাগে। (আগে ঘোষণা না থাকায়
  // TDZ ReferenceError হয়ে কার্টে একটা ক্লোন(টোকেন) লাইন থাকলেই পুরো চেকআউট ক্র্যাশ করত)
  const pointsBalance = user?.pointsBalance ?? 0
  const redeemPoints = Math.max(0, Math.trunc(Number(redeemInput) || 0))
  const redeemRate = pointsCfg?.pointsPerTaka ?? 1 // ERP ডিফল্টই ১ — ১৳ = ১ টোকেন
  const minRedeem = pointsCfg?.minRedeemPoints ?? 100
  const redeemCapPct = pointsCfg?.maxRedeemPct ?? 50
  // ফ্রি-ডেলিভারি সর্বনিম্ন কামাই (ERP হরমোজি-ট্যাব) — X ৳ টাকা বা X টোকেন (ক্লোন-লাইনে কাটা টোকেন,
  // টোকেন-এককেই — সার্ভারও একই নিয়ম) হলে ফ্রি
  const fdMinTk = Number(deliveryCfg?.freeDeliveryMinTk ?? 0)
  const fdMinTokens = Number(deliveryCfg?.freeDeliveryMinTokens ?? 0)
  // ক্লোন-লাইনে কাটা হবে এমন মোট টোকেন — সার্ভারের মতোই প্রতি-লাইন ceil
  const tokenTokens = cart.items.filter((i) => i.tokenOnly).reduce((s, i) => s + tokensForTk(i.unitPrice * i.quantity, redeemRate), 0)
  const minSpendFree = (fdMinTk > 0 && subtotal >= fdMinTk) || (fdMinTokens > 0 && tokenTokens >= fdMinTokens)
  const deliveryPreview = selZone
    ? (minSpendFree || (Number(selZone.freeDeliveryThreshold) > 0 && subtotal >= Number(selZone.freeDeliveryThreshold)) ? 0 : Number(selZone.deliveryCharge))
    : (minSpendFree ? 0 : (deliveryCfg?.outsideCharge ?? 0))
  const couponDiscount = couponInfo?.valid ? (couponInfo.freeDelivery ? 0 : Math.min(couponInfo.discount, subtotal)) : 0

  // পয়েন্ট → টাকা প্রিভিউ (চূড়ান্ত হিসাব সার্ভার করবে — একই নিয়ম ক্লায়েন্টেও)
  let redeemTakaPreview = 0
  let redeemHint: string | null = null
  if (pointsCfg?.enabled && redeemPoints > 0) {
    redeemTakaPreview = Math.floor(redeemPoints / redeemRate)
    const cap = Math.floor((subtotal * redeemCapPct) / 100)
    if (redeemPoints > pointsBalance) { redeemHint = `আছে ${pointsBalance.toLocaleString('bn-BD')} টোকেন — তার বেশি দেওয়া যাবে না`; redeemTakaPreview = 0 }
    else if (redeemPoints < minRedeem) { redeemHint = `ন্যূনতম ${minRedeem.toLocaleString('bn-BD')} টোকেন বদলানো যায়`; redeemTakaPreview = 0 }
    else if (redeemTakaPreview > cap) { redeemTakaPreview = Math.max(0, cap); redeemHint = `সর্বোচ্চ ${redeemCapPct}% ছাড় — ${redeemTakaPreview.toLocaleString('bn-BD')} টাকায় সীমিত হবে` }
    else redeemHint = `${redeemPoints.toLocaleString('bn-BD')} টোকেন = ${redeemTakaPreview.toLocaleString('bn-BD')} টাকা ছাড়`
  }
  const pointsDiscount = redeemTakaPreview

  // জোনের মিনিমাম-অর্ডার — ক্লায়েন্টেই আগে-যাচাই (আগে শুধু সার্ভার রিজেক্ট করত,
  // কাস্টমার শেষ মুহূর্তে 'অর্ডার গ্রহণ হয়নি' লাল টোস্ট খেত)
  const zoneMinOrder = selZone ? Number(selZone.minOrder) : Number(deliveryCfg?.outsideMinOrder ?? 0)
  const effectiveSpend = subtotal + (tokenTokens > 0 ? Math.floor(tokenTokens / redeemRate) : 0)
  const minOrderShort = zoneMinOrder > 0 && effectiveSpend < zoneMinOrder

  // ডিল-ফ্রি-ডেলিভারি — কার্টে অন্তত একটি ডিল-পণ্য থাকলে ডেলিভারি ফ্রি (প্রিভিউ; চূড়ান্ত হিসাব সার্ভার করবে)
  const dealFreeDelivery = cart.items.some((i) => i.dealFreeDelivery === true)
  const deliveryFinal = dealFreeDelivery || (couponInfo?.valid && couponInfo.freeDelivery) ? 0 : deliveryPreview
  const grandTotal = Math.max(subtotal + deliveryFinal - couponDiscount - pointsDiscount, 0)
  const outsideLabel = deliveryCfg?.outsideLabel ?? 'জোনের বাইরে'

  // টোকেন-অনলি পণ্যের জন্য কাটা হবে এমন টোকেন + ব্যালেন্স যথেষ্ট কি না (UX-ওয়ার্নিং; সত্য হিসাব সার্ভার করে)
  const tokenShort = tokenTokens > 0 && pointsBalance < tokenTokens + redeemPoints

  const staleTokenLine = activeTokenDeals != null && cart.items.some((i) => i.tokenOnly && !activeTokenDeals.some((d) => d.pid === i.productId))

  // অর্ডার-বাটন ডিসেবল — মোবাইল-স্টিকি বার ও সামারি দুই জায়গায় একই নিয়ম
  const orderDisabled = !cart.items.length || !locId || placing || tokenShort || minOrderShort || staleTokenLine || Boolean(user && !user.isVerified && (secQs.length === 0 || !secAnswer.trim()))

  // ফ্রি-ডেলিভারি প্রগ্রেস — "৳X আর কিনলেই ফ্রি ডেলিভারি" (টাকা বা টোকেন যে-থ্রেশহোল্ডই বাকি থাকুক)
  const fdTkRemain = fdMinTk > 0 ? Math.max(0, fdMinTk - subtotal) : null
  const fdTokenRemain = fdMinTokens > 0 ? Math.max(0, fdMinTokens - tokenTokens) : null

  const applyCoupon = async (): Promise<void> => {
    if (!couponInput.trim()) return
    try {
      const res = await apiFetch<{ valid: boolean; message: string; discount: number; freeDelivery: boolean; code: string }>('/api/coupons/validate', { body: { code: couponInput.trim(), subtotal: effectiveSpend } })
      setCouponInfo(res.valid
        ? { code: res.code, discount: res.discount, freeDelivery: res.freeDelivery, message: res.message, valid: true }
        : { code: '', discount: 0, freeDelivery: false, message: res.message, valid: false })
    } catch (e) {
      setCouponInfo({ code: '', discount: 0, freeDelivery: false, message: e instanceof ApiError ? e.message : 'কুপন যাচাই ব্যর্থ — নেট চেক করুন', valid: false })
    }
  }

  const saveLocation = async (): Promise<void> => {
    if (!newLoc.label.trim()) { toast('ঠিকানার নাম লিখুন (বাড়ি/দোকান)', 'err'); return }
    if (newLoc.label.trim().length > 40) { toast('ঠিকানার নাম সর্বোচ্চ ৪০ অক্ষর — ছোট করুন', 'err'); return }
    if (newLoc.address.trim().length < 5) { toast('ঠিকানা লিখুন — ম্যাপে পিন বসালে অটো-আসে', 'err'); return }
    if (!(newLoc.lat >= 20.5 && newLoc.lat <= 26.7 && newLoc.lng >= 88.0 && newLoc.lng <= 92.7)) {
      toast('পিন বাংলাদেশের বাইরে — সঠিক জায়গায় পিন বসান', 'err'); return
    }
    const phoneTrim = newLoc.receiverPhone.trim()
    if (phoneTrim.length > 20) { toast('প্রাপকের ফোন নম্বর খুব বড় (সর্বোচ্চ ২০ অক্ষর)', 'err'); return }
    const row = await insertRemote('customer_locations', {
      customerId: user?.id ?? '',
      label: newLoc.label.trim(),
      address: newLoc.address.trim(),
      lat: newLoc.lat, lng: newLoc.lng, isDefault: locations.length === 0, isVerified: false,
      ...(newLoc.landmarkNote.trim() ? { landmarkNote: newLoc.landmarkNote.trim().slice(0, 500) } : { landmarkNote: '' }),
      ...(newLoc.receiverName.trim() ? { receiverName: newLoc.receiverName.trim() } : { receiverName: '' }),
      ...(phoneTrim ? { receiverPhone: phoneTrim } : { receiverPhone: '' }),
      ...(typeof newLoc.accuracy === 'number' && Number.isFinite(newLoc.accuracy) ? { accuracy: newLoc.accuracy } : {}),
    })
    setLocId(String(row.id))
    setLocForm(false)
    void reload()
    toast('লোকেশন সেভ হয়েছে — ম্যাপ-পিনসহ')
  }

  /** বাতিল হওয়া অর্ডারের কার্ট হুবহু ফেরত — স্ন্যাপশট থেকে (ক্লোন-ফর্ম + ডিল-দাম সহ)।
   *  আগে ক্যাটালগ থেকে পুনঃনির্মাণ হতো — ডিল/টোকেন-ফর্ম হারিয়ে ভুল দামে ফিরত আসত। */
  const restoreCartSnapshot = async (snap: CartItem[]): Promise<void> => {
    try {
      await cart.clear()
      for (const it of snap) await cart.add(it)
    } catch { /* নীরব */ }
  }

  const placeOrder = async (): Promise<void> => {
    if (!cart.items.length || !locId || !user) return
    setPlacing(true)
    setPlaceError(null)
    // স্ন্যাপশট — সার্ভার-রিজেক্ট হলে কার্ট হুবহু এই রূপেই ফেরত যায়
    const cartSnapshot = [...cart.items]
    try {
      const needVerify = !user.isVerified
      // সার্ভার হুক সর্বোচ্চ ১২৮ অক্ষর নেয় — newId() একাই ৩৬ অক্ষর, নিরাপদ
      const idemKey = newId()
      const items = cart.items.map((i: CartItem) => ({
        productId: i.productId,
        variantId: i.variantId || null, // '' হলে null — ভ্যারিয়েন্ট-বিহীন পণ্য
        quantity: i.quantity,
        // ক্লোন-ফর্ম (রুপ ২) — এই লাইন টোকেনে কাটা হবে; সার্ভার যাচাই করে টোকেন-ডিল চালু কি না
        paidWithTokens: i.tokenOnly === true,
      }))
      // কুপন সাবমিটের সময় আবার যাচাই — টাইপ করার পর মেয়াদ/সীমা শেষ হলে পুরো
      // অর্ডার রিজেক্ট না খেয়ে কুপনটা বাদ দিয়ে অর্ডার চলবে
      let couponCode = couponInfo?.valid && couponInfo.code ? couponInfo.code : null
      if (couponCode && typeof navigator !== 'undefined' && navigator.onLine !== false) {
        try {
          const res = await apiFetch<{ valid: boolean; message: string }>('/api/coupons/validate', { body: { code: couponCode, subtotal: effectiveSpend } })
          if (!res.valid) { couponCode = null; toast(`কুপন আর চলছে না (${res.message}) — ছাড়া অর্ডার হবে`, 'err') }
        } catch { /* অফলাইন — সার্ভার যাইহোক যাচাই করবে */ }
      }
      const result = await insertRemote('orders', {
        customerId: user.id, idempotencyKey: idemKey, paymentMethod: payMethod,
        locationId: locId, zoneId: zoneId || undefined, items, status: 'PENDING', orderNo: 'local-pending',
        notes: null,
        ...(couponCode ? { couponCode } : {}),
        ...(pointsCfg?.enabled && moneySubtotal > 0 && redeemPoints >= minRedeem && redeemPoints <= pointsBalance ? { redeemPoints } : {}),
        ...(needVerify && secAnswer.trim() ? { securityAnswer: secAnswer.trim() } : {}),
      })
      // সিঙ্কের আগেও অর্ডার-কার্ডে আইটেম দেখাতে লোকাল order_items-এ placeholder বসানো —
      // সার্ভারের আসল রো এলে (localPlaceholder ফিল্টার) ওগুলো সরে যায়
      try {
        const ldb = getDb()
        const nowIso = new Date().toISOString()
        await ldb.order_items.bulkPut(cart.items.map((i: CartItem) => ({
          id: newId(), orderId: result.id, productId: i.productId, variantId: i.variantId || null,
          productNameSnapshot: i.productTitle, quantity: i.quantity, unitName: i.unitName,
          unitPrice: String(i.unitPrice), lineTotal: String(i.unitPrice * i.quantity),
          savingsAmount: String(Math.max(Number(i.retailPrice ?? 0) - i.unitPrice, 0) * i.quantity),
          localPlaceholder: true, createdAt: nowIso, updatedAt: nowIso,
        })))
      } catch { /* placeholder ব্যর্থ হলেও অর্ডার আটকায় না */ }
      await cart.clear()

      // অনলাইন হলে এখনই নিশ্চিত ফ্লাশ — runSync অন্য চক্রে ব্যস্ত থাকলে ('skipped')
      // অপেক্ষা করে আবার; সফল হলে সার্ভারের RZQ-নম্বর+হিসাব তাৎক্ষণিক দেখা যায়।
      if (typeof navigator !== 'undefined' && navigator.onLine !== false) {
        for (let i = 0; i < 3; i++) {
          const r = await runSync().catch(() => 'failed' as const)
          if (r !== 'skipped') break
          await new Promise((res) => setTimeout(res, 400))
        }
      }

      const db = getDb()
      let row: SyncRow | undefined
      try { row = await db.orders.get(String(result.id)) } catch { /* ignore */ }
      const no = String(row?.orderNo ?? '')
      const synced = Boolean(no && no !== 'local-pending')

      if (!synced) {
        // ফ্লাশ হয়নি — সার্ভার-বাতিল (স্টক/উত্তর/ব্যালেন্স) না নেটওয়ার্ক-সমস্যা আলাদা করা
        const entries = (await db.outbox.where('table').equals('orders').toArray()) as { id: string; rowId: string; lastError?: string; deadAt?: number; errKind?: string }[]
        const entry = entries.find((e) => String(e.rowId) === String(result.id))
        const online = typeof navigator === 'undefined' || navigator.onLine !== false
        // errKind='rejected' = সার্ভার সত্যিই বাতিল করেছে; পুরনো এন্ট্রিতে রেজেক্স-ফলব্যাক
        const netFail = entry?.errKind === 'rejected'
          ? false
          : entry?.errKind === 'network'
            ? true
            : !entry?.lastError
            ? true
            : /নেটওয়ার্ক|অফলাইন|দ্রুত|সমস্যা হয়েছে|timeout|Failed to fetch|NetworkError|aborted/i.test(entry.lastError)
        if (online && entry?.lastError && !netFail) {
          // সার্ভার সত্যিই বাতিল করেছে — মিথ্যা 'গ্রহণ হয়েছে' দেখানো হবে না:
          // ভুল অর্ডার-রো + আউটবক্স এন্ট্রি মুছে কার্ট ফেরত দিয়ে কারণ দেখানো।
          try {
            await db.orders.delete(String(result.id))
            await db.outbox.delete(String(entry.id))
            await restoreCartSnapshot(cartSnapshot)
          } catch { /* ignore */ }
          toast('অর্ডার গ্রহণ হয়নি', 'err')
          setPlaceError(String(entry.lastError))
          setPlacing(false)
          void refresh()
          return
        }
      }

      // সফল সিঙ্ক — আসল নম্বর; অফলাইন/নেট-সমস্যা — নিরাপদে আউটবক্সে আছে, নেট এলেই হবে
      // ইনটেন্ট-অ্যানালিটিক্স শুধু গ্রহণ হলে (আগে রিজেক্ট-হওয়া অর্ডারও PURCHASE গুনত)
      for (const i of cart.items) void enqueueIntent('PURCHASE', i.productId, { total: subtotal, quantity: i.quantity })
      const shown = (row ?? result) as SyncRow
      setPlaced(true)
      setPlacedNo(no && no !== 'local-pending' ? no : '')
      setPlacedOtp(typeof row?.deliveryOtp === 'string' ? String(row.deliveryOtp) : '')
      setEarnedPoints(Math.max(0, Math.trunc(Number(shown.pointsEarned ?? 0))))
      void refresh()
    } catch (e) {
      toast(e instanceof Error ? e.message : 'অর্ডার ব্যর্থ — আবার চেষ্টা করুন', 'err')
    }
    setPlacing(false)
  }

  // ─── সাকসেস স্ক্রিন ───
  if (placed) {
    return (
      <div className="mx-auto max-w-md rounded-xl border border-green-200 bg-white p-8 text-center shadow-sm">
        <p className="text-5xl">✅</p>
        <h1 className="mt-3 text-lg font-extrabold text-green-700">অর্ডার গ্রহণ হয়েছে!</h1>
        {placedNo ? (
          <p className="mt-1 text-sm text-neutral-600">অর্ডার নম্বর: <b className="font-mono">{placedNo}</b></p>
        ) : (
          <p className="mt-1 text-sm text-neutral-600">অর্ডার সংরক্ষিত — নেট এলেই সার্ভারে সিঙ্ক হয়ে <b className="font-mono">RZQ-…</b> নম্বর বসবে</p>
        )}
        {/* ডেলিভারি OTP — সাথে সাথেই বড় করে দেখানো, ডেলিভারি ম্যানকে এটাই দিতে হবে */}
        {placedOtp ? (
          <div className="mt-4 rounded-xl border border-teal-300 bg-teal-50 px-4 py-3">
            <p className="text-xs font-extrabold text-teal-800">ডেলিভারি OTP</p>
            <p className="mt-0.5 font-mono text-3xl font-extrabold tracking-[0.35em] text-teal-900">{placedOtp}</p>
            <p className="mt-1 text-xs leading-tight text-teal-700/80">ডেলিভারি ম্যানকে এই কোডটি দেখান বা বলুন — তারপরই ডেলিভারি সম্পন্ন হবে</p>
          </div>
        ) : (
          <p className="mt-2 text-xs text-neutral-500">অফলাইনে থাকলেও নেট এলেই সিঙ্ক হবে। ডেলিভারি OTP সিঙ্ক হলে <Link href="/orders" className="font-semibold text-teal-700 underline">অর্ডার-পেজে</Link> দেখা যাবে।</p>
        )}
        {/* Hormozi-লুপ: সাকসেস মোমেন্ট = রেফারেল শেয়ারের সেরা সময় — ERP থেকে টগল+টেক্সট */}
        {referralCfg?.enabled !== false && user?.referralCode && (
          <div className="mt-5 rounded-xl border border-amber-200 bg-amber-50 p-3 text-left">
            <p className="text-xs font-bold text-amber-800">{referralCfg?.successNote ?? '🎁 বন্ধুকে রিজকোর লিংক দিন — তার প্রথম ডেলিভারিতে দুজনের ব্যালেন্সেই টোকেন বোনাস ঢুকবে'}</p>
            <button
              className="mt-2 w-full rounded-lg bg-amber-500 py-2 text-xs font-bold text-white hover:bg-amber-600"
              onClick={() => { void navigator.clipboard?.writeText(`${window.location.origin}/login?ref=${user.referralCode}`); toast('রেফারেল লিংক কপি হয়েছে!') }}
            >
              রেফারেল লিংক কপি করুন ({user.referralCode})
            </button>
          </div>
        )}
        {/* Hormozi loyalty — অর্ডারে পয়েন্ট অর্জিত (ERP থেকে লেবেল+রেট কাস্টমাইজেবল) */}
        {earnedPoints > 0 && (
          <div className="mt-3 rounded-xl border border-teal-200 bg-teal-50 p-3 text-left">
            <p className="text-xs font-bold text-teal-800">{(pointsCfg?.earnedNote ?? '🎁 এই অর্ডারে আপনি {points} রিজকো টোকেন পেয়েছেন — পরের অর্ডারে টাকায় বদলান!').split('{points}').join(earnedPoints.toLocaleString('bn-BD'))}</p>
            <Link href="/account" className="mt-1 inline-block text-[11px] font-semibold text-teal-700 underline">টোকেন ব্যালেন্স দেখুন →</Link>
          </div>
        )}
        <div className="mt-4 flex gap-2">
          <Link href="/orders" className="flex-1 rounded-lg bg-teal-600 py-2.5 text-sm font-bold text-white hover:bg-teal-700">অর্ডার ট্র্যাক করুন</Link>
          <Link href="/products" className="flex-1 rounded-lg border border-neutral-300 py-2.5 text-sm font-bold text-neutral-600 hover:bg-neutral-50">আরও কিনুন</Link>
        </div>
      </div>
    )
  }

  if (status === 'loading' || status === 'guest') {
    return <p className="animate-pulse py-16 text-center text-sm text-neutral-500">লোড হচ্ছে…</p>
  }

  return (
    <div className="mx-auto max-w-4xl space-y-4">
      <h1 className="text-lg font-extrabold text-neutral-800">চেকআউট</h1>

      {placeError && (
        <div className="rounded-xl border border-red-200 bg-red-50 p-4">
          <p className="text-sm font-bold text-red-700">⚠ অর্ডার গ্রহণ করা হয়নি</p>
          <p className="mt-1 text-sm text-red-600">কারণ: {placeError}</p>
          <p className="mt-1 text-xs text-neutral-500">আপনার কার্ট ফিরিয়ে দেওয়া হয়েছে — সমস্যা ঠিক করে আবার অর্ডার করুন।</p>
          <button className="mt-2 rounded-lg bg-red-600 px-4 py-2.5 text-xs font-bold text-white hover:bg-red-700" onClick={() => setPlaceError(null)}>বুঝেছি</button>
        </div>
      )}

      <div className="grid gap-4 lg:grid-cols-[1fr_320px]">
        {/* ফর্ম */}
        <div className="space-y-4">
          {/* আইটেম প্রিভিউ */}
          <section className="rounded-xl border border-neutral-200 bg-white p-4 shadow-sm">
            <h2 className="mb-2 text-sm font-bold">আপনার পণ্য ({count.toLocaleString('bn-BD')})</h2>
            <ul className="divide-y divide-neutral-100">
              {cart.items.map((i) => {
                const p = products.find((x) => String(x.id) === i.productId)
                const imgs = Array.isArray(p?.imagesJson) ? (p?.imagesJson as string[]) : []
                return (
                  <li key={i.id} className="flex items-center gap-3 py-2">
                    <span className="relative h-12 w-12 flex-none items-center justify-center overflow-hidden rounded-lg bg-neutral-100 flex">
                      {imgs[0] ? (
                        <Image src={imgs[0]} alt="" fill sizes="48px" className="h-full w-full object-cover" />
                      ) : <b className="text-neutral-400">{i.productTitle.charAt(0)}</b>}
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium">
                        {i.productTitle}
                        {i.tokenOnly && (
                          <span className="ml-1.5 inline-block rounded bg-teal-100 px-1.5 py-0.5 align-middle text-[10px] font-bold text-teal-700">🎟 টোকেনে</span>
                        )}
                      </p>
                      <p className="text-xs text-neutral-500">{i.unitName} × {i.quantity.toLocaleString('bn-BD')}</p>
                    </div>
                    <b className="text-sm text-teal-700">
                      {i.tokenOnly ? `🎟 ${tokenAmt(i.unitPrice * redeemRate * i.quantity)}` : taka(i.unitPrice * i.quantity)}
                    </b>
                  </li>
                )
              })}
            </ul>
          </section>

          {/* লোকেশন */}
          <section className="rounded-xl border border-neutral-200 bg-white p-4 shadow-sm">
            <h2 className="mb-2 text-sm font-bold">ডেলিভারি লোকেশন</h2>
            <select className={inputCls} value={locId} onChange={(e) => setLocId(e.target.value)}>
              {locations.length === 0 && <option value="">লোকেশন নেই — নিচে যোগ করুন</option>}
              {locations.map((l) => <option key={String(l.id)} value={String(l.id)}>{String(l.label)} — {String(l.address ?? '')}</option>)}
            </select>
            {!locForm ? (
              <button
                className="mt-1.5 text-xs font-semibold text-teal-700 hover:underline"
                onClick={() => {
                  // নতুন পিন বর্তমান লোকেশনের কাছে খুলুক — ঢাকা-সেন্টার নয়
                  const cur = locations.find((l) => String(l.id) === locId)
                  if (cur && Number(cur.lat) && Number(cur.lng)) setNewLoc({ label: '', address: '', landmarkNote: '', lat: Number(cur.lat), lng: Number(cur.lng), receiverName: '', receiverPhone: '', accuracy: typeof cur.accuracy === 'number' ? cur.accuracy : null })
                  setLocForm(true)
                }}
              >+ নতুন লোকেশন যোগ করুন (ম্যাপে পিন বসিয়ে)</button>
            ) : (
              <div className="mt-2 space-y-1.5 rounded-lg bg-neutral-50 p-3">
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  <input className={inputCls} placeholder="লেবেল (বাড়ি/দোকান)" value={newLoc.label} onChange={(e) => setNewLoc({ ...newLoc, label: e.target.value })} />
                  <input className={inputCls} placeholder="ল্যান্ডমার্ক (ঐচ্ছিক)" value={newLoc.landmarkNote} onChange={(e) => setNewLoc({ ...newLoc, landmarkNote: e.target.value })} />
                </div>
                {/* ম্যাপ পিকার — GPS/সার্চ/ট্যাপ দিয়ে ঠিক জায়গা বাছুন */}
                <MapPicker lat={newLoc.lat} lng={newLoc.lng} onChange={(la, ln, opts) => setNewLoc((prev) => ({ ...prev, lat: la, lng: ln, ...(opts?.forceAddress ? { address: opts.forceAddress } : opts?.autoAddress && !prev.address.trim() ? { address: opts.autoAddress } : {}), ...(opts && 'accuracy' in opts ? { accuracy: typeof opts.accuracy === 'number' ? opts.accuracy : null } : {}) }))} height={220} />
                <textarea className={inputCls} rows={2} placeholder="ঠিকানা (ম্যাপ থেকে অটো-আসে — বাসা/ফ্ল্যাট নম্বর যোগ করুন)" value={newLoc.address} onChange={(e) => setNewLoc({ ...newLoc, address: e.target.value })} />
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  <input className={inputCls} placeholder="প্রাপকের নাম (ঐচ্ছিক)" value={newLoc.receiverName} onChange={(e) => setNewLoc({ ...newLoc, receiverName: e.target.value })} />
                  <input className={inputCls} placeholder="প্রাপকের ফোন (ঐচ্ছিক)" inputMode="numeric" value={newLoc.receiverPhone} onChange={(e) => setNewLoc({ ...newLoc, receiverPhone: e.target.value })} />
                </div>
                <button className={`${btnCls} w-full`} onClick={() => void saveLocation()}>লোকেশন সেভ করুন</button>
                <button className="text-xs font-semibold text-red-500 hover:underline" onClick={() => setLocForm(false)}>বাতিল</button>
              </div>
            )}

            <label className="mb-1 mt-3 block text-xs font-semibold text-neutral-600">জোন (ডেলিভারি চার্জ) — ঠিকানা অনুযায়ী অটো-বাছাই</label>
            <select
              className={inputCls}
              value={zoneId}
              onChange={(e) => { zoneTouchedRef.current = true; setZoneId(e.target.value) }}
            >
              {zones.map((z) => <option key={String(z.id)} value={String(z.id)}>{String(z.name)} — চার্জ {taka(z.deliveryCharge)}{Number(z.freeDeliveryThreshold) > 0 ? ` (${taka(z.freeDeliveryThreshold)}+ অর্ডারে ফ্রি)` : ''}{Number(z.minOrder) > 0 ? ` · সর্বনিম্ন ${taka(z.minOrder)}` : ''}</option>)}
              {!outsideZone ? null : <option value="">{outsideLabel} — চার্জ {taka(deliveryCfg?.outsideCharge ?? 0)}</option>}
            </select>
            <p className="mt-1 text-[11px] text-neutral-400">
              {outsideZone
                ? `📍 আপনার ঠিকানা কোনো ডেলিভারি-জোনে পড়েনি — ${outsideLabel} চার্জ ${taka(deliveryCfg?.outsideCharge ?? 0)} লাগবে।`
                : `✅ ঠিকানা অনুযায়ী জোন স্বয়ংক্রিয়ভাবে নির্বাচিত: ${String(selZone?.name ?? '')} — চার্জ অটো যোগ হবে।`}
            </p>
          </section>

          {/* পেমেন্ট — বাকি খাতা ও ওয়ালেট-পেমেন্ট বাদ; শুধু ক্যাশ অন ডেলিভারি */}
          <section className="rounded-xl border border-neutral-200 bg-white p-4 shadow-sm">
            <h2 className="mb-2 text-sm font-bold">পেমেন্ট মেথড</h2>
            <button
              type="button"
              onClick={() => setPayMethod('COD')}
              className="w-full rounded-lg border-2 border-teal-600 bg-teal-50 p-3 text-left transition"
            >
              <p className="text-sm font-bold text-teal-700">💵 ক্যাশ অন ডেলিভারি</p>
              <p className="mt-0.5 text-xs text-neutral-500">পণ্য হাতে পেয়ে OTP যাচাই করে টাকা দিন</p>
            </button>
            <p className="mt-2 text-xs text-neutral-400">✔ ১০০% নিরাপদ — পণ্য হাতে পেয়ে OTP যাচাই করে টাকা দিন।</p>
          </section>

          {/* প্রথম-অর্ডার ভেরিফিকেশন */}
          {user && !user.isVerified && (
            <section className="rounded-xl border border-amber-200 bg-amber-50/70 p-4">
              <p className="text-sm font-bold text-amber-800">প্রথম অর্ডার — ভেরিফিকেশন (OTP নেই)</p>
              {secQs.length > 0 ? (
                <>
                  <p className="mt-1 text-xs text-amber-700">{secQs[0]?.question}</p>
                  <input className={`${inputCls} mt-1.5`} placeholder="আপনার উত্তর" value={secAnswer} onChange={(e) => setSecAnswer(e.target.value)} />
                </>
              ) : (
                <p className="mt-1 text-xs text-amber-700">
                  আগে প্রোফাইলে সিকিউরিটি প্রশ্ন সেট করুন — <Link href="/account" className="font-semibold underline">প্রোফাইলে যান</Link>
                  <button type="button" onClick={() => void fetchSecQs()} className="ml-2 rounded border border-amber-400 px-1.5 py-0.5 font-semibold hover:bg-amber-100">আবার চেষ্টা</button>
                </p>
              )}
            </section>
          )}
        </div>

        {/* সামারি */}
        <aside className="h-fit space-y-3 rounded-xl border border-neutral-200 bg-white p-4 shadow-sm lg:sticky lg:top-36">
          <h2 className="text-sm font-bold">অর্ডার সামারি</h2>
          {/* ফ্রি-ডেলিভারি প্রগ্রেস বার — কতটুকু বাকি বোঝায় (ERP থ্রেশহোল্ড: X ৳ বা X টোকেন) */}
          {!minSpendFree && (fdTkRemain != null || fdTokenRemain != null) && (
            <div className="rounded-lg border border-green-200 bg-green-50/70 px-3 py-2">
              <p className="text-xs font-bold text-green-800">
                {fdTkRemain != null && fdTkRemain > 0 && <>🚚 <b>{taka(fdTkRemain)}</b> আর কিনলেই ফ্রি ডেলিভারি{fdTokenRemain != null && fdTokenRemain > 0 ? ' (বা টোকেনে)' : ''}</>}
                {fdTkRemain != null && fdTkRemain > 0 && fdTokenRemain != null && fdTokenRemain > 0 && <br />}
                {fdTokenRemain != null && fdTokenRemain > 0 && <>🎟 আর <b>{tokenAmt(fdTokenRemain)}</b> টোকেন-পণ্য কিনলেই ফ্রি ডেলিভারি</>}
              </p>
              <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-green-100">
                <div
                  className="h-full rounded-full bg-green-500 transition-all"
                  style={{ width: `${Math.min(100, fdTkRemain != null && fdMinTk > 0 ? (subtotal / fdMinTk) * 100 : fdMinTokens > 0 && tokenTokens > 0 ? (tokenTokens / fdMinTokens) * 100 : 0)}%` }}
                />
              </div>
            </div>
          )}
          {minSpendFree && <p className="rounded-lg bg-green-50 px-3 py-1.5 text-xs font-bold text-green-700">🎉 ফ্রি ডেলিভারি আনলক হয়েছে!</p>}
          <div className="space-y-1.5 text-sm">
            <div className="flex justify-between"><span className="text-neutral-500">সাবটোটাল</span><b>{taka(subtotal)}</b></div>
            {tokenTokens > 0 && (
              <div className="flex justify-between text-teal-700"><span>🎟 টোকেন-অনলি পণ্য</span><b>{tokenAmt(tokenTokens)}</b></div>
            )}
            <div className="flex justify-between"><span className="text-neutral-500">ডেলিভারি চার্জ{selZone ? ` (${String(selZone.name)})` : ` (${outsideLabel})`}</span><b>{deliveryFinal === 0 && selZone ? 'ফ্রি 🎉' : taka(deliveryFinal)}</b></div>
            {dealFreeDelivery && <p className="text-[11px] font-semibold text-green-600">⚡ ডিলে ফ্রি ডেলিভারি</p>}
            {couponDiscount > 0 && <div className="flex justify-between text-green-700"><span>কুপন ({couponInfo?.code})</span><b>-{taka(couponDiscount)}</b></div>}
            {pointsDiscount > 0 && <div className="flex justify-between text-teal-700"><span>টোকেন ছাড় ({redeemPoints.toLocaleString('bn-BD')} টোকেন)</span><b>-{taka(pointsDiscount)}</b></div>}
            <div className="flex justify-between text-green-700"><span>সাশ্রয় (বাজার দামের তুলনায়)</span><b>{taka(savings)}</b></div>
            <div className="flex justify-between border-t border-neutral-200 pt-2 text-base"><span className="font-bold">সর্বমোট</span><b className="text-teal-700">{taka(grandTotal)}</b></div>
          </div>

          {/* কুপন */}
          <div>
            <div className="flex gap-1.5">
              <input
                className={inputCls}
                placeholder="কুপন কোড (যেমন EID50)"
                value={couponInput}
                onChange={(e) => { setCouponInput(e.target.value.toUpperCase()); setCouponInfo(null) }}
                onKeyDown={(e) => { if (e.key === 'Enter') void applyCoupon() }}
              />
              <button className={`${btnCls} shrink-0 px-4`} disabled={!couponInput.trim()} onClick={() => void applyCoupon()}>প্রয়োগ</button>
            </div>
            {couponInfo && <p className={`mt-1 text-xs ${couponInfo.valid ? 'text-green-700' : 'text-red-600'}`}>{couponInfo.message}</p>}
          </div>

          {/* টোকেন বদলানো — Hormozi loyalty (X টোকেন = ১ টাকা)। সব-টোকেন কার্টে (টাকা-লাইন ০)
              সার্ভার-ক্যাপ ০ হয় — আগে বদলানো পাঠালে পুরো অর্ডার রিজেক্ট খেত, তাই বক্স লুকায় */}
          {pointsCfg?.enabled && (
            <div className="rounded-lg border border-teal-200 bg-teal-50/60 p-2.5">
              <div className="flex items-center justify-between">
                <p className="text-xs font-bold text-teal-800">🎁 রিজকো টোকেন</p>
                <p className="text-xs font-semibold text-teal-700">ব্যালেন্স: {pointsBalance.toLocaleString('bn-BD')} টোকেন</p>
              </div>
              <p className="mt-0.5 text-[10px] text-neutral-500">{redeemRate.toLocaleString('bn-BD')} টোকেন = ১ টাকা · ন্যূনতম {minRedeem.toLocaleString('bn-BD')} টোকেন · সর্বোচ্চ {redeemCapPct}% ছাড়</p>
              {moneySubtotal === 0 && (
                <p className="mt-1 text-[11px] font-semibold text-teal-700">এই অর্ডারের সব পণ্য টোকেনে হলে টোকেন-ছাড় প্রযোজ্য নয়</p>
              )}
              {moneySubtotal > 0 && pointsBalance >= minRedeem && (
                <div className="mt-1.5 flex gap-1.5">
                  <input
                    className={`${inputCls} min-w-0 flex-1 py-2`}
                    placeholder={`যত টোকেন বদলাতে চান (যেমন ${minRedeem.toLocaleString('bn-BD')})`}
                    inputMode="numeric"
                    value={redeemInput}
                    onChange={(e) => setRedeemInput(e.target.value.replace(/[^\d]/g, ''))}
                  />
                  <button type="button" className="shrink-0 rounded-lg border border-teal-600 px-3 py-2 text-xs font-bold text-teal-700 hover:bg-teal-600 hover:text-white" onClick={() => setRedeemInput(String(Math.min(pointsBalance, Math.max(minRedeem, Math.floor((subtotal * redeemCapPct / 100) * redeemRate)))))}>
                    সব বদলান
                  </button>
                </div>
              )}
              {redeemHint && <p className={`mt-1 text-[11px] font-medium ${pointsDiscount > 0 ? 'text-teal-700' : 'text-neutral-500'}`}>{redeemHint}</p>}
            </div>
          )}

          {/* টোকেন-অনলি পণ্য — অর্ডারে টোকেন কাটা হবে; ব্যালেন্স কম হলে অর্ডার আটকায় */}
          {tokenTokens > 0 && (
            <div className={`rounded-lg border p-2.5 ${tokenShort ? 'border-red-300 bg-red-50' : 'border-teal-200 bg-teal-50/60'}`}>
              <p className={`text-xs font-bold ${tokenShort ? 'text-red-700' : 'text-teal-800'}`}>
                🎟 এই অর্ডারে কাটা হবে: {tokenAmt(tokenTokens)} (টোকেন-অনলি পণ্য)
              </p>
              <p className="mt-0.5 text-[11px] text-neutral-500">ব্যালেন্স: {pointsBalance.toLocaleString('bn-BD')} টোকেন</p>
              {tokenShort && <p className="mt-0.5 text-[11px] font-bold text-red-600">⚠ টোকেন ব্যালেন্স যথেষ্ট নয় — ব্যালেন্স বাড়ান বা টোকেন-অনলি পণ্য সরান</p>}
            </div>
          )}

          <button
            className="rzq-btn-primary hidden w-full py-3 text-sm disabled:bg-neutral-300 lg:block"
            disabled={orderDisabled}
            onClick={() => void placeOrder()}
          >
            {placing ? 'অর্ডার হচ্ছে…' : `অর্ডার নিশ্চিত করুন — ${taka(grandTotal)}`}
          </button>
          {tokenShort && <p className="hidden text-center text-xs font-bold text-red-600 lg:block">⚠ টোকেন ব্যালেন্স যথেষ্ট নয় — অর্ডার নিশ্চিত করা যাবে না</p>}
          {minOrderShort && <p className="hidden text-center text-xs font-bold text-red-600 lg:block">⚠ এই জোনে সর্বনিম্ন অর্ডার {taka(zoneMinOrder)} — আর {taka(Math.max(0, zoneMinOrder - effectiveSpend))} যোগ করুন</p>}
          {staleTokenLine && <p className="hidden text-center text-xs font-bold text-red-600 lg:block">⚠ টোকেন-ডিল শেষ হয়ে গেছে — 🎟 চিহ্নিত পণ্য কার্ট থেকে সরিয়ে (টাকা-ফর্মে) আবার যোগ করুন</p>}
          <p className="text-center text-[11px] text-neutral-400">
            চূড়ান্ত দাম সার্ভার যাচাই করবে · {sync.status === 'offline' ? '⚠ অফলাইন — নেট এলেই সিঙ্ক হবে' : '✔ অনলাইন'}
          </p>
        </aside>
      </div>

      {/* মোবাইল স্টিকি CTA — সামারি স্ক্রলের একেবারে শেষে চলে যায় বলে বাটনটা সবসময় চোখের সামনে (বটম-নেভের উপরে) */}
      <div className="fixed inset-x-0 bottom-[calc(3.5rem+env(safe-area-inset-bottom))] z-30 border-t border-neutral-200 bg-white p-3 shadow-[0_-6px_16px_rgba(0,0,0,0.08)] lg:hidden">
        <button className="rzq-btn-primary w-full py-3 text-sm disabled:bg-neutral-300" disabled={orderDisabled} onClick={() => void placeOrder()}>
          {placing ? 'অর্ডার হচ্ছে…' : `অর্ডার নিশ্চিত করুন — ${taka(grandTotal)}`}
        </button>
        {tokenShort && <p className="mt-1 text-center text-xs font-bold text-red-600">⚠ টোকেন ব্যালেন্স যথেষ্ট নয়</p>}
        {minOrderShort && <p className="mt-1 text-center text-xs font-bold text-red-600">⚠ সর্বনিম্ন অর্ডার {taka(zoneMinOrder)} — আর {taka(Math.max(0, zoneMinOrder - effectiveSpend))} যোগ করুন</p>}
        {staleTokenLine && <p className="mt-1 text-center text-xs font-bold text-red-600">⚠ টোকেন-ডিল শেষ — 🎟 চিহ্নিত পণ্য সরিয়ে (টাকা-ফর্মে) আবার যোগ করুন</p>}
      </div>
    </div>
  )
}
