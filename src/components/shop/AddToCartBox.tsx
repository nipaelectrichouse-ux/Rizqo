'use client'

/**
 * রিজকো — প্রোডাক্ট বিস্তারিতের বাই-বক্স (ক্লায়েন্ট)
 * ভ্যারিয়েন্ট বাছাই + পরিমাণ + কার্টে যোগ + এখনই কিনুন + উইশলিস্ট + প্রাইস-ওয়াচ।
 * দাম সার্ভার-ট্রাস্টেড — এখানে প্রিভিউ, চূড়ান্ত হিসাব অর্ডার হুকে।
 *
 * টোকেন-অনলি পণ্য (p.tokenOnly) — টাকা লুকিয়ে টোকেন-দাম: ১ টাকা = tokenRate টোকেন।
 * রেট পেজ-আরএসসি পাঠায় না (product/[slug] সম্পাদনাযোগ্য নয়), তাই পাবলিক /api/growth
 * একবার ফেচ করে — লোড না হওয়া পর্যন্ত ডিফল্ট ১০। ভ্যারিয়েন্ট/কারেন্ট-প্রাইস র-বেস
 * (ডিল-ছাড় যোগ নেই), তাই p.deal থাকলে dealUnitPrice দিয়ে ডিল-দামে সমন্বিত করে।
 */
import { useEffect, useMemo, useState } from 'react'
import { useRouter } from 'next/navigation'
import { useCartStore } from '@/stores/cart'
import { useWishlistStore } from '@/stores/wishlist'
import { useAuthStore } from '@/stores/auth'
import { toast } from '@/components/shop/Toast'
import { taka, tokenAmt, dealUnitPrice } from '@/lib/format'
import { enqueueIntent } from '@/lib/sync/intent'
import { insertRemote } from '@/lib/sync/outbox'
import { getDb, type SyncRow } from '@/lib/db'
import type { ProductDetailVM } from '@/lib/catalog'

export function AddToCartBox({ p, initialTokenRate = 10 }: { p: ProductDetailVM; initialTokenRate?: number }) {
  const router = useRouter()
  const cart = useCartStore()
  const wish = useWishlistStore()
  const { status, user } = useAuthStore()

  const [variantId, setVariantId] = useState<string>(p.variants[0]?.id ?? '')
  const [qty, setQty] = useState(1)
  const [watching, setWatching] = useState(false)
  const [adding, setAdding] = useState(false)
  // টোকেন রেট — ১ টাকা = pointsPerTaka টোকেন; সার্ভার থেকে প্রাপ্ত ভ্যালু দিয়েই শুরু
  // (আগে সবসময় ১০ দিয়ে শুরু হয়ে fetch-এ বদলাত — ভুল টোকেন-দাম ১ ফ্রেম ঝলকাত)
  const [tokenRate, setTokenRate] = useState(initialTokenRate)
  // প্রাইস-ওয়াচ স্টেট — Dexie (অফলাইন-ফার্স্ট, সিঙ্কে সার্ভারে যায়)
  useEffect(() => {
    void getDb().price_watches.toArray().then((rows: SyncRow[]) => {
      setWatching(rows.some((w) => String(w.productId) === String(p.id) && w.isActive !== false))
    }).catch(() => undefined)
  }, [p.id])

  // রেট ফেচ — টোকেন-অনলি + ডিল-পণ্য দুটোতেই দরকার (ডিল-পণ্যে ডিল-দামে পাইকারি-মূল্য দেখায়)
  useEffect(() => {
    if (!p.tokenOnly && !p.deal) return
    let alive = true
    fetch('/api/growth').then((r) => r.json()).then((j: { ok?: boolean; growth?: { points?: { pointsPerTaka?: number } } }) => {
      const rate = Number(j?.growth?.points?.pointsPerTaka)
      if (alive && Number.isFinite(rate) && rate >= 1) setTokenRate(Math.trunc(rate))
    }).catch(() => undefined)
    return () => { alive = false }
  }, [p.tokenOnly, p.deal])

  const variant = useMemo(() => p.variants.find((v) => v.id === variantId) ?? null, [p.variants, variantId])
  // র-বেস — ভ্যারিয়েন্ট দাম বা কারেন্ট-প্রাইস (কোনোটাই ডিল-ছাড়িত নয়)
  const basePrice = variant ? variant.price : p.currentPrice
  // ডিল-পণ্য (টোকেন বা টাকা — সব) 'যা দিতে হবে' ডিল-দামে সমন্বিত — সার্ভার যেভাবে করে
  // (order.ts:187-189 সব ডিল-পণ্যে dealUnitPrice দেয়); আগে শুধু টোকেন-পণ্যে হতো →
  // কার্ট-প্রিভিউ সার্ভার-বিলের চেয়ে বেশি দেখাত
  const unitPrice = p.deal ? dealUnitPrice(basePrice, p.deal) : basePrice
  const retail = p.retailPrice > 0 ? p.retailPrice : unitPrice
  const save = Math.max(0, retail - unitPrice) * qty
  const stockLeft = variant ? variant.stockQty : (p.stockLeft ?? null)
  const outOfStock = !p.stockUnlimited && stockLeft != null && stockLeft <= 0

  const addToCart = async (): Promise<boolean> => {
    if (outOfStock) { toast('স্টক শেষ — দুঃখিত', 'err'); return false }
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
        tokenOnly: p.tokenOnly,
        dealFreeDelivery: p.deal?.freeDelivery ?? false,
      })
      void enqueueIntent('ADD_TO_CART', p.id)
      toast(`${p.title} কার্টে যোগ হয়েছে`)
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
          await insertRemote('price_watches', { ...mine, productId: p.id, isActive: false })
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
      {/* চালু ডিল — অ্যাডমিন ক্যাম্পেইনের অফার/নোট/গিফট/মেসেজ */}
      {p.deal && (
        <div className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-2">
          <div className="flex flex-wrap items-center gap-1.5">
            <p className="text-xs font-extrabold text-amber-800">⚡ {p.deal.title}</p>
            {p.deal.freeDelivery && (
              <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-700">🚚 ফ্রি ডেলিভারি</span>
            )}
          </div>
          {p.deal.note && <p className="mt-0.5 text-[11px] text-neutral-600">📝 {p.deal.note}</p>}
          {p.deal.gift && <p className="mt-0.5 text-[11px] font-semibold text-orange-600">🎁 {p.deal.gift}</p>}
          {p.deal.message && <p className="mt-0.5 text-[11px] text-neutral-700">📣 {p.deal.message}</p>}
        </div>
      )}

      {/* টোকেন-দাম — টোকেন-অনলি পণ্যে টাকা নেই, শুধু টোকেন */}
      {p.tokenOnly && (
        <div className="rounded-xl bg-teal-50/70 p-3 ring-1 ring-teal-100">
          <p className="text-2xl font-extrabold text-teal-700">🎟 {tokenAmt(unitPrice * tokenRate)}</p>
          <p className="mt-0.5 text-xs font-semibold text-teal-600">৳ দাম নেই — শুধু টোকেনে</p>
          {status === 'authenticated' && user && (
            <div className="mt-2">
              <p className="text-xs font-bold text-teal-800">
                🎟 এই পণ্যটি শুধু রিজকো টোকেনে কেনা যাবে — আপনার টোকেন: {user.pointsBalance.toLocaleString('bn-BD')}
              </p>
              {user.pointsBalance < unitPrice * tokenRate * qty && (
                <p className="mt-0.5 text-[11px] font-bold text-red-600">⚠ টোকেন ব্যালেন্স যথেষ্ট নয়</p>
              )}
            </div>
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
              return (
                <button
                  key={v.id}
                  onClick={() => { setVariantId(v.id); setQty(1) }}
                  disabled={soldOut}
                  className={`rounded-lg border px-3 py-2 text-left text-sm transition ${sel ? 'border-teal-600 bg-teal-50 text-teal-800' : 'border-neutral-200 text-neutral-700 hover:border-teal-400'} ${soldOut ? 'cursor-not-allowed opacity-50' : ''}`}
                >
                  <span className="font-semibold">{v.unitName}</span>
                  {p.tokenOnly ? (
                    <span className="ml-1.5 text-xs">🎟 {tokenAmt((p.deal ? dealUnitPrice(v.price, p.deal) : v.price) * tokenRate)}</span>
                  ) : (
                    <span className="ml-1.5 text-xs">{taka(v.price)}</span>
                  )}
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
      </p>

      {/* পরিমাণ */}
      <div className="flex items-center gap-3">
        <span className="text-sm font-semibold text-neutral-700">পরিমাণ</span>
        <div className="flex items-center overflow-hidden rounded-lg border border-neutral-300">
          <button onClick={() => setQty((v) => Math.max(1, v - 1))} className="h-9 w-9 text-lg text-neutral-600 hover:bg-neutral-100" aria-label="কমান">−</button>
          <span className="w-10 text-center text-sm font-bold">{qty.toLocaleString('bn-BD')}</span>
          <button onClick={() => setQty((v) => (stockLeft != null && !p.stockUnlimited ? Math.min(stockLeft, v + 1) : Math.min(999, v + 1)))} className="h-9 w-9 text-lg text-neutral-600 hover:bg-neutral-100" aria-label="বাড়ান">+</button>
        </div>
        {qty > 1 && (
          <span className="text-sm text-neutral-500">
            মোট:{' '}
            <b className="text-teal-700">
              {p.tokenOnly ? `🎟 ${tokenAmt(unitPrice * tokenRate * qty)}` : taka(unitPrice * qty)}
            </b>
          </span>
        )}
      </div>

      {/* CTA */}
      <div className="flex flex-col gap-2 sm:flex-row">
        <button
          onClick={() => void addToCart()}
          disabled={outOfStock || adding}
          className="flex-1 rounded-lg border-2 border-orange-500 bg-orange-50 py-3 text-sm font-bold text-orange-600 transition hover:bg-orange-100 disabled:cursor-not-allowed disabled:opacity-50"
        >
          🛒 কার্টে যোগ করুন
        </button>
        <button
          onClick={() => void buyNow()}
          disabled={outOfStock || adding}
          className="flex-1 rounded-lg bg-orange-500 py-3 text-sm font-bold text-white transition hover:bg-orange-600 disabled:cursor-not-allowed disabled:opacity-50"
        >
          এখনই কিনুন — {p.tokenOnly ? `🎟 ${tokenAmt(unitPrice * tokenRate * qty)}` : taka(unitPrice * qty)}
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

      {save > 0 && !p.tokenOnly && (
        <p className="rounded-lg bg-green-50 px-3 py-2 text-xs font-semibold text-green-800">
          বাজার দামের তুলনায় এই অর্ডারে সাশ্রয় <b>{taka(save)}</b> — সাশ্রয়টা আপনার প্রোফাইলে জমা হবে
        </p>
      )}
    </div>
  )
}
