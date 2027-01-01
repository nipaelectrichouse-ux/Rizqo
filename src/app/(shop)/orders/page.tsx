'use client'

/**
 * রিজকো — /orders — আমার অর্ডার (অফলাইন-ফার্স্ট — Dexie)
 * অর্ডার লিস্ট + টাইমলাইন + OTP + রি-অর্ডার।
 */
import { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useAuthStore } from '@/stores/auth'
import { useCartStore } from '@/stores/cart'
import { getDb, type SyncRow, type OutboxEntry } from '@/lib/db'
import { startSyncLoop } from '@/lib/sync/client'
import { retryOutbox } from '@/lib/sync/outbox'
import { useLiveSync } from '@/lib/realtime'
import { taka, bnTime, STATUS_BN, STATUS_CLS, payBn, actorBn } from '@/lib/format'
import { toast } from '@/components/shop/Toast'

interface OrderRow extends SyncRow {
  orderNo?: string; status?: string; total?: string; subtotal?: string; savingsAmount?: string
  paymentMethod?: string; deliveryOtp?: string; createdAt?: string
}
interface OrderItemRow extends SyncRow {
  orderId?: string; productId?: string; variantId?: string; productNameSnapshot?: string
  quantity?: number; unitName?: string; unitPrice?: string; lineTotal?: string
}
interface TimelineRow extends SyncRow { orderId?: string; toStatus?: string; note?: string; actorRole?: string; createdAt?: string }
interface VariantRow extends SyncRow { productId?: string; price?: string; unitName?: string; isActive?: boolean }
interface ProductRow extends SyncRow { imagesJson?: string[] | string; slug?: string; currentPrice?: string; retailPrice?: string }

export default function OrdersPage() {
  const router = useRouter()
  const { status } = useAuthStore()
  const cart = useCartStore()

  const [orders, setOrders] = useState<OrderRow[]>([])
  const [items, setItems] = useState<OrderItemRow[]>([])
  const [timelines, setTimelines] = useState<TimelineRow[]>([])
  const [variants, setVariants] = useState<VariantRow[]>([])
  const [products, setProducts] = useState<ProductRow[]>([])
  const [orderErrors, setOrderErrors] = useState<Record<string, string>>({})
  /** ডেড-লেটার (৮ চেষ্টা শেষ) — বাটন দিয়ে পুনরুদ্ধার */
  const [deadIds, setDeadIds] = useState<Set<string>>(new Set())
  const [expanded, setExpanded] = useState<string | null>(null)
  const [loaded, setLoaded] = useState(false)

  const reload = useCallback(async () => {
    try {
      const db = getDb()
      const [o, oi, tl, v, p] = await Promise.all([
        db.orders.toArray(), db.order_items.toArray(), db.order_timelines.toArray(),
        db.product_variants.toArray(), db.products.toArray(),
      ])
      setOrders([...(o as OrderRow[])].sort((a, b) => String(b.createdAt ?? '').localeCompare(String(a.createdAt ?? ''))))
      setItems(oi as OrderItemRow[])
      setTimelines(tl as TimelineRow[])
      setVariants((v as VariantRow[]).filter((x) => x.isActive !== false))
      setProducts(p as ProductRow[])
      // পুরনো placeholder রো পরিষ্কার — সার্ভারের আসল order_items যেসব অর্ডারে চলে এসেছে,
      // সেগুলোর লোকাল placeholder আর দরকার নেই (রি-অর্ডার ডুপ্লিকেটের মূল উৎস)
      try {
        const realByOrder = new Set(
          (oi as OrderItemRow[]).filter((x) => x.localPlaceholder !== true && x.orderId != null).map((x) => String(x.orderId)),
        )
        const stalePlaceholders = (oi as OrderItemRow[])
          .filter((x) => x.localPlaceholder === true && realByOrder.has(String(x.orderId)))
          .map((x) => String(x.id))
        if (stalePlaceholders.length) void db.order_items.bulkDelete(stalePlaceholders)
      } catch { /* ignore */ }
      // আউটবক্সে আটকে থাকা অর্ডারের শেষ সিঙ্ক-ত্রুটি — কার্ডে স্পষ্ট দেখানো হয়
      try {
        const ob = (await db.outbox.toArray()) as OutboxEntry[]
        const errs: Record<string, string> = {}
        const dead = new Set<string>()
        for (const e of ob) {
          if (e.table === 'orders') {
            if (e.lastError) errs[String(e.rowId)] = e.lastError
            if (e.deadAt != null || e.attempts >= 8) dead.add(String(e.rowId))
          }
        }
        setOrderErrors(errs)
        setDeadIds(dead)
      } catch { /* ignore */ }
    } catch { /* ignore */ }
    setLoaded(true)
  }, [])

  useEffect(() => {
    if (status === 'guest') { router.replace('/login?next=/orders'); return }
    if (status === 'authenticated') {
      const t = setTimeout(() => { void reload(); void startSyncLoop() }, 0)
      return () => clearTimeout(t)
    }
  }, [status, router, reload])

  // লাইভ — সিঙ্কে বদলানো ডেটা এলেই অটো-রিফ্রেশ (স্ট্যাটাস/OTP অটো আসে)
  useLiveSync(() => { void reload() }, 4000, [reload])

  // ULTRA-FAST: ৬-সেকেন্ড ফুল-Dexie রি-রিড টাইমার বাদ — useLiveSync সাবস্ক্রিপশনই
  // যথেষ্ট (পুলে আসল পরিবর্তন এলেই ফায়ার হয়; pull-interval ৪৫সে)। প্রতি ৬সে পাঁচ-টেবিল
  // toArray() CPU/মেমরি খেত — ডিভাইসে জরাজর হিস্ট্রিতে স্লো লাগত।

  if (status !== 'authenticated') {
    return <p className="animate-pulse py-16 text-center text-sm text-neutral-500">লোড হচ্ছে…</p>
  }

  const timelineOf = (oid: unknown): TimelineRow[] =>
    timelines.filter((t) => String(t.orderId) === String(oid)).sort((a, b) => String(a.createdAt ?? '').localeCompare(String(b.createdAt ?? '')))

  /** ব্যর্থ (dead-letter) সিঙ্ক পুনরুদ্ধার — অর্ডার হারায় না, আবার সার্ভারে যায় */
  const retrySync = async (): Promise<void> => {
    const n = await retryOutbox()
    toast(n > 0 ? `${n.toLocaleString('bn-BD')} টি ব্যর্থ সারি আবার চেষ্টা চলছে` : 'আবার চেষ্টা করার কিছু নেই')
    void reload()
  }

  const reorder = async (order: OrderRow): Promise<void> => {
    // localPlaceholder রো বাদ — সার্ভারের আসল order_items এলে ওগুলোর সাথে ডুপ্লিকেট হয়
    // (cart.add একই পণ্য মার্জ করে → কোয়ান্টিটি দ্বিগুণ হয়ে যেত)
    const its = items.filter((x) => x.orderId === order.id && x.localPlaceholder !== true)
    let added = 0
    for (const it of its) {
      const product = products.find((x) => String(x.id) === it.productId)
      if (!product) continue
      const variant = variants.find((x) => String(x.id) === it.variantId)
      await cart.add({
        productId: String(it.productId),
        variantId: variant ? String(variant.id) : '',
        productTitle: String(it.productNameSnapshot ?? product.title ?? ''),
        unitName: String(it.unitName ?? variant?.unitName ?? 'পিস'),
        unitPrice: Number(variant?.price ?? product.currentPrice ?? it.unitPrice ?? 0),
        retailPrice: Number(product.retailPrice ?? 0),
        quantity: Number(it.quantity ?? 1),
        // টোকেন-অর্ডারের লাইন আবার টোকেন-লাইন হিসেবে যায় (আগে বাদ পড়ত → প্রিভিউ ৳/টোকেন ভুল দেখাত)
        tokenOnly: Boolean(it.paidWithTokens) || Boolean(product.tokenOnly),
      })
      added += 1
    }
    toast(added > 0 ? `${added.toLocaleString('bn-BD')} আইটেম কার্টে যোগ হয়েছে — আবার অর্ডার করুন` : 'পণ্য পাওয়া যায়নি', added > 0 ? 'ok' : 'err')
    if (added > 0) router.push('/cart')
  }

  return (
    <div className="mx-auto max-w-4xl space-y-4">
      <div className="flex items-center justify-between">
        <h1 className="text-lg font-extrabold text-neutral-800">আমার অর্ডার <span className="text-sm font-normal text-neutral-400">({orders.length.toLocaleString('bn-BD')})</span></h1>
        <Link href="/products" className="text-xs font-semibold text-teal-700 hover:underline">নতুন অর্ডার করুন →</Link>
      </div>

      {!loaded ? (
        <p className="animate-pulse py-10 text-center text-sm text-neutral-500">অর্ডার লোড হচ্ছে…</p>
      ) : orders.length === 0 ? (
        <div className="rounded-xl border border-dashed border-neutral-300 p-10 text-center">
          <p className="text-4xl">📦</p>
          <p className="mt-2 text-sm font-semibold text-neutral-600">এখনো কোনো অর্ডার নেই</p>
          <Link href="/products" className="mt-4 inline-block rounded-lg bg-teal-600 px-5 py-2.5 text-sm font-bold text-white hover:bg-teal-700">কেনাকাটা শুরু করুন</Link>
        </div>
      ) : (
        <ul className="space-y-3">
          {orders.map((o) => {
            const st = String(o.status ?? 'PENDING')
            // চেকআউটে বসানো লোকাল placeholder-আইটেম — সার্ভারের আসল রো এলে ওগুলো লুকানো
            const rawIts = items.filter((x) => x.orderId === o.id)
            const realIts = rawIts.filter((x) => x.localPlaceholder !== true)
            const its = realIts.length > 0 ? realIts : rawIts
            const active = !['DELIVERED', 'CANCELLED', 'RETURNED'].includes(st)
            const tl = timelineOf(o.id)
            const isOpen = expanded === String(o.id)
            // অফলাইন-তৈরি অর্ডার (সিঙ্ক হয়নি) — 'local-pending' দেখানো হয় না
            const unsynced = !o.orderNo || o.orderNo === 'local-pending'
            const syncErr = orderErrors[String(o.id)]
            return (
              <li key={String(o.id)} className="rounded-xl border border-neutral-200 bg-white p-4 shadow-sm">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    {unsynced ? (
                      <p className="text-sm font-bold text-amber-700">
                        {deadIds.has(String(o.id)) ? '⚠ সিঙ্ক ব্যর্থ — নিচের বাটনে চাপুন' : '⏳ সিঙ্ক হচ্ছে…'}
                        {deadIds.has(String(o.id)) ? '' : <span className="font-normal text-neutral-500"> (নেট এলেই অর্ডার নম্বর বসবে)</span>}
                      </p>
                    ) : (
                      <p className="font-mono text-sm font-bold">{String(o.orderNo ?? '')}</p>
                    )}
                    <p className="text-xs text-neutral-500">
                      {bnTime(o.createdAt)} · {unsynced ? 'সাশ্রয় সিঙ্কের পরে আসবে' : `সাশ্রয় ${taka(o.savingsAmount)}`} · {payBn(o.paymentMethod)}
                    </p>
                  </div>
                  <span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${STATUS_CLS[st] ?? 'bg-neutral-100 text-neutral-600'}`}>
                    {STATUS_BN[st] ?? st}
                  </span>
                </div>

                <ul className="mt-2.5 space-y-1">
                  {its.map((oi) => (
                    <li key={String(oi.id)} className="flex min-w-0 items-center justify-between gap-2 text-sm">
                      <span className="min-w-0 flex-1 break-words text-neutral-700">• {String(oi.productNameSnapshot)} × {Number(oi.quantity ?? 0).toLocaleString('bn-BD')} {String(oi.unitName ?? '')}</span>
                      {/* টোকেনে কেনা লাইন — ৳ নয়, যে টোকেন কাটা হয়েছে সেটাই দেখায় */}
                      <b className="flex-none text-neutral-700">{Number(oi.tokensPaid ?? 0) > 0 ? <span className="text-teal-700">🎟 {Number(oi.tokensPaid).toLocaleString('bn-BD')} টোকেন</span> : taka(oi.lineTotal)}</b>
                    </li>
                  ))}
                </ul>

                {syncErr && (
                  <div className="mt-2 rounded-lg bg-red-50 px-2.5 py-1.5 text-xs text-red-700">
                    ⚠ সিঙ্কে সমস্যা: {syncErr}
                    {deadIds.has(String(o.id)) ? (
                      <>
                        <span className="text-neutral-500"> — অটো-চেষ্টা বন্ধ হয়েছে</span>
                        <button onClick={() => void retrySync()} className="ml-2 rounded bg-red-600 px-3 py-2 font-bold text-white hover:bg-red-700">আবার চেষ্টা করুন</button>
                      </>
                    ) : (
                      <span className="text-neutral-500"> — নেট চালু থাকলে অটো-চেষ্টা চলছে</span>
                    )}
                  </div>
                )}

                {/* অ্যাকশন-রো — মোবাইলে দুই সারিতে সুন্দরভাবে মোড়ানো (রিভিউ-চিপগুলো
                    আর ওভারফ্লো/কুচকে যায় না); ডেস্কটপে এক সারিতে দুই পাশে */}
                <div className="mt-3 space-y-2 border-t border-neutral-100 pt-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-bold">মোট: {unsynced ? <span className="text-amber-700">সিঙ্কের পরে হিসাব আসবে</span> : taka(o.total)}</span>
                    <button onClick={() => void reorder(o)} className="flex-none rounded-lg border border-orange-400 px-3 py-2.5 text-xs font-bold text-orange-600 hover:bg-orange-50">🔁 রি-অর্ডার</button>
                  </div>
                  {(st === 'DELIVERED' && realIts.some((ri) => products.find((x) => String(x.id) === String(ri.productId))?.slug) || tl.length > 0) && (
                    <div className="flex flex-wrap items-center gap-2">
                      {/* প্রতিটি ডেলিভারড আইটেমে রিভিউ — শুধু প্রথম আইটেম নয়;
                          মোবাইলে প্রতিটি চিপ পুরো-প্রস্থের ট্যাপ-টার্গেট, ডেস্কটপে অটো-প্রস্থ */}
                      {st === 'DELIVERED' && realIts.slice(0, 4).map((ri) => {
                        const p = products.find((x) => String(x.id) === String(ri.productId))
                        return p?.slug ? (
                          <Link key={String(ri.id)} href={`/product/${String(p.slug)}#review`} className="w-full min-w-0 truncate rounded-lg border border-amber-400 bg-amber-50 px-3 py-2 text-center text-xs font-bold text-amber-700 hover:bg-amber-100 sm:w-auto sm:max-w-[11rem] sm:text-left" title={`রিভিউ: ${String(ri.productNameSnapshot ?? '')}`}>★ রিভিউ: {String(ri.productNameSnapshot ?? 'পণ্য')}</Link>
                        ) : null
                      })}
                      {tl.length > 0 && (
                        <button onClick={() => setExpanded(isOpen ? null : String(o.id))} className="w-full rounded-lg border border-neutral-300 px-3 py-2 text-xs font-semibold text-neutral-600 hover:bg-neutral-50 sm:w-auto sm:px-3 sm:py-1.5">
                          {isOpen ? 'টাইমলাইন বন্ধ' : 'টাইমলাইন দেখুন'}
                        </button>
                      )}
                    </div>
                  )}
                </div>

                {/* ডেলিভারি OTP — বড় করে দেখানো: ডেলিভারি ম্যান আসলে কাস্টমার এটাই দেখাবে */}
                {active && !unsynced && (
                  typeof o.deliveryOtp === 'string' ? (
                    <div className="mt-3 flex items-center gap-3 rounded-xl border border-teal-300 bg-teal-50 px-3 py-2">
                      <div className="min-w-0">
                        <p className="text-xs font-extrabold text-teal-800">ডেলিভারি OTP</p>
                        <p className="text-[11px] leading-tight text-teal-700/80">ডেলিভারি ম্যানকে এই কোডটি দিন — তারপরই ডেলিভারি সম্পন্ন হবে</p>
                      </div>
                      <b className="ml-auto flex-none font-mono text-2xl tracking-[0.3em] text-teal-900">{String(o.deliveryOtp)}</b>
                    </div>
                  ) : (
                    <p className="mt-3 text-[11px] text-neutral-400">ডেলিভারি OTP সিঙ্ক হলে এখানে দেখা যাবে…</p>
                  )
                )}

                {isOpen && (
                  <ol className="mt-3 space-y-0 border-l-2 border-teal-200 pl-4">
                    {tl.map((t, i) => (
                      <li key={String(t.id)} className="relative pb-3">
                        <span className={`absolute -left-[1.42rem] top-1 h-2.5 w-2.5 rounded-full ${i === tl.length - 1 ? 'bg-teal-600' : 'bg-teal-300'}`} />
                        <p className="text-sm font-semibold">{STATUS_BN[String(t.toStatus)] ?? String(t.toStatus)}</p>
                        <p className="text-xs text-neutral-500">
                          {bnTime(t.createdAt)}{t.note ? ` · ${String(t.note)}` : ''}{t.actorRole ? ` · ${actorBn(t.actorRole)}` : ''}
                        </p>
                      </li>
                    ))}
                  </ol>
                )}
              </li>
            )
          })}
        </ul>
      )}
    </div>
  )
}
