'use client'

/**
 * রিজকো — রাইডার অ্যাপ (§৫.২): অ্যাসাইনড অর্ডার, স্ট্যাটাস ফ্লো, OTP প্রুফ,
 * ব্যাকগ্রাউন্ড GPS ব্রেডক্রাম্ব (consent-ভিত্তিক — চালু করলেই শুধু ট্র্যাক হয়)
 */
import { useCallback, useEffect, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { useAuthStore } from '@/stores/auth'
import { apiFetch, ApiError } from '@/lib/api-client'
import { enqueue, makeRow } from '@/lib/sync/outbox'
import { STATUS_BN, STATUS_CLS, payBn } from '@/lib/format'
import { SyncBadge } from '@/components/sync-badge'
import { startSyncLoop } from '@/lib/sync/client'
import { useLiveSync } from '@/lib/realtime'
import { PinMap } from '@/components/shop/PinMap'

interface RiderOrder {
  id: string; orderNo: string; status: string; total: string; paymentMethod: string; customerId: string; updatedAt?: string; createdAt?: string
  customer?: { name?: string; phone?: string }
  location?: { label?: string; address?: string; lat?: number; lng?: number; receiverName?: string; receiverPhone?: string; landmarkNote?: string } | null
  // অর্ডারের সময়ের ঠিকানা-স্ন্যাপশট — সেভ-করা লোকেশন মুছলেও এগুলো থাকে
  shippingAddress?: string | null
  shippingLat?: number | null
  shippingLng?: number | null
  items?: { productNameSnapshot?: string; quantity?: number; unitName?: string }[]
}

/** ঠিকানা দেখানোর প্রয়োজনীয় তথ্য — লোকেশন মুছে গেলে স্ন্যাপশট ফলব্যাক */
function orderAddr(o: RiderOrder): { address: string | null; lat: number | null; lng: number | null } {
  return {
    address: o.location?.address ?? o.shippingAddress ?? null,
    lat: (o.location?.lat ?? o.shippingLat ?? null) as number | null,
    lng: (o.location?.lng ?? o.shippingLng ?? null) as number | null,
  }
}

const btn = 'rounded-lg bg-teal-600 px-3.5 py-2 text-sm font-semibold text-white hover:bg-teal-700 disabled:opacity-40'
const btn2 = 'rounded-lg border border-neutral-300 px-3 py-2 text-sm font-medium hover:bg-neutral-100'
const input = 'rounded-lg border border-neutral-300 px-3 py-2 text-base sm:text-sm'

export default function RiderApp() {
  const router = useRouter()
  const { status: authStatus, user, logout, init } = useAuthStore()
  const [orders, setOrders] = useState<RiderOrder[]>([])
  const [history, setHistory] = useState<RiderOrder[]>([])
  const [showHistory, setShowHistory] = useState(false)
  const [msg, setMsg] = useState<string | null>(null)
  const [otpFor, setOtpFor] = useState<string | null>(null)
  const [otp, setOtp] = useState('')
  const [tracking, setTracking] = useState(false)
  const [busy, setBusy] = useState(false)
  const watchId = useRef<number | null>(null)
  const lastPush = useRef(0)
  const ordersRef = useRef<RiderOrder[]>([]) // লোকাল তালিকার মিরর — ডেল্টা মার্জ এখান থেকেই
  const sinceRef = useRef<string>('') // ডেল্টা ওয়াটারমার্ক — শুধু বদলানো অর্ডার আসে
  const activeCountRef = useRef<number | null>(null)

  const load = useCallback(async () => {
    try {
      // প্রথমবার ফুল, পরেরবার ডেল্টা (?since=) — real-time পোলিং সস্তা ও দ্রুত
      const isDelta = sinceRef.current !== ''
      const q = new URLSearchParams({ mine: '1', take: '50' })
      if (isDelta) q.set('since', sinceRef.current)
      const res = await apiFetch<{ orders: RiderOrder[]; serverTime?: string }>('/api/admin/orders?' + q.toString())
      // মার্জ — বদলানো অর্ডার ঢোকাও, বাকি রাখো (অর্ডার হার্ড-ডিলিট হয় না); হিস্ট্রি/বীপও এই merged তালিকা থেকেই
      let merged: RiderOrder[]
      if (isDelta) {
        const map = new Map(ordersRef.current.map((o) => [o.id, o]))
        for (const o of res.orders) map.set(o.id, o)
        merged = [...map.values()].sort((a, b) => String(b.updatedAt ?? b.createdAt ?? '').localeCompare(String(a.updatedAt ?? a.createdAt ?? '')))
      } else {
        merged = res.orders
      }
      ordersRef.current = merged
      setOrders(merged)
      // ওয়াটারমার্ক — ৫ সেকেন্ড সেফটি-মার্জিন (ঘড়ি স্কিউ ঢেকে দিতে), নইলে বদল স্কিপ হয়
      if (res.serverTime) sinceRef.current = new Date(new Date(res.serverTime).getTime() - 5000).toISOString()

      // হিস্ট্রি — আগের এন্ট্রি রেখে merged থেকে id-ভিত্তিক মার্জ (ডেল্টায় হিস্ট্রি আর ছোট হয় না)
      setHistory((prev) => {
        const map = new Map(prev.map((h) => [h.id, h]))
        for (const o of merged) if (['DELIVERED', 'FAILED', 'RETURNED', 'CANCELLED'].includes(o.status)) map.set(o.id, o)
        return [...map.values()].sort((a, b) => String(b.updatedAt ?? b.createdAt ?? '').localeCompare(String(a.updatedAt ?? a.createdAt ?? ''))).slice(0, 20)
      })

      // নতুন অ্যাসাইন হলে বাজাও (ভিব্রেশন+বীপ) — গণনা merged লোকাল তালিকা থেকে (ডেল্টা রো-তে ভুল বীপ নয়);
      // প্রথম লোডে (activeCountRef null) বীপ হয় না — আগে পেজ খুললেই পুরনো অ্যাসাইনমেন্টে বীপ বাজত
      const active = merged.filter((o) => ['ASSIGNED', 'PICKED_UP', 'ON_THE_WAY'].includes(o.status)).length
      if (activeCountRef.current !== null && active > activeCountRef.current) {
        try { navigator.vibrate?.([200, 100, 200]) } catch { /* সাপোর্ট নেই */ }
        try {
          const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
          if (Ctx) {
            const ac = new Ctx()
            const osc = ac.createOscillator()
            const gain = ac.createGain()
            osc.connect(gain); gain.connect(ac.destination)
            osc.frequency.value = 880; gain.gain.value = 0.08
            osc.start(); osc.stop(ac.currentTime + 0.25)
          }
        } catch { /* সাপোর্ট নেই */ }
      }
      activeCountRef.current = active
    } catch (e) {
      setMsg(e instanceof ApiError ? e.message : 'লোড ব্যর্থ')
    }
  }, [])

  useEffect(() => {
    startSyncLoop()
    void init() // সরাসরি /rider খুললেও সেশন হাইড্রেট হয় (নইলে loading-এ আটকায়)
    const t = setTimeout(() => void load(), 0)
    return () => clearTimeout(t)
  }, [load, init])

  useEffect(() => {
    if (authStatus === 'guest') router.push('/login')
  }, [authStatus])

  // রোল-গার্ড — কাস্টমার/অন্য রোল /rider খুললে হোমে ফেরত (আগে API-403 দেখে 'লোড ব্যর্থ' দেখাত)
  useEffect(() => {
    if (authStatus === 'authenticated' && user && user.role !== 'rider' && user.role !== 'super_admin') {
      router.replace('/')
    }
  }, [authStatus, user, router])

  // লাইভ — সিঙ্কে বদলানো ডেটা এলেই অটো-রিফ্রেশ (অ্যাডমিন অ্যাসাইন করলে সাথে সাথে দেখা যাবে)
  useLiveSync(() => { void load() }, 5000, [load])

  // ব্যাকআপ পোল — লাইভ ইভেন্ট মিস হলেও (খালি ডেল্টা/লুকানো ট্যাব) প্যানেল বাঁচে
  useEffect(() => {
    const iv = setInterval(() => { if (document.visibilityState === 'visible') void load() }, 12_000)
    return () => clearInterval(iv)
  }, [load])

  // ─── GPS ট্র্যাকার (consent টগল; অ্যাক্টিভ অর্ডার থাকলে অর্ডার আইডি যুক্ত) ────
  const activeOrder = orders.find((o) => ['ASSIGNED', 'PICKED_UP', 'ON_THE_WAY'].includes(o.status))
  // স্টেল-ক্লোজার ফিক্স — watchPosition কলব্যাক রেন্ডার-টাইমের activeOrder ধরে রাখত
  // (অর্ডার ডেলিভার্ড/রি-অ্যাসাইন হলেও পুরনো/ভুল orderId-তে ব্রেডক্রাম্ব যেত); ref দিয়ে লাইভ মান পড়ি
  const activeOrderRef = useRef<{ id: string | null }>({ id: null })
  useEffect(() => { activeOrderRef.current = { id: activeOrder?.id ?? null } }, [activeOrder])

  const toggleTracking = async () => {
    if (tracking) {
      if (watchId.current !== null && navigator.geolocation) navigator.geolocation.clearWatch(watchId.current)
      watchId.current = null
      setTracking(false)
      setMsg('GPS ট্র্যাকিং বন্ধ')
      return
    }
    if (!navigator.geolocation) { setMsg('এই ডিভাইসে GPS নেই'); return }
    // consent: টগল চাপাই সম্মতি (§৫.২) — শুধু রাইডার ডিউটি টাইমে
    watchId.current = navigator.geolocation.watchPosition(
      (pos) => {
        const now = Date.now()
        if (now - lastPush.current < 15_000) return // ১৫ সেকেন্ড মিনিমাম গ্যাপ — ব্যাট্রি বাঁচাতে
        lastPush.current = now
        const row = makeRow({})
        void enqueue({
          table: 'tracking_logs',
          op: 'insert',
          rowId: row.id as string,
          row: {
            id: row.id,
            orderId: activeOrderRef.current.id,
            lat: pos.coords.latitude,
            lng: pos.coords.longitude,
            accuracy: pos.coords.accuracy ?? null,
            speed: pos.coords.speed ?? null,
            source: 'RIDER_APP',
            recordedAt: new Date().toISOString(),
          },
          updatedAt: new Date().toISOString(),
        })
      },
      () => setMsg('GPS পারমিশন দিন'),
      { enableHighAccuracy: true, maximumAge: 10_000 },
    )
    setTracking(true)
    setMsg('GPS ট্র্যাকিং চালু — ডিউটি শেষে বন্ধ করুন')
  }

  const transition = async (orderId: string, next: string, otpVal?: string) => {
    // ডেলিভারি ব্যর্থ — কারণ নাও (কাস্টমার পাওয়া যায়নি / রাইডার রেজিক্ট করেছে / ঠিকানা খুঁজে পাওয়া যায়নি)
    let note: string | undefined
    if (next === 'FAILED') {
      note = window.prompt('ডেলিভারি ব্যর্থ কেন?', 'কাস্টমার পাওয়া যাচ্ছেন না') ?? undefined
      if (note === undefined || !note.trim()) return // খালি কারণে ব্যর্থ মার্ক হয় না
    }
    setBusy(true)
    try {
      await apiFetch(`/api/orders/${orderId}/status`, { body: { status: next, ...(otpVal ? { otp: otpVal } : {}), ...(note ? { note } : {}) } })
      setMsg(next === 'FAILED' ? 'ডেলিভারি ব্যর্থ মার্ক হয়েছে — অ্যাডমিন রি-ট্রাই/ফেরত স্থির করবে' : `${STATUS_BN[next] ?? next} ✔`)
      setOtpFor(null)
      setOtp('')
      await load()
    } catch (e) {
      setMsg(e instanceof ApiError ? e.message : 'ব্যর্থ')
    }
    setBusy(false)
    setTimeout(() => setMsg(null), 2500)
  }

  useEffect(() => () => { if (watchId.current !== null && navigator.geolocation) navigator.geolocation.clearWatch(watchId.current) }, [])

  if (authStatus === 'loading' || authStatus === 'guest') {
    return <main className="flex flex-1 items-center justify-center p-8"><p className="animate-pulse text-neutral-500">লোড হচ্ছে…</p></main>
  }

  return (
    <main className="mx-auto w-full max-w-2xl flex-1 p-4 pb-16">
      <header className="mb-3 flex items-center justify-between">
        <div>
          <h1 className="text-lg font-bold text-teal-700">রাইডার — {user?.name}</h1>
          <p className="text-xs text-neutral-500">ডিউটি প্যানেল</p>
        </div>
        <div className="flex items-center gap-2">
          <SyncBadge />
          <button className={btn2} onClick={() => void logout()}>লগআউট</button>
        </div>
      </header>

      <button onClick={() => void toggleTracking()} className={`mb-4 w-full rounded-xl py-3 text-sm font-semibold ${tracking ? 'bg-red-500 text-white' : 'bg-teal-600 text-white'}`}>
        {tracking ? '⏹ GPS ট্র্যাকিং বন্ধ করুন' : '▶ GPS ট্র্যাকিং চালু করুন (ডিউটি টাইম)'}
      </button>

      {msg && <p className="mb-3 rounded-lg bg-teal-50 px-3 py-2 text-sm text-teal-800">{msg}</p>}

      <div className="space-y-3">
        {/* ডেলিভারি হিস্ট্রি টগল */}
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-neutral-200 bg-white px-4 py-3 shadow-sm">
          <p className="text-sm font-medium">
            ডেলিভারি হিস্ট্রি <span className="text-xs text-neutral-400">— সম্পন্ন {history.filter((h) => h.status === 'DELIVERED').length} · মোট আয়ের অর্ডার ভ্যালু {history.filter((h) => h.status === 'DELIVERED').reduce((s, h) => s + Number(h.total), 0).toLocaleString('bn-BD')} ৳</span>
          </p>
          <button className={btn2} onClick={() => setShowHistory(!showHistory)}>{showHistory ? 'গোপন করুন' : 'দেখুন'}</button>
        </div>
        {showHistory && history.map((h) => (
          <article key={h.id} className="rounded-xl border border-neutral-100 bg-neutral-50 p-3 text-sm">
            <div className="flex items-center justify-between">
              <p className="font-medium">{h.orderNo} <span className={`ml-1 rounded-full px-2 py-0.5 text-xs font-bold ${STATUS_CLS[h.status] ?? 'bg-neutral-200 text-neutral-600'}`}>{STATUS_BN[h.status] ?? h.status}{h.status === 'DELIVERED' ? ' ✔' : ''}</span></p>
              <span className="text-xs">{Number(h.total).toLocaleString('bn-BD')} ৳ · {payBn(h.paymentMethod)}</span>
            </div>
            <p className="mt-1 text-xs text-neutral-500">{h.customer?.name} — {orderAddr(h).address ?? ''}</p>
          </article>
        ))}
        {showHistory && history.length === 0 && <p className="rounded-xl border border-dashed border-neutral-300 p-4 text-center text-sm text-neutral-400">এখনো কোনো ডেলিভারি হয়নি</p>}
        {orders.filter((o) => o.status !== 'DELIVERED' && o.status !== 'CANCELLED' && o.status !== 'RETURNED').map((o) => (
          <article key={o.id} className="rounded-xl border border-neutral-200 bg-white p-4 shadow-sm">
            <div className="flex items-center justify-between">
              <p className="text-sm font-semibold">{o.orderNo} <span className={`ml-1 rounded-full px-2.5 py-0.5 text-xs font-bold ${STATUS_CLS[o.status] ?? 'bg-blue-100 text-blue-700'}`}>{STATUS_BN[o.status] ?? o.status}</span></p>
              <span className="text-sm font-bold">{Number(o.total).toLocaleString('bn-BD')} ৳ <span className="text-xs font-normal text-neutral-400">({payBn(o.paymentMethod)})</span></span>
            </div>
            <p className="mt-1 text-xs text-neutral-600">{o.items?.map((i) => `${i.productNameSnapshot} ×${i.quantity}`).join(' · ')}</p>
            <p className="mt-2 text-sm">📍 {orderAddr(o).address ?? 'ঠিকানা নেই'} {o.location?.landmarkNote ? `(${o.location.landmarkNote})` : ''}</p>
            <p className="text-xs text-neutral-500">{o.location?.receiverName} — {o.location?.receiverPhone}</p>
            {/* কাস্টমারের পিন ম্যাপে — রাইডার আর অন্ধকারে খোঁজে না */}
            {orderAddr(o).lat != null && orderAddr(o).lng != null && (
              <div className="mt-2">
                <PinMap lat={Number(orderAddr(o).lat)} lng={Number(orderAddr(o).lng)} height={170} label={orderAddr(o).address ?? 'কাস্টমারের ঠিকানা'} />
                <div className="mt-1.5 flex gap-2">
                  <a
                    href={`geo:${orderAddr(o).lat},${orderAddr(o).lng}?q=${orderAddr(o).lat},${orderAddr(o).lng}`}
                    className="flex-1 rounded-lg border border-teal-600 px-3 py-1.5 text-center text-xs font-bold text-teal-700 hover:bg-teal-50"
                  >🧭 নেভিগেশনে খুলুন</a>
                  <a
                    href={`https://www.google.com/maps/dir/?api=1&destination=${orderAddr(o).lat},${orderAddr(o).lng}`}
                    target="_blank"
                    rel="noreferrer"
                    className="flex-1 rounded-lg border border-neutral-300 px-3 py-1.5 text-center text-xs font-bold text-neutral-600 hover:bg-neutral-50"
                  >Google Maps</a>
                </div>
              </div>
            )}

            <div className="mt-3 flex flex-wrap gap-2">
              {o.status === 'ASSIGNED' && <button className={btn} disabled={busy} onClick={() => void transition(o.id, 'PICKED_UP')}>পিকআপ করেছি</button>}
              {o.status === 'PICKED_UP' && <button className={btn} disabled={busy} onClick={() => void transition(o.id, 'ON_THE_WAY')}>রওনা দিয়েছি</button>}
              {o.status === 'ON_THE_WAY' && (
                otpFor === o.id ? (
                  <div className="flex flex-wrap items-center gap-2">
                    <input className={`${input} w-32 tracking-widest`} placeholder="৬ ডিজিট OTP" inputMode="numeric" value={otp} onChange={(e) => setOtp(e.target.value)} maxLength={6} />
                    <button className={btn} disabled={busy || otp.length !== 6} onClick={() => void transition(o.id, 'DELIVERED', otp)}>ডেলিভারি সম্পন্ন</button>
                    <button className={btn2} onClick={() => setOtpFor(null)}>বাতিল</button>
                  </div>
                ) : (
                  <>
                    <button className={btn} onClick={() => setOtpFor(o.id)}>OTP দিয়ে ডেলিভারি</button>
                    {/* সব ডেলিভারি হয় না — কাস্টমার পাওয়া না যাওয়া/অস্বীকার হলে রাইডার 'ব্যর্থ' মার্ক করবে;
                        অ্যাডমিন তখন আবার রাইডার দেবে বা স্টকে ফেরতাবে (FAILED → ASSIGNED/CANCELLED/RETURNED) */}
                    <button className="rounded-lg border border-red-500 bg-red-50 px-4 py-2 text-sm font-bold text-red-600 hover:bg-red-100 disabled:opacity-50" disabled={busy} onClick={() => void transition(o.id, 'FAILED')}>✕ ডেলিভারি ব্যর্থ</button>
                  </>
                )
              )}
              {o.status === 'FAILED' && (
                <>
                  <span className="rounded-lg bg-red-50 px-3 py-2 text-xs font-semibold text-red-600">ব্যর্থ মার্ক হয়েছে</span>
                  {/* পার্সেল হাতে ফিরে পেলে রাইডার নিজেই 'ফেরত নিয়েছি' মার্ক করবে —
                      অ্যাডমিনের হাতে না পাঠাতে হয় (FAILED → RETURNED রাইডার-অনুমোদিত) */}
                  <button
                    className="rounded-lg border border-orange-500 bg-orange-50 px-4 py-2 text-sm font-bold text-orange-700 hover:bg-orange-100 disabled:opacity-50"
                    disabled={busy}
                    onClick={() => void transition(o.id, 'RETURNED')}
                  >↩ ফেরত নিয়েছি (স্টকে জমা)</button>
                </>
              )}
            </div>
          </article>
        ))}
        {orders.filter((o) => !['DELIVERED', 'CANCELLED', 'RETURNED'].includes(o.status)).length === 0 && (
          <p className="rounded-xl border border-dashed border-neutral-300 p-8 text-center text-sm text-neutral-500">কোনো অ্যাসাইনড অর্ডার নেই — অ্যাডমিন অ্যাসাইন করলে এখানে দেখা যাবে</p>
        )}
      </div>
    </main>
  )
}
