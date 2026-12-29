'use client'

/**
 * রিজকো — রিভিউ সেকশন (Daraz/Amazon-স্টাইল)
 * স্টার-ব্রেকডাউন + রিভিউ তালিকা (পেজিনেটেড) + রিভিউ লেখার ফর্ম।
 * সার্ভার যাচাই করে "ভেরিফায়েড ক্রয়" ব্যাজ দেয়।
 */
import { useCallback, useEffect, useState } from 'react'
import { useAuthStore } from '@/stores/auth'
import { toast } from '@/components/shop/Toast'
import { StarRating } from '@/components/shop/StarRating'
import { bnTime, bnNum } from '@/lib/format'
import type { ReviewVM } from '@/lib/catalog'

interface Summary {
  items: ReviewVM[]
  total: number
  avg: number
  stars: Record<1 | 2 | 3 | 4 | 5, number>
  page?: number
}

export function ReviewSection({ productId, initial }: { productId: string; initial: Summary }) {
  const { status, user } = useAuthStore()
  const [data, setData] = useState<Summary>(initial)
  const [page, setPage] = useState(1)
  const [loading, setLoading] = useState(false)
  const [formOpen, setFormOpen] = useState(false)
  const [rating, setRating] = useState(5)
  const [comment, setComment] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [myReviewDone, setMyReviewDone] = useState(false)

  // লগইন থাকলে সেশন টোকেন হেডারে — নিজের লুকানো রিভিউও তালিকায় আসবে
  const fetchPage = useCallback(async (pg: number) => {
    setLoading(true)
    try {
      const { getMeta } = await import('@/lib/db')
      const token = await getMeta<string>('session_token')
      const res = await fetch(`/api/catalog/reviews?productId=${encodeURIComponent(productId)}&page=${pg}`, {
        headers: token ? { authorization: `Bearer ${token}` } : {},
      })
      const json = (await res.json()) as { ok?: boolean } & Summary
      if (json.ok) {
        setData(json)
        setPage(pg)
      }
    } catch { /* অফলাইন */ }
    setLoading(false)
  }, [productId])

  useEffect(() => {
    // লগইন করা থাকলে নিজের রিভিউ আছে কি না দেখা (আপডেট মোডের জন্য)
    if (status !== 'authenticated') return
    const t = setTimeout(() => void fetchPage(1), 0) // effect-বডিতে সরাসরি setState নয়
    // নিজের রিভিউ খুঁজতেও টোকেন দরকার (লুকানো রিভিউ টোকেন ছাড়া আসে না)
    const myFetch = (async () => {
      const { getMeta } = await import('@/lib/db')
      const token = await getMeta<string>('session_token')
      return fetch(`/api/catalog/reviews?productId=${encodeURIComponent(productId)}&page=1`, {
        headers: token ? { authorization: `Bearer ${token}` } : {},
      }).then((r) => r.json())
    })()
      .then((j: { ok?: boolean } & Summary) => {
        if (j.ok && user && j.items.some((x) => x.authorName === (user.name ?? user.phone))) setMyReviewDone(true)
      })
      .catch(() => undefined)
    return () => { clearTimeout(t); void myFetch }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [status, productId])

  const submit = async (): Promise<void> => {
    if (!comment.trim()) { toast('মন্তব্য লিখুন', 'err'); return }
    setSubmitting(true)
    try {
      // সেশন টোকেন ছাড়া POST সবসময় ৪০১ দেয় ("সেশন এক্সপায়ার") — অবশ্যই বেয়ার টোকেন যেতে হবে
      const { getMeta } = await import('@/lib/db')
      const token = await getMeta<string>('session_token')
      const res = await fetch('/api/catalog/reviews', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          ...(token ? { authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({ productId, rating, comment: comment.trim() }),
      })
      const json = (await res.json()) as { ok?: boolean; error?: { message: string }; updated?: boolean } & Summary
      if (json.ok) {
        setData(json)
        setFormOpen(false)
        setComment('')
        setMyReviewDone(true)
        toast(json.updated ? 'রিভিউ আপডেট হয়েছে' : 'রিভিউ দেওয়া হয়েছে — ধন্যবাদ!')
      } else {
        toast(json.error?.message ?? 'রিভিউ ব্যর্থ', 'err')
      }
    } catch {
      toast('নেটওয়ার্ক সমস্যা — আবার চেষ্টা করুন', 'err')
    }
    setSubmitting(false)
  }

  const pct = (n: number): number => (data.total ? Math.round((n / data.total) * 100) : 0)

  return (
    <section id="review" className="rounded-xl border border-neutral-200 bg-white shadow-sm scroll-mt-32">
      <div className="flex items-center justify-between border-b border-neutral-100 px-4 py-3">
        <h2 className="text-base font-bold">রেটিং ও রিভিউ <span className="text-sm font-normal text-neutral-400">({bnNum(data.total)})</span></h2>
        {status === 'authenticated' ? (
          <button
            onClick={() => setFormOpen((v) => !v)}
            className="rounded-lg border-2 border-orange-500 px-3 py-1.5 text-xs font-bold text-orange-600 hover:bg-orange-50"
          >
            {formOpen ? 'বন্ধ করুন' : myReviewDone ? 'আমার রিভিউ এডিট করুন' : 'রিভিউ লিখুন'}
          </button>
        ) : (
          <span className="text-xs text-neutral-400">রিভিউ দিতে লগইন করুন</span>
        )}
      </div>

      {/* সামারি + ফর্ম */}
      <div className="grid gap-4 p-4 sm:grid-cols-[auto_1fr]">
        <div className="flex flex-col items-center justify-center rounded-lg bg-neutral-50 px-6 py-4">
          <p className="text-3xl font-extrabold text-amber-500">{data.avg ? data.avg.toLocaleString('bn-BD') : '—'}</p>
          <StarRating rating={data.avg} size={16} />
          <p className="mt-1 text-xs text-neutral-500">{bnNum(data.total)} টি রিভিউ</p>
        </div>
        <div className="space-y-1.5">
          {([5, 4, 3, 2, 1] as const).map((s) => (
            <div key={s} className="flex items-center gap-2 text-xs">
              <span className="w-6 text-neutral-500">{bnNum(s)}★</span>
              <div className="h-2 flex-1 overflow-hidden rounded-full bg-neutral-100">
                <div className="h-full rounded-full bg-amber-400" style={{ width: `${pct(data.stars[s])}%` }} />
              </div>
              <span className="w-8 text-right text-neutral-400">{bnNum(data.stars[s])}</span>
            </div>
          ))}
        </div>
      </div>

      {formOpen && status === 'authenticated' && (
        <div className="mx-4 mb-4 rounded-xl border border-teal-200 bg-teal-50/50 p-4">
          <p className="text-sm font-semibold">আপনার রেটিং</p>
          <div className="mt-1.5 flex gap-1">
            {[1, 2, 3, 4, 5].map((s) => (
              <button
                key={s}
                onClick={() => setRating(s)}
                className={`text-2xl transition ${s <= rating ? 'text-amber-400' : 'text-neutral-300'}`}
                aria-label={`${s} স্টার`}
              >★</button>
            ))}
          </div>
          <textarea
            value={comment}
            onChange={(e) => setComment(e.target.value)}
            placeholder="পণ্যটি কেমন ছিল? ডেলিভারি, মান, দাম — যা জানেন লিখুন…"
            rows={3}
            className="mt-2 w-full rounded-lg border border-neutral-300 px-3 py-2 text-sm outline-none focus:border-teal-500"
          />
          <button
            onClick={() => void submit()}
            disabled={submitting}
            className="mt-2 rounded-lg bg-teal-600 px-5 py-2 text-sm font-bold text-white hover:bg-teal-700 disabled:opacity-50"
          >
            {submitting ? 'জমা হচ্ছে…' : 'রিভিউ জমা দিন'}
          </button>
        </div>
      )}

      {/* তালিকা */}
      <ul className="divide-y divide-neutral-100 px-4 pb-2">
        {data.items.length === 0 && (
          <li className="py-6 text-center text-sm text-neutral-400">এখনো কোনো রিভিউ নেই — প্রথম রিভিউটি আপনিই দিন!</li>
        )}
        {data.items.map((r) => (
          <li key={r.id} className="py-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <span className="flex h-8 w-8 items-center justify-center rounded-full bg-teal-100 text-xs font-bold text-teal-700">
                  {r.authorName.charAt(0)}
                </span>
                <div>
                  <p className="text-sm font-semibold">{r.authorName}</p>
                  {r.isVerifiedPurchase && (
                    <span className="rounded bg-green-100 px-1.5 py-0.5 text-[10px] font-bold text-green-700">✔ ভেরিফায়েড ক্রয়</span>
                  )}
                </div>
              </div>
              <span className="text-[11px] text-neutral-400">{bnTime(r.createdAt)}</span>
            </div>
            <StarRating rating={r.rating} size={13} className="mt-1.5" />
            {r.comment && <p className="mt-1 text-sm leading-relaxed text-neutral-600">{r.comment}</p>}
            {!r.isActive && (
              <p className="mt-1.5 rounded-lg bg-amber-50 px-2.5 py-1.5 text-[11px] font-semibold text-amber-700">
                এই রিভিউটি অ্যাডমিন লুকিয়েছে — স্টোরে অন্য কাস্টমার দেখছে না, শুধু আপনি দেখছেন।
              </p>
            )}
          </li>
        ))}
      </ul>

      {data.total > data.items.length && (
        <div className="flex items-center justify-between border-t border-neutral-100 px-4 py-3">
          <button
            onClick={() => void fetchPage(Math.max(1, page - 1))}
            disabled={page <= 1 || loading}
            className="rounded-lg border border-neutral-300 px-3 py-1.5 text-xs font-semibold text-neutral-600 disabled:opacity-40"
          >← আগের</button>
          <span className="text-xs text-neutral-500">পৃষ্ঠা {bnNum(page)}</span>
          <button
            onClick={() => void fetchPage(page + 1)}
            disabled={data.items.length < 10 || loading}
            className="rounded-lg border border-neutral-300 px-3 py-1.5 text-xs font-semibold text-neutral-600 disabled:opacity-40"
          >পরের →</button>
        </div>
      )}
    </section>
  )
}
