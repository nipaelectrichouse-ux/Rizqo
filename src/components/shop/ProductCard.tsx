'use client'

/**
 * রিজকো — প্রোডাক্ট কার্ড (Daraz/Amazon-স্টাইল)
 * ছবি + ছাড় ব্যাজ + রেটিং স্টার + বিক্রি সংখ্যা + বাজার-দাম কাটা + কুইক-অ্যাড।
 *
 * ক্লোন-সিস্টেম (স্টক এক, রুপ ২টা):
 *  - tokenForm=true (ডিল-এরিয়া: flash-sale/হোম ডিল-সেকশন) → ক্লোন-ফর্ম: টাকা লুকিয়ে
 *    টোকেন-দাম, কুইক-অ্যাড টোকেন-লাইন বানায় (১ টাকা = tokenRate টোকেন)।
 *  - tokenForm=false (স্বাভাবিক লিস্টিং) → অরিজিনাল-ফর্ম: স্বাভাবিক টাকায়-দাম; চালু
 *    টোকেন-ডিল থাকলে (p.tokenOffer) '🎟 টোকেনেও পাওয়া যায়' চিপ — টাকায়-কেনায় প্রভাব নেই।
 */
import Link from 'next/link'
import Image from 'next/image'
import { memo } from 'react'
import { useCartStore } from '@/stores/cart'
import { useWishlistStore } from '@/stores/wishlist'
import { toast } from '@/components/shop/Toast'
import { StarRating } from '@/components/shop/StarRating'
import { taka, soldLabel, catColorOf, tokenAmt, bnNum } from '@/lib/format'
import { enqueueIntent } from '@/lib/sync/intent'
import { CardShareButton } from '@/components/shop/ShareButtons'
import type { ProductCardVM } from '@/lib/catalog'

// memo — হোম/লিস্টিং-এ একসাথে ২৪–৪২ কার্ড মাউন্ট থাকে; আগে প্রতিটা কার্ড গোটা
// cart+wishlist স্টোরে সাবস্ক্রাইব করত → একটা কার্ট-পরিবর্তনেও সব কার্ড রি-রেন্ডার হত।
// এখন ফিল্ড-সিলেক্টর + memo — শুধু নিজের ডাটা বদলালে নিজেই রি-রেন্ডার হয় (মসৃণ স্ক্রল)
export const ProductCard = memo(function ProductCard({ p, tokenRate = 1, tokenForm = false }: { p: ProductCardVM; tokenRate?: number; tokenForm?: boolean }) {
  const addLine = useCartStore((s) => s.add)
  const toggleWishFn = useWishlistStore((s) => s.toggle)
  const inWish = useWishlistStore((s) => s.ids.has(p.id))
  const outOfStock = p.stockLeft === 0 && !p.stockUnlimited
  // এই কার্ড-ইনস্ট্যান্সের ফর্ম — ডিল-এরিয়ায় টোকেন-ডিলের পণ্য = ক্লোন-ফর্ম (শুধু টোকেনে)
  const isClone = tokenForm && p.tokenOnly

  const quickAdd = async (e: React.MouseEvent): Promise<void> => {
    e.preventDefault()
    e.stopPropagation()
    if (p.variantCount > 1) return // ভ্যারিয়েন্ট থাকলে বিস্তারিত পেজে বাছাই
    try {
      await addLine({
        productId: p.id,
        variantId: p.firstVariantId ?? '', // ভ্যারিয়েন্ট না থাকলে '' — চেকআউটে null হয়ে যাবে
        productTitle: p.title,
        unitName: 'পিস',
        unitPrice: p.price,
        retailPrice: p.retailPrice,
        quantity: 1,
        tokenOnly: isClone,
        // ফ্রি-ডেলিভারি শুধু মিলে-যাওয়া ফর্মেই (tokenOnly ডিলে টাকায়-লাইনে ভুল প্রিভিউ আটকায়)
        dealFreeDelivery: p.deal?.freeDelivery === true && isClone === Boolean(p.deal.tokenOnly) ? true : false,
      })
      void enqueueIntent('ADD_TO_CART', p.id)
      // হ্যাপটিক — মোবাইলে যোগ-নিশ্চিতি আঙুলেই অনুভব হয় (পজিটিভ-রিইনফোর্সমেন্ট)
      navigator.vibrate?.(15)
      toast(`${p.title} কার্টে যোগ হয়েছে`)
    } catch {
      toast('কার্টে যোগ ব্যর্থ', 'err')
    }
  }

  const toggleWish = async (e: React.MouseEvent): Promise<void> => {
    e.preventDefault()
    e.stopPropagation()
    try {
      const active = await toggleWishFn(p.id)
      toast(active ? 'পছন্দের তালিকায় যোগ হয়েছে' : 'পছন্দের তালিকা থেকে সরানো হয়েছে')
    } catch {
      toast('লগইন করে পছন্দের তালিকা ব্যবহার করুন', 'err')
    }
  }

  return (
    <Link
      href={`/product/${p.slug}`}
      className="group relative flex flex-col overflow-hidden rounded-xl border border-neutral-200 bg-white shadow-sm transition hover:-translate-y-1 hover:border-teal-200 hover:shadow-lg"
    >
      {/* ছবি — next/image: ফুল-রেজোলিউশন ImgBB অরিজিনালের বদলে ডিভাইস-সাইজ WebP/AVIF */}
      <div className={`relative aspect-square ${p.image ? '' : `bg-gradient-to-br ${catColorOf(p.slug)}`}`}>
        {p.image ? (
          <Image
            src={p.image}
            alt={p.title}
            fill
            sizes="(max-width: 640px) 50vw, (max-width: 1024px) 33vw, 25vw"
            className="h-full w-full object-cover transition group-hover:scale-105"
            onError={(e) => { e.currentTarget.style.display = 'none' }}
          />
        ) : (
          <div className="flex h-full w-full flex-col items-center justify-center text-white">
            <span className="text-4xl font-extrabold opacity-95">{p.title.charAt(0)}</span>
            {p.categoryName && <span className="mt-1 px-3 text-center text-[11px] opacity-90">{p.categoryName}</span>}
          </div>
        )}
        {p.discountPct > 0 && !p.tokenOnly && (
          // দাম-পড় ব্যাজ — লাল-কমলা গ্রেডিয়েন্ট (সবুজ শুধু 'সাশ্রয়'-এর জন্য — রঙ-মনস্তত্ত্ব)
          <span className="absolute left-1.5 top-1.5 rounded-md bg-gradient-to-r from-red-500 to-orange-500 px-1.5 py-0.5 text-[10px] font-bold text-white shadow">
            -{p.discountPct.toLocaleString('bn-BD')}%
          </span>
        )}
        {/* উইশলিস্ট হার্ট */}
        <button
          onClick={toggleWish}
          aria-label="পছন্দের তালিকা"
          className={`absolute right-1.5 top-1.5 flex h-11 w-11 items-center justify-center rounded-full bg-white/90 shadow transition hover:scale-110 ${inWish ? 'text-red-500' : 'text-neutral-400'}`}
        >
          <svg width="16" height="16" viewBox="0 0 24 24" fill={inWish ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z" />
          </svg>
        </button>
        {/* শেয়ার — বন্ধু/সোশ্যালে পাঠান (word-of-mouth; নেটিভ-শিট / কপি-ফলব্যাক) */}
        <CardShareButton productId={p.id} title={p.title} path={`/product/${p.slug}`} priceText={isClone ? tokenAmt(p.price * tokenRate) : taka(p.price)} />
        {outOfStock && (
          <span className="absolute inset-0 flex items-center justify-center bg-black/45 text-sm font-bold text-white">স্টক শেষ</span>
        )}
      </div>

      {/* তথ্য */}
      <div className="flex flex-1 flex-col p-2.5">
        <h3 className="line-clamp-2 min-h-[2.4rem] text-sm font-semibold leading-snug text-neutral-800">{p.title}</h3>
        {/* ব্যাজ — ক্লোন-ফর্ম: টোকেন-চিপ; অরিজিনাল-ফর্মে টোকেন-অফার চালু থাকলে
            'টোকেনেও পাওয়া যায়' চিপ (টাকায়-দাম অপরিবর্তিত); টাকায়-ডিল: '⚡ ডিল' চিপ */}
        {isClone ? (
          <span className="mt-0.5 inline-block w-fit rounded bg-teal-50 px-1.5 py-0.5 text-[10px] font-bold text-teal-700 ring-1 ring-teal-200">
            🎟 শুধু টোকেনে কেনা যাবে
          </span>
        ) : p.tokenOffer ? (
          <span className="mt-0.5 inline-block w-fit rounded bg-teal-50 px-1.5 py-0.5 text-[10px] font-bold text-teal-700 ring-1 ring-teal-200">
            🎟 টোকেনেও পাওয়া যায়
          </span>
        ) : null}
        {p.deal && !isClone && !p.tokenOffer && (
          <span className="mt-0.5 inline-block w-fit rounded bg-amber-50 px-1.5 py-0.5 text-[10px] font-bold text-amber-700 ring-1 ring-amber-200">
            ⚡ ডিল
          </span>
        )}
        <div className="mt-1 flex items-baseline gap-1.5">
          {isClone ? (
            // ক্লোন-ফর্ম — টাকা লুকায় (unitPrice টাকায়, রেট দিয়ে টোকেনে; সার্ভার অর্ডারে রূপান্তর করে)
            <span className="text-base font-bold text-teal-700">🎟 {tokenAmt(p.price * tokenRate)}</span>
          ) : (
            <>
              {/* অ্যাঙ্করিং — আজকের দাম বড়+গাঢ়, কাটা-দাম ছোট+হালকা (Daraz-স্টাইল) */}
              <span className="text-base font-bold text-teal-700">{taka(p.price)}</span>
              {p.saveAmount > 0 && <span className="text-[13px] font-medium text-neutral-500 line-through">{taka(p.retailPrice)}</span>}
            </>
          )}
        </div>
        <div className="mt-0.5 flex items-center gap-1.5">
          {p.reviewCount > 0 ? (
            <StarRating rating={p.rating} size={11} count={p.reviewCount} />
          ) : (
            <span className="text-[11px] text-neutral-400">নতুন</span>
          )}
        </div>
        <div className="mt-0.5 flex items-center justify-between">
          {!isClone && p.saveAmount > 0 ? (
            <p className="text-xs font-semibold text-green-700">সাশ্রয় {taka(p.saveAmount)}</p>
          ) : <span />}
          {soldLabel(p.soldCount) && (
            <span className={`text-xs font-semibold ${(p.soldCount ?? 0) >= 100 ? 'text-orange-600' : 'text-neutral-500'}`}>
              {(p.soldCount ?? 0) >= 100 ? '🔥 ' : ''}{soldLabel(p.soldCount)}
            </span>
          )}
        </div>
        {/* স্টক-আর্জেন্সি — ৫ বা তার কম বাকি হলে লাল সতর্কতা (উইজি-স্ক্যারসিটি) */}
        {!isClone && !p.stockUnlimited && p.stockLeft != null && p.stockLeft > 0 && p.stockLeft <= 5 && (
          <p className="mt-0.5 text-[11px] font-bold text-red-600">🔥 মাত্র {bnNum(p.stockLeft)}টি বাকি!</p>
        )}
        <button
          onClick={quickAdd}
          disabled={outOfStock || (p.variantCount > 1)}
          className="rzq-btn-primary mt-2 w-full py-2.5 text-sm disabled:bg-neutral-300"
        >
          {outOfStock ? 'স্টক শেষ' : p.variantCount > 1 ? 'বিস্তারিত দেখুন' : 'কার্টে যোগ করুন'}
        </button>
      </div>
    </Link>
  )
})

/** অনুভূমিক স্ক্রল-রো (হোম সেকশনে) — tokenRate পাস করতে হয়, নইলে টোকেন-দাম ভুল রেটে দেখায় */
export function ProductRow({ title, subtitle, items, href, accent, tokenRate }: {
  title: string
  subtitle?: string
  items: ProductCardVM[]
  href?: string
  accent?: string
  tokenRate?: number
}) {
  if (!items.length) return null
  return (
    <section className="overflow-hidden rounded-xl border border-neutral-200 bg-white shadow-sm">
      <div className={`flex items-center justify-between px-4 py-3 ${accent ?? 'bg-teal-50/60'}`}>
        <div>
          <h2 className="text-base font-bold text-neutral-800">{title}</h2>
          {subtitle && <p className="text-xs text-neutral-500">{subtitle}</p>}
        </div>
        {href && (
          <Link href={href} className="rounded-lg border border-teal-600 px-3 py-1.5 text-xs font-semibold text-teal-700 hover:bg-teal-600 hover:text-white">
            সব দেখুন
          </Link>
        )}
      </div>
      <div className="flex snap-x snap-mandatory gap-3 overflow-x-auto px-3 pb-3 pt-2">
        {items.map((p) => (
          <div key={p.id} className="w-36 flex-none snap-start sm:w-40">
            <ProductCard p={p} tokenRate={tokenRate} />
          </div>
        ))}
      </div>
    </section>
  )
}
