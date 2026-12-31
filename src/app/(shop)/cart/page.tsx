'use client'

/**
 * রিজকো — /cart — কার্ট পেজ (অফলাইন-ফার্স্ট, Dexie পার্সিস্টেন্স)
 */
import { useEffect, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useCartStore, cartTotals } from '@/stores/cart'
import { useAuthStore } from '@/stores/auth'
import { getDb, getMeta, type SyncRow } from '@/lib/db'
import { matchZone } from '@/lib/geo'
import { taka, tokenAmt } from '@/lib/format'

interface ProductLite extends SyncRow { imagesJson?: string[] | string; slug?: string }

function firstImage(raw: string[] | string | undefined): string | null {
  if (Array.isArray(raw) && raw.length) return String(raw[0])
  if (typeof raw === 'string' && raw.startsWith('[')) {
    try { const arr: unknown = JSON.parse(raw); if (Array.isArray(arr) && arr.length) return String(arr[0]) } catch { /* ignore */ }
  }
  return null
}

export default function CartPage() {
  const router = useRouter()
  const cart = useCartStore()
  const user = useAuthStore((s) => s.user)
  const [images, setImages] = useState<Record<string, string | null>>({})
  const [slugs, setSlugs] = useState<Record<string, string>>({})
  // ফ্রি-ডেলিভারি থ্রেশহোল্ড — কাস্টমারের নিজের জোন থেকে (না পেলে সক্রিয় জোনের সস্ততম);
  // ঠিকানা সব জোনের বাইরে হলে বার লুকায় (জোনের-বাইরে ফ্রি-ডেলিভারি প্রযোজ্য নয়)
  const [freeAt, setFreeAt] = useState<number | null>(null)
  const [outsideArea, setOutsideArea] = useState(false)
  // ERP হরমোজি-থ্রেশহোল্ড — X ৳ টাকা বা X টোকেন (জোন-থ্রেশহোল্ডের সাথে সস্ততমটা বারে দেখানো)
  const [fdTk, setFdTk] = useState<number>(0)
  const [fdTokens, setFdTokens] = useState<number>(0)
  // টোকেন রেট — ১ টাকা = pointsPerTaka টোকেন (পাবলিক /api/growth); ERP ডিফল্ট ১
  const [tokenRate, setTokenRate] = useState(1)

  useEffect(() => {
    void useCartStore.getState().load() // আগে পুরো state-অবজেক্ট ডিপ ছিল → অসীম render-লুপ
  }, [])

  // টোকেন রেট + ERP ফ্রি-ডেলিভারি কনফিগ ফেচ
  useEffect(() => {
    fetch('/api/growth').then((r) => r.json()).then((j: { ok?: boolean; growth?: { points?: { pointsPerTaka?: number }; delivery?: { freeDeliveryMinTk?: number; freeDeliveryMinTokens?: number } } }) => {
      const rate = Number(j?.growth?.points?.pointsPerTaka)
      if (Number.isFinite(rate) && rate >= 1) setTokenRate(Math.trunc(rate))
      const tk = Number(j?.growth?.delivery?.freeDeliveryMinTk)
      if (Number.isFinite(tk) && tk > 0) setFdTk(Math.trunc(tk))
      const toks = Number(j?.growth?.delivery?.freeDeliveryMinTokens)
      if (Number.isFinite(toks) && toks > 0) setFdTokens(Math.trunc(toks))
    }).catch(() => undefined)
  }, [])

  useEffect(() => {
    void (async () => {
      try {
        const db = getDb()
        const [rows, locs] = await Promise.all([db.zones.toArray(), db.customer_locations.toArray()])
        // নিষ্ক্রিয় জোন বাদ — বন্ধ জোনের থ্রেশহোল্ডও বার চালাত (আগের বাগ)
        const active = rows.filter((z) => z.isActive !== false)
        // ডিফল্ট ঠিকানার পিন কোনো জোনে পড়ে কি না — সার্ভার হুকের অটো-ম্যাচের সাথে মিলিয়ে
        const defLoc = locs.find((x) => x.isDefault === true) ?? locs[0]
        const lat = Number(defLoc?.lat)
        const lng = Number(defLoc?.lng)
        const matched = defLoc && Number.isFinite(lat) && Number.isFinite(lng) && active.length > 0
          ? matchZone(lat, lng, active as unknown as { lat?: number | null; lng?: number | null; radiusKm?: number | null }[])
          : null
        const suZone = await getMeta<{ zoneId?: string | null }>('session_user').then((v) => v?.zoneId ?? null).catch(() => null)
        const mine = suZone ? active.find((z) => String(z.id) === String(suZone)) : undefined
        // প্রায়োরিটি সার্ভারের মতোই: পিন-ম্যাচ জোন → ইউজারের অ্যাসাইন জোন → (কিছু না মিললে) জোনের বাইরে
        const pool = matched ? [matched.zone as SyncRow] : mine ? [mine] : active
        if (!matched && !mine) { setOutsideArea(true); setFreeAt(null); return }
        setOutsideArea(false)
        const withThreshold = pool.filter((z) => Number((z as SyncRow).freeDeliveryThreshold) > 0)
        const cheapest = withThreshold.sort((a, b) => Number((a as SyncRow).freeDeliveryThreshold) - Number((b as SyncRow).freeDeliveryThreshold))[0]
        if (cheapest) setFreeAt(Number((cheapest as SyncRow).freeDeliveryThreshold))
        else setFreeAt(null)
      } catch { /* ignore */ }
    })()
  }, [user])

  // কার্টের ছবি/স্লাগ ম্যাপ — পণ্য সিঙ্ক এলেই রি-রিড
  useEffect(() => {
    void getDb().products.toArray().then((rows) => {
      const map: Record<string, string | null> = {}
      const slugMap: Record<string, string> = {}
      for (const r of rows as ProductLite[]) {
        map[String(r.id)] = firstImage(r.imagesJson)
        if (r.slug) slugMap[String(r.id)] = r.slug
      }
      setImages(map)
      setSlugs(slugMap)
    }).catch(() => undefined)
  }, [])

  const { subtotal, savings, count } = cartTotals(cart.items)
  // টোকেন-অনলি আইটেমের জন্য লাগবে এমন টোকেন (টাকা → রেট দিয়ে টোকেন)
  // প্রতি-লাইন ceil — সার্ভার (order.ts) যেভাবে করে, নইলে ১-২ টোকেন এমন-এমন রিজেক্ট খায়
  const tokenNeeded = cart.items.filter((i) => i.tokenOnly).reduce((s, i) => s + Math.ceil(Math.max(0, i.unitPrice * i.quantity) * Math.max(1, tokenRate)), 0)
  const tokenBalance = user?.pointsBalance ?? 0
  const tokenShort = tokenNeeded > 0 && tokenBalance < tokenNeeded

  // ফ্রি-ডেলিভারি — সব শর্তের মধ্যে সস্ততম বাকি-থ্রেশহোল্ট: জোন-থ্রেশহোল্ট (টাকা),
  // ERP freeDeliveryMinTk (টাকা) বা freeDeliveryMinTokens (টোকেন — OR শর্ত)
  const zoneFreeAt = freeAt != null && freeAt > 0 ? freeAt : null
  const tkFreeAt = fdTk > 0 ? fdTk : null
  const tokenFreeAt = fdTokens > 0 ? fdTokens : null
  const tkCandidates = [zoneFreeAt, tkFreeAt].filter((v): v is number => v != null)
  const tkRemain = tkCandidates.length ? Math.max(0, Math.min(...tkCandidates) - subtotal) : null
  const tokenRemain = tokenFreeAt != null ? Math.max(0, tokenFreeAt - tokenNeeded) : null
  const freeUnlock = (tkCandidates.length && Math.min(...tkCandidates) > 0 && subtotal >= Math.min(...tkCandidates))
    || (tokenFreeAt != null && tokenNeeded >= tokenFreeAt)
  const bestRemain = tkRemain != null && (tokenRemain == null || tkRemain <= tokenRemain) ? tkRemain : tokenRemain
  const bestUnit = (tkRemain != null && (tokenRemain == null || tkRemain <= tokenRemain)) ? 'tk' : 'token'

  if (!cart.loaded) {
    return <p className="animate-pulse py-16 text-center text-sm text-neutral-500">কার্ট লোড হচ্ছে…</p>
  }

  return (
    <div className="mx-auto max-w-4xl space-y-4">
      <h1 className="text-lg font-extrabold text-neutral-800">
        শপিং কার্ট <span className="text-sm font-normal text-neutral-400">({cart.items.length.toLocaleString('bn-BD')} পণ্য · {count.toLocaleString('bn-BD')} পিস)</span>
      </h1>

      {cart.items.length === 0 ? (
        <div className="rounded-xl border border-dashed border-neutral-300 p-10 text-center">
          <p className="text-4xl">🛒</p>
          <p className="mt-2 text-sm font-semibold text-neutral-600">কার্ট খালি</p>
          <p className="mt-1 text-xs text-neutral-400">পাইকারি দামে পণ্য কিনতে শুরু করুন</p>
          <Link href="/products" className="mt-4 inline-block rounded-lg bg-teal-600 px-5 py-2.5 text-sm font-bold text-white hover:bg-teal-700">
            কেনাকাটা শুরু করুন →
          </Link>
        </div>
      ) : (
        <div className="grid gap-4 lg:grid-cols-[1fr_300px]">
          {/* আইটেম লিস্ট */}
          <ul className="space-y-2.5">
            {cart.items.map((i) => {
              const img = images[i.productId]
              const slug = slugs[i.productId]
              const lineSave = Math.max(0, (i.retailPrice - i.unitPrice) * i.quantity)
              return (
                <li key={i.id} className="flex gap-3 rounded-xl border border-neutral-200 bg-white p-3 shadow-sm">
                  {slug ? (
                    <Link href={`/product/${slug}`} className="h-20 w-20 flex-none overflow-hidden rounded-lg bg-neutral-100">
                      {img ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={img} alt={i.productTitle} className="h-full w-full object-cover" onError={(e) => { e.currentTarget.style.display = 'none' }} />
                      ) : (
                        <span className="flex h-full w-full items-center justify-center text-xl font-bold text-neutral-400">{i.productTitle.charAt(0)}</span>
                      )}
                    </Link>
                  ) : (
                    <span className="flex h-20 w-20 flex-none items-center justify-center rounded-lg bg-neutral-100 text-xl font-bold text-neutral-400">{i.productTitle.charAt(0)}</span>
                  )}
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-semibold">
                      {i.productTitle}
                      {i.tokenOnly && (
                        <span className="ml-1.5 inline-block rounded bg-teal-100 px-1.5 py-0.5 align-middle text-[10px] font-bold text-teal-700">🎟 টোকেনে কেনা শুধু</span>
                      )}
                    </p>
                    <p className="text-xs text-neutral-500">
                      {i.unitName} · {i.tokenOnly ? `🎟 ${tokenAmt(i.unitPrice * tokenRate)}` : taka(i.unitPrice)}
                    </p>
                    {lineSave > 0 && <p className="mt-0.5 text-xs font-semibold text-green-700">সাশ্রয় {taka(lineSave)}</p>}
                    <div className="mt-2 flex items-center justify-between">
                      <div className="flex items-center overflow-hidden rounded-lg border border-neutral-300">
                        <button onClick={() => void cart.setQty(i.id, i.quantity - 1)} className="h-11 w-11 text-lg text-neutral-600 hover:bg-neutral-100" aria-label="কমান">−</button>
                        <span className="w-8 text-center text-sm font-bold">{i.quantity.toLocaleString('bn-BD')}</span>
                        <button onClick={() => void cart.setQty(i.id, i.quantity + 1)} disabled={i.quantity >= 999} className="h-11 w-11 text-lg text-neutral-600 hover:bg-neutral-100 disabled:text-neutral-300" aria-label="বাড়ান">+</button>
                      </div>
                      <button onClick={() => void cart.remove(i.id)} className="text-xs font-semibold text-red-500 hover:underline">সরান</button>
                    </div>
                  </div>
                  <div className="flex-none text-right">
                    <p className="text-sm font-bold text-teal-700">
                      {i.tokenOnly ? `🎟 ${tokenAmt(i.unitPrice * tokenRate * i.quantity)}` : taka(i.unitPrice * i.quantity)}
                    </p>
                  </div>
                </li>
              )
            })}
            <li>
              <button onClick={() => void cart.clear()} className="text-xs font-semibold text-neutral-400 hover:text-red-500">কার্ট খালি করুন</button>
            </li>
          </ul>

          {/* সামারি */}
          <aside className="h-fit space-y-3 rounded-xl border border-neutral-200 bg-white p-4 shadow-sm lg:sticky lg:top-36">
            {/* ফ্রি-ডেলিভারি প্রগ্রেস — আর কত কিনলে ফ্রি (বাস্তব জোন থ্রেশহোল্ড);
                ঠিকানা জোনের বাইরে হলে বারের বদলে স্পষ্ট নোট */}
            {outsideArea && (
              <div className="rounded-lg bg-neutral-50 px-3 py-2.5 text-xs text-neutral-500">
                📍 আপনার ডিফল্ট ঠিকানা ডেলিভারি-জোনের বাইরে — চেকআউটে ঠিকানা অনুযায়ী চার্জ দেখা যাবে।
              </div>
            )}
            {!outsideArea && freeUnlock && (
              <div className="rounded-lg bg-green-50 px-3 py-2.5 text-xs font-bold text-green-700">
                🎉 অভিনন্দন! এই অর্ডারে ডেলিভারি ফ্রি আনলক
              </div>
            )}
            {!outsideArea && !freeUnlock && bestRemain != null && (
              <div className="rounded-lg border border-orange-200 bg-orange-50 px-3 py-2.5">
                {bestUnit === 'tk' ? (
                  <p className="text-xs font-bold text-orange-800">
                    🚚 আর <b className="text-sm">{taka(bestRemain)}</b> কিনলেই ফ্রি ডেলিভারি!
                  </p>
                ) : (
                  <p className="text-xs font-bold text-orange-800">
                    🎟 আর <b className="text-sm">{tokenAmt(bestRemain)}</b> টোকেন-পণ্য কিনলেই ফ্রি ডেলিভারি!
                  </p>
                )}
                <p className="mt-0.5 text-[11px] text-orange-600">আরেকটা পণ্য যোগ করে ডেলিভারি চার্জ বাঁচান</p>
                <div className="mt-1.5 h-2.5 overflow-hidden rounded-full bg-orange-100">
                  <div className="h-full rounded-full bg-gradient-to-r from-orange-400 to-teal-500 transition-all duration-500" style={{ width: `${Math.min(100, Math.max(2, bestUnit === 'tk' && tkCandidates.length ? Math.round(((Math.min(...tkCandidates) - bestRemain) / Math.min(...tkCandidates)) * 100) : 0))}%` }} />
                </div>
                <p className="mt-1 text-right text-[10px] text-orange-500">
                  {bestUnit === 'tk' && tkCandidates.length ? `${taka(Math.min(...tkCandidates) - bestRemain)} / ${taka(Math.min(...tkCandidates))}` : `${tokenAmt(tokenFreeAt != null ? tokenFreeAt - bestRemain : 0)} / ${tokenAmt(tokenFreeAt ?? 0)}`}
                </p>
              </div>
            )}
            <h2 className="text-sm font-bold">অর্ডার সামারি</h2>
            <div className="mt-3 space-y-1.5 text-sm">
              <div className="flex justify-between"><span className="text-neutral-500">সাবটোটাল{tokenNeeded > 0 ? ' (টাকায়)' : ''}</span><b>{taka(subtotal)}</b></div>
              {tokenNeeded > 0 && (
                <>
                  <div className="flex justify-between text-teal-700"><span>🎟 টোকেনে কেনা</span><b>{tokenAmt(tokenNeeded)}</b></div>
                  <div className="flex justify-between text-xs text-neutral-400"><span>টাকায়</span><span>{taka(subtotal)}</span></div>
                </>
              )}
              <div className="flex justify-between text-green-700"><span>সাশ্রয় (বাজার দামের তুলনায়)</span><b>{taka(savings)}</b></div>
              <div className="flex justify-between text-xs text-neutral-400"><span>ডেলিভারি চার্জ</span><span>{outsideArea ? 'জোনের বাইরের চার্জ — চেকআউটে' : 'চেকআউটে জোন অনুযায়ী'}</span></div>
              <div className="flex justify-between border-t border-neutral-200 pt-2"><span>মোট (আনুমানিক)</span><b className="text-teal-700">{taka(subtotal)}{tokenNeeded > 0 ? ` + 🎟 ${tokenAmt(tokenNeeded)}` : ''}</b></div>
            </div>
            {/* টোকেন ব্যালেন্স — টোকেন-অনলি আইটেম থাকলে যথেষ্ট কি না আগেই জানায় (সত্য হিসাব সার্ভার করবে) */}
            {tokenNeeded > 0 && (
              <div className={`rounded-lg px-3 py-2 text-xs ${tokenShort ? 'bg-red-50 ring-1 ring-red-200' : 'bg-teal-50/70 ring-1 ring-teal-100'}`}>
                <p className="font-semibold text-teal-800">🎟 আপনার টোকেন ব্যালেন্স: {tokenBalance.toLocaleString('bn-BD')}</p>
                {tokenShort && <p className="mt-0.5 font-bold text-red-600">⚠ টোকেন ব্যালেন্স যথেষ্ট নয়</p>}
              </div>
            )}
            <button onClick={() => router.push('/checkout')} className="rzq-btn-primary mt-4 w-full py-3 text-sm">
              চেকআউটে যান →
            </button>
            <Link href="/products" className="mt-2 block text-center text-xs font-semibold text-teal-700 hover:underline">আরও কিনুন</Link>
          </aside>
        </div>
      )}
    </div>
  )
}
