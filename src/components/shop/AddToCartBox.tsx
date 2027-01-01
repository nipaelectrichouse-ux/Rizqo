'use client'

/**
 * রিজকো — প্রোডাক্ট বিস্তারিতের বাই-বক্স (ক্লায়েন্ট)
 * ভ্যারিয়েন্ট বাছাই + পরিমাণ + কার্টে যোগ + এখনই কিনুন + উইশলিস্ট + প্রাইস-ওয়াচ।
 * দাম সার্ভার-ট্রাস্টেড — এখানে প্রিভিউ, চূড়ান্ত হিসাব অর্ডার হুকে।
 *
 * ক্লোন-সিস্টেম (স্টক এক, রুপ ২টা) — চালু টোকেন-ডিল থাকলে (p.deal.tokenOnly) ক্রেতা
 * ফর্ম বাছে:
 *  - 💰 অরিজিনাল (রুপ ১): টাকায়, স্বাভাবিক দামে (ডিল-ছাড় নেই — ছাড়টা ক্লোনে)
 *  - 🎟 ক্লোন (রুপ ২): শুধু টোকেনে, ডিল-দাম × rate টোকেন (১ টাকা = tokenRate টোকেন)
 * রেট পেজ-আরএসসি থেকে শুরু হয় (SSR-এ ভুল টোকেন-দাম ঝলকায় না), /api/growth রিফাইন করে।
 * ডিল শেষ হলে (p.deal চলে যাবে) ফর্ম-বাছাই অটো গায়েব — আবার সাধারণ বাই-বক্স।
 */
import { useEffect, useMemo, useState } from 'react'
import { useRouter } from 'next/navigation'
import { useCartStore } from '@/stores/cart'
import { useWishlistStore } from '@/stores/wishlist'
import { useAuthStore } from '@/stores/auth'
import { toast } from '@/components/shop/Toast'
import { taka, tokenAmt, dealUnitPrice } from '@/lib/format'
import { enqueueIntent } from '@/lib/sync/intent'
import { insertRemote, updateRemote } from '@/lib/sync/outbox'
import { getDb, type SyncRow } from '@/lib/db'
import { Countdown } from '@/components/shop/Countdown'
import type { ProductDetailVM } from '@/lib/catalog'

export function AddToCartBox({ p, initialTokenRate = 10 }: { p: ProductDetailVM; initialTokenRate?: number }) {
  const router = useRouter()
  const cart = useCartStore()
  const wish = useWishlistStore()
  const { status, user } = useAuthStore()

  // চালু টোকেন-ডিল = ক্লোন-ফর্ম উপলব্ধ (ডিল শেষ হলে ডাটা থেকেই চলে যায় — ক্লোন গায়েব)
  const tokenDeal = p.deal?.tokenOnly ? p.deal : null

  const [variantId, setVariantId] = useState<string>(p.variants[0]?.id ?? '')
  const [qty, setQty] = useState(1)
  const [watching, setWatching] = useState(false)
  const [adding, setAdding] = useState(false)
  /** ফর্ম-বাছাই — false = অরিজিনাল (টাকায়), true = ক্লোন (টোকেনে); টোকেন-ডিল না থাকলে সবসময় টাকা */
  const [payWithTokens, setPayWithTokens] = useState(false)
  // টোকেন রেট — ১ টাকা = pointsPerTaka টোকেন; সার্ভার-প্রপ দিয়েই শুরু (ভুল ঝলক নেই)
  const [tokenRate, setTokenRate] = useState(initialTokenRate)
  // প্রাইস-ওয়াচ স্টেট — Dexie (অফলাইন-ফার্স্ট, সিঙ্কে সার্ভারে যায়)
  useEffect(() => {
    void getDb().price_watches.toArray().then((rows: SyncRow[]) => {
      setWatching(rows.some((w) => String(w.productId) === String(p.id) && w.isActive !== false))
    }).catch(() => undefined)
  }, [p.id])

  // রেট রিফাইন — ক্লোন-ফর্ম (টোকেন-ডিল) থাকলে দরকার
  useEffect(() => {
    if (!tokenDeal) return
    let alive = true
    fetch('/api/growth').then((r) => r.json()).then((j: { ok?: boolean; growth?: { points?: { pointsPerTaka?: number } } }) => {
      const rate = Number(j?.growth?.points?.pointsPerTaka)
      if (alive && Number.isFinite(rate) && rate >= 1) setTokenRate(Math.trunc(rate))
    }).catch(() => undefined)
    return () => { alive = false }
  }, [tokenDeal])

  const variant = useMemo(() => p.variants.find((v) => v.id === variantId) ?? null, [p.variants, variantId])
  // র-বেস — ভ্যারিয়েন্ট দাম বা কারেন্ট-প্রাইস (কোনোটাই ডিল-ছাড়িত নয়)
  const basePrice = variant ? variant.price : p.currentPrice
  const payingWithTokens = Boolean(tokenDeal && payWithTokens)
  // নির্বাচিত ফর্মের দাম — ক্লোন(টোকেন): ডিল-দাম; অরিজিনাল(টাকা): টোকেন-ডিলে স্বাভাবিক দাম, টাকা-ডিলে ডিল-দাম
  const unitPrice = tokenDeal
    ? (payingWithTokens ? dealUnitPrice(basePrice, tokenDeal) : basePrice)
    : (p.deal ? dealUnitPrice(basePrice, p.deal) : basePrice)
  const tokenCost = tokensFor(unitPrice, qty, tokenRate)
  const retail = p.retailPrice > 0 ? p.retailPrice : unitPrice
  const save = Math.max(0, retail - unitPrice) * qty
  const stockLeft = variant ? variant.stockQty : (p.stockLeft ?? null)
  const outOfStock = !p.stockUnlimited && stockLeft != null && stockLeft <= 0
  const tokenShort = payingWithTokens && status === 'authenticated' && user ? tokenCost > user.pointsBalance : false

  const addToCart = async (): Promise<boolean> => {
    if (outOfStock) { toast('স্টক শেষ — দুঃখিত', 'err'); return false }
    if (tokenShort) { toast('টোকেন ব্যালেন্স যথেষ্ট নয়', 'err'); return false }
    setAdding(true)
    try {
      await cart.add({
        productId: p.id,
        variantId: variant ? variant.id : '',
        productTitle: p.title,
        unitName: variant?.unitName ?? 'পিস',
        unitPrice,
        retailPrice: p.retailPrice,
        quantity: qty,
        tokenOnly: payingWithTokens,
        // ফ্রি-ডেলিভারি শুধু ওই ফর্মেই যে ফর্মে ডিল-মিল — tokenOnly ডিলে টাকায়-লাইনে
        // 'ফ্রি ডেলিভারি' ভুল দেখাত (সার্ভার বিল করত; প্রিভিউ↔বিল মিসম্যাচ)
        dealFreeDelivery: p.deal?.freeDelivery === true && payingWithTokens === Boolean(p.deal?.tokenOnly) ? true : false,
      })
      void enqueueIntent('ADD_TO_CART', p.id)
      navigator.vibrate?.(15) // হ্যাপটিক নিশ্চিতি — আঙুলেই সাড়া
      toast(`${p.title} কার্টে যোগ হয়েছে${payingWithTokens ? ' (টোকেন-ফর্ম)' : ''}`)
      return true
    } catch {
      toast('কার্টে যোগ ব্যর্থ', 'err')
      return false
    } finally {
      setAdding(false)
    }
  }

  const buyNow = async (): Promise<void> => {
    const okDone = await addToCart()
    if (okDone) router.push('/checkout')
  }

  const toggleWish = async (): Promise<void> => {
    try {
      const active = await wish.toggle(p.id)
      toast(active ? 'পছন্দের তালিকায় যোগ হয়েছে' : 'পছন্দের তালিকা থেকে সরানো হয়েছে')
    } catch {
      toast('লগইন করে পছন্দের তালিকা ব্যবহার করুন', 'err')
    }
  }

  const toggleWatch = async (): Promise<void> => {
    if (status !== 'authenticated') { toast('লগইন করে দাম-জানানো চালু করুন', 'err'); return }
    try {
      if (watching) {
        const rows = await import('@/lib/db').then(({ getDb }) => getDb().price_watches.toArray())
        const mine = rows.find((w) => String(w.productId) === String(p.id) && w.isActive !== false)
        if (mine) {
          // updateRemote (নতুন updatedAt স্ট্যাম্প) — আগে insertRemote-এ পুরনো রো-ই id/updatedAt-সহ
          // যেত, ফলে সার্ভার LWW-তে 'no_op' দেখে ওয়াচ চালু-ই থাকত (সাইলেন্ট রিভার্ট বাগ)
          await updateRemote('price_watches', String(mine.id), { ...mine, productId: p.id, isActive: false })
          setWatching(false)
          toast('দাম-জানানো বন্ধ করা হয়েছে')
          return
        }
        setWatching(false)
        return
      }
      await insertRemote('price_watches', { productId: p.id, notifyOnDrop: true, isActive: true })
      void enqueueIntent('PRICE_WATCH', p.id)
      setWatching(true)
      toast('দাম কমলে আপনাকে জানানো হবে')
    } catch {
      toast('লগইন করে দাম-জানানো ব্যবহার করুন', 'err')
    }
  }

  return (
    <div className="space-y-3">
      {/* চালু ডিল — অ্যাডমিন ক্যাম্পেইনের অফার/নোট/গিফট/মেসেজ + লাইভ কাউন্টডাউন */}
      {p.deal && (
        <div className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-2">
          <div className="flex flex-wrap items-center gap-1.5">
            <p className="text-xs font-extrabold text-amber-800">⚡ {p.deal.title}</p>
            {p.deal.freeDelivery && (
              <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-700">🚚 ফ্রি ডেলিভারি</span>
            )}
            {p.deal.endsAt && (
              <span className="ml-auto rounded-lg bg-gradient-to-r from-orange-600 to-red-500 px-2.5 py-1">
                <Countdown endsAt={p.deal.endsAt} size="md" />
              </span>
            )}
          </div>
          {p.deal.note && <p className="mt-0.5 text-[11px] text-neutral-600">📝 {p.deal.note}</p>}
          {p.deal.gift && <p className="mt-0.5 text-[11px] font-semibold text-orange-600">🎁 {p.deal.gift}</p>}
          {p.deal.message && <p className="mt-0.5 text-[11px] text-neutral-700">📣 {p.deal.message}</p>}
          {/* লস-অভার্সন — ডিল শেষ হলে দাম ফিরে যাবে (কেবল টাকা-ডিলে; টোকেন-ফর্মে দাম-বাড় নেই) */}
          {!payingWithTokens && basePrice - unitPrice > 0 && (
            <p className="mt-1.5 rounded-md bg-red-50 px-2 py-1.5 text-[11px] font-bold text-red-700">
              ⏳ ডিল শেষ হলে দাম {taka(basePrice)} হবে — আজই কিনুন, প্রতি পিসে {taka(basePrice - unitPrice)} সাশ্রয়
            </p>
          )}
        </div>
      )}

      {/* ক্লোন-ফর্ম বাছাই — চালু টোকেন-ডিল থাকলে: অরিজিনাল(টাকা) বনাম ক্লোন(টোকেন) */}
      {tokenDeal && (
        <div className="rounded-xl border border-teal-200 bg-teal-50/60 p-3">
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <button
              type="button"
              onClick={() => setPayWithTokens(false)}
              className={`rounded-lg border-2 px-2.5 py-2 text-left transition ${!payWithTokens ? 'border-orange-500 bg-orange-50' : 'border-neutral-200 bg-white'}`}
            >
              <p className={`text-xs font-extrabold ${!payWithTokens ? 'text-orange-600' : 'text-neutral-500'}`}>💰 টাকায় কিনুন</p>
              <p className="mt-0.5 text-sm font-bold text-teal-700">{taka(basePrice)}</p>
              <p className="text-[10px] text-neutral-400">স্বাভাবিক দাম (ডিল-ছাড় নেই)</p>
            </button>
            <button
              type="button"
              onClick={() => setPayWithTokens(true)}
              className={`rounded-lg border-2 px-2.5 py-2 text-left transition ${payWithTokens ? 'border-teal-600 bg-teal-100/70' : 'border-neutral-200 bg-white'}`}
            >
              <p className={`text-xs font-extrabold ${payWithTokens ? 'text-teal-700' : 'text-neutral-500'}`}>🎟 টোকেনে কিনুন</p>
              <p className="mt-0.5 text-sm font-bold text-teal-700">{tokenAmt(dealUnitPrice(basePrice, tokenDeal) * tokenRate)}</p>
              <p className="text-[10px] text-neutral-400">ডিল-দাম · শুধু টোকেনে</p>
            </button>
          </div>
          {payingWithTokens && status === 'authenticated' && user && (
            <div className="mt-2">
              <p className="text-xs font-bold text-teal-800">
                আপনার টোকেন: {user.pointsBalance.toLocaleString('bn-BD')} — দরকার {tokenAmt(tokenCost)}
              </p>
              {tokenShort && <p className="mt-0.5 text-[11px] font-bold text-red-600">⚠ টোকেন ব্যালেন্স যথেষ্ট নয়</p>}
            </div>
          )}
          {payingWithTokens && status !== 'authenticated' && (
            <p className="mt-2 text-[11px] font-semibold text-teal-700">টোকেনে কিনতে লগইন করুন</p>
          )}
        </div>
      )}

      {/* ভ্যারিয়েন্ট */}
      {p.variants.length > 0 && (
        <div>
          <p className="mb-1.5 text-sm font-semibold text-neutral-700">প্যাক ও সাইজ বাছুন</p>
          <div className="flex flex-wrap gap-1.5">
            {p.variants.map((v) => {
              const sel = v.id === variantId
              const soldOut = !p.stockUnlimited && v.stockQty <= 0
              const vToken = tokenDeal ? tokenAmt(dealUnitPrice(v.price, tokenDeal) * tokenRate) : null
              return (
                <button
                  key={v.id}
                  onClick={() => { setVariantId(v.id); setQty(1) }}
                  disabled={soldOut}
                  className={`rounded-lg border px-3 py-2 text-left text-sm transition ${sel ? 'border-teal-600 bg-teal-50 text-teal-800' : 'border-neutral-200 text-neutral-700 hover:border-teal-400'} ${soldOut ? 'cursor-not-allowed opacity-50' : ''}`}
                >
                  <span className="font-semibold">{v.unitName}</span>
                  <span className="ml-1.5 text-xs">{taka(v.price)}</span>
                  {vToken && <span className="ml-1 text-[10px] text-teal-600">· 🎟 {vToken}</span>}
                  {soldOut && <span className="ml-1 text-[10px] text-red-500">(শেষ)</span>}
                </button>
              )
            })}
          </div>
        </div>
      )}

      {/* স্টক */}
      <p className="text-xs text-neutral-500">
        {p.stockUnlimited
          ? '✔ স্টকে আছে'
          : stockLeft != null
            ? stockLeft > 0
              ? `✔ স্টকে আছে (${stockLeft.toLocaleString('bn-BD')} পিস)`
              : '✖ স্টক শেষ'
            : '✔ অর্ডারের ভিত্তিতে সরবরাহ'}
        {tokenDeal && <span className="ml-1 text-teal-600">· স্টক দুই ফর্মে একই — যে-ফর্মে কিনুন, এক স্টক থেকেই কমে</span>}
      </p>

      {/* পরিমাণ */}
      <div className="flex items-center gap-3">
        <span className="text-sm font-semibold text-neutral-700">পরিমাণ</span>
        <div className="flex items-center overflow-hidden rounded-lg border border-neutral-300">
          <button onClick={() => setQty((v) => Math.max(1, v - 1))} className="h-11 w-11 text-lg text-neutral-600 hover:bg-neutral-100" aria-label="কমান">−</button>
          <span className="w-10 text-center text-sm font-bold">{qty.toLocaleString('bn-BD')}</span>
          <button onClick={() => setQty((v) => (stockLeft != null && !p.stockUnlimited ? Math.min(stockLeft, v + 1) : Math.min(999, v + 1)))} className="h-11 w-11 text-lg text-neutral-600 hover:bg-neutral-100" aria-label="বাড়ান">+</button>
        </div>
        {qty > 1 && (
          <span className="text-sm text-neutral-500">
            মোট:{' '}
            <b className="text-teal-700">{payingWithTokens ? `🎟 ${tokenAmt(tokenCost)}` : taka(unitPrice * qty)}</b>
          </span>
        )}
      </div>

      {/* CTA */}
      <div className="flex flex-col gap-2 sm:flex-row">
        <button
          onClick={() => void addToCart()}
          disabled={outOfStock || adding || tokenShort}
          className="flex-1 rounded-lg border-2 border-orange-500 bg-orange-50 py-3 text-sm font-bold text-orange-600 transition hover:bg-orange-100 disabled:cursor-not-allowed disabled:opacity-50"
        >
          🛒 কার্টে যোগ করুন
        </button>
        <button
          onClick={() => void buyNow()}
          disabled={outOfStock || adding || tokenShort}
          className="flex-1 rounded-lg bg-orange-500 py-3 text-sm font-bold text-white transition hover:bg-orange-600 disabled:cursor-not-allowed disabled:opacity-50"
        >
          এখনই কিনুন — {payingWithTokens ? `🎟 ${tokenAmt(tokenCost)}` : taka(unitPrice * qty)}
        </button>
        <button
          onClick={() => void toggleWish()}
          aria-label="উইশলিস্ট"
          className={`flex h-12 w-12 items-center justify-center self-center rounded-lg border-2 transition sm:ml-0 ${wish.ids.has(p.id) ? 'border-red-300 bg-red-50 text-red-500' : 'border-neutral-300 text-neutral-400 hover:border-red-300 hover:text-red-400'}`}
        >
          <svg width="20" height="20" viewBox="0 0 24 24" fill={wish.ids.has(p.id) ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z" /></svg>
        </button>
      </div>

      {/* প্রাইস-ওয়াচ */}
      <button
        onClick={() => void toggleWatch()}
        className={`w-full rounded-lg border py-2.5 text-xs font-semibold ${watching ? 'border-green-300 bg-green-50 text-green-700' : 'border-teal-300 bg-white text-teal-700 hover:bg-teal-50'}`}
      >
        {watching ? '✔ দাম কমলে জানানো চালু — বন্ধ করতে চাপুন' : '🔔 দাম কমলে জানান'}
      </button>

      {save > 0 && !payingWithTokens && (
        <p className="rounded-lg bg-green-50 px-3 py-2 text-xs font-semibold text-green-800">
          বাজার দামের তুলনায় এই অর্ডারে সাশ্রয় <b>{taka(save)}</b> — সাশ্রয়টা আপনার প্রোফাইলে জমা হবে
        </p>
      )}

      {/* মোবাইল স্টিকি বাই-বার — স্ক্রলে CTA সবসময় চোখের সামনে (চেকআউটের প্যাটার্ন; lg+ এ লুকায়) */}
      <div className="rzq-slide-up fixed inset-x-0 bottom-[calc(3.5rem+env(safe-area-inset-bottom))] z-30 border-t border-neutral-200 bg-white/95 p-3 shadow-[0_-6px_16px_rgba(0,0,0,0.08)] backdrop-blur lg:hidden">
        <div className="mx-auto flex max-w-3xl items-center gap-2.5">
          <div className="min-w-0 flex-1">
            <p className="truncate text-base font-extrabold text-teal-700">
              {payingWithTokens ? `🎟 ${tokenAmt(tokenCost)}` : taka(unitPrice * qty)}
            </p>
            {save > 0 && !payingWithTokens && (
              <p className="text-[11px] font-semibold text-green-700">সাশ্রয় {taka(save)}</p>
            )}
          </div>
          <button
            onClick={() => void addToCart()}
            disabled={outOfStock || adding || tokenShort}
            className="rounded-lg border-2 border-orange-500 bg-orange-50 px-3 py-2.5 text-xs font-bold text-orange-600 disabled:cursor-not-allowed disabled:opacity-50"
          >
            কার্টে
          </button>
          <button
            onClick={() => void buyNow()}
            disabled={outOfStock || adding || tokenShort}
            className="rzq-btn-primary px-4 py-2.5 text-xs disabled:cursor-not-allowed disabled:opacity-50"
          >
            এখনই কিনুন
          </button>
        </div>
      </div>
    </div>
  )
}

/** টোকেন-কস্ট — সার্ভারের মতোই প্রতি-লাইন ceil (order.ts-এর tokensForTk) */
function tokensFor(unitPriceTk: number, qty: number, rate: number): number {
  return Math.ceil(Math.max(0, unitPriceTk * qty) * Math.max(1, rate))
}
