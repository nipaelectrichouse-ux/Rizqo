'use client'

/**
 * রিজকো — প্রোডাক্ট কার্ড (Daraz/Amazon-স্টাইল)
 * ছবি + ছাড় ব্যাজ + রেটিং স্টার + বিক্রি সংখ্যা + বাজার-দাম কাটা + কুইক-অ্যাড।
 * টোকেন-অনলি পণ্য (p.tokenOnly) — টাকা লুকিয়ে টোকেন-দাম (১ টাকা = tokenRate টোকেন);
 * tokenRate যে পেজ থেকে পাওয়া যায় (growth.points.pointsPerTaka) সেখান থেকে পাঠান —
 * না পাঠালে ডিফল্ট ১০।
 */
import Link from 'next/link'
import { useCartStore } from '@/stores/cart'
import { useWishlistStore } from '@/stores/wishlist'
import { toast } from '@/components/shop/Toast'
import { StarRating } from '@/components/shop/StarRating'
import { taka, soldLabel, catColorOf, tokenAmt } from '@/lib/format'
import { enqueueIntent } from '@/lib/sync/intent'
import type { ProductCardVM } from '@/lib/catalog'

export function ProductCard({ p, tokenRate = 10 }: { p: ProductCardVM; tokenRate?: number }) {
  const cart = useCartStore()
  const wish = useWishlistStore()
  const outOfStock = p.stockLeft === 0 && !p.stockUnlimited

  const quickAdd = async (e: React.MouseEvent): Promise<void> => {
    e.preventDefault()
    e.stopPropagation()
    if (p.variantCount > 1) return // ভ্যারিয়েন্ট থাকলে বিস্তারিত পেজে বাছাই
    try {
      await cart.add({
        productId: p.id,
        variantId: p.firstVariantId ?? '', // ভ্যারিয়েন্ট না থাকলে '' — চেকআউটে null হয়ে যাবে
        productTitle: p.title,
        unitName: 'পিস',
        unitPrice: p.price,
        retailPrice: p.retailPrice,
        quantity: 1,
        tokenOnly: p.tokenOnly,
        dealFreeDelivery: p.deal?.freeDelivery ?? false,
      })
      void enqueueIntent('ADD_TO_CART', p.id)
      toast(`${p.title} কার্টে যোগ হয়েছে`)
    } catch {
      toast('কার্টে যোগ ব্যর্থ', 'err')
    }
  }

  const toggleWish = async (e: React.MouseEvent): Promise<void> => {
    e.preventDefault()
    e.stopPropagation()
    try {
      const active = await wish.toggle(p.id)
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
      {/* ছবি */}
      <div className={`relative aspect-square ${p.image ? '' : `bg-gradient-to-br ${catColorOf(p.slug)}`}`}>
        {p.image ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={p.image} alt={p.title} className="h-full w-full object-cover transition group-hover:scale-105" loading="lazy" />
        ) : (
          <div className="flex h-full w-full flex-col items-center justify-center text-white">
            <span className="text-4xl font-extrabold opacity-95">{p.title.charAt(0)}</span>
            {p.categoryName && <span className="mt-1 px-3 text-center text-[11px] opacity-90">{p.categoryName}</span>}
          </div>
        )}
        {p.discountPct > 0 && !p.tokenOnly && (
          <span className="absolute left-1.5 top-1.5 rounded-md bg-green-600 px-1.5 py-0.5 text-[10px] font-bold text-white shadow">
            -{p.discountPct.toLocaleString('bn-BD')}%
          </span>
        )}
        {/* উইশলিস্ট হার্ট */}
        <button
          onClick={toggleWish}
          aria-label="পছন্দের তালিকা"
          className={`absolute right-1.5 top-1.5 flex h-7 w-7 items-center justify-center rounded-full bg-white/90 shadow transition hover:scale-110 ${wish.ids.has(p.id) ? 'text-red-500' : 'text-neutral-400'}`}
        >
          <svg width="14" height="14" viewBox="0 0 24 24" fill={wish.ids.has(p.id) ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z" />
          </svg>
        </button>
        {outOfStock && (
          <span className="absolute inset-0 flex items-center justify-center bg-black/45 text-sm font-bold text-white">স্টক শেষ</span>
        )}
      </div>

      {/* তথ্য */}
      <div className="flex flex-1 flex-col p-2.5">
        <h3 className="line-clamp-2 min-h-[2.2rem] text-[13px] font-semibold leading-snug text-neutral-800">{p.title}</h3>
        {/* ব্যাজ — টোকেন-অনলি: টোকেন-চিপ; টাকায়-ডিল: ছোট '⚡ ডিল' চিপ */}
        {p.tokenOnly && (
          <span className="mt-0.5 inline-block w-fit rounded bg-teal-50 px-1.5 py-0.5 text-[10px] font-bold text-teal-700 ring-1 ring-teal-200">
            🎟 টোকেনে কেনা
          </span>
        )}
        {p.deal && !p.tokenOnly && (
          <span className="mt-0.5 inline-block w-fit rounded bg-amber-50 px-1.5 py-0.5 text-[10px] font-bold text-amber-700 ring-1 ring-amber-200">
            ⚡ ডিল
          </span>
        )}
        <div className="mt-1 flex items-baseline gap-1.5">
          {p.tokenOnly ? (
            // টোকেন-অনলি — টাকা লুকায় (unitPrice টাকায়, রেট দিয়ে টোকেনে; সার্ভার অর্ডারে রূপান্তর করে)
            <span className="text-[15px] font-bold text-teal-700">🎟 {tokenAmt(p.price * tokenRate)}</span>
          ) : (
            <>
              <span className="text-[15px] font-bold text-teal-700">{taka(p.price)}</span>
              {p.saveAmount > 0 && <span className="text-xs text-neutral-400 line-through">{taka(p.retailPrice)}</span>}
            </>
          )}
        </div>
        <div className="mt-0.5 flex items-center gap-1.5">
          {p.reviewCount > 0 ? (
            <StarRating rating={p.rating} size={11} count={p.reviewCount} />
          ) : (
            <span className="text-[10px] text-neutral-400">নতুন</span>
          )}
        </div>
        <div className="mt-0.5 flex items-center justify-between">
          {!p.tokenOnly && p.saveAmount > 0 ? (
            <p className="text-[11px] font-semibold text-green-700">সাশ্রয় {taka(p.saveAmount)}</p>
          ) : <span />}
          {soldLabel(p.soldCount) && <span className="text-[10px] text-neutral-400">{soldLabel(p.soldCount)}</span>}
        </div>
        <button
          onClick={quickAdd}
          disabled={outOfStock || (p.variantCount > 1)}
          className="rzq-btn-primary mt-2 w-full py-1.5 text-xs disabled:bg-neutral-300"
        >
          {outOfStock ? 'স্টক শেষ' : p.variantCount > 1 ? 'বিস্তারিত দেখুন' : 'কার্টে যোগ করুন'}
        </button>
      </div>
    </Link>
  )
}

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
      <div className="flex gap-3 overflow-x-auto px-3 pb-3 pt-2">
        {items.map((p) => (
          <div key={p.id} className="w-36 flex-none sm:w-40">
            <ProductCard p={p} tokenRate={tokenRate} />
          </div>
        ))}
      </div>
    </section>
  )
}
