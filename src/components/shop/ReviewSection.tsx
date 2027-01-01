'use client'

/**
 * রিজকো — রিভিউ সেকশন (Daraz/Amazon-স্টাইল, ছবি-সহ)
 * স্টার-ব্রেকডাউন + রিভিউ তালিকা (পেজিনেটেড, ছবি-থাম্বনেইল + লাইটবক্স) + রিভিউ ফর্ম।
 * সার্ভার যাচাই করে "ভেরিফায়েড ক্রয়" ব্যাজ দেয়; ছবি আগে /api/upload/review → ImgBB।
 */
import { useCallback, useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import Image from 'next/image'
import { useAuthStore } from '@/stores/auth'
import { toast } from '@/components/shop/Toast'
import { StarRating } from '@/components/shop/StarRating'
import { bnTime, bnNum } from '@/lib/format'
import { compressImage } from '@/lib/image-compress'
import type { ReviewVM } from '@/lib/catalog'

interface Summary {
  items: ReviewVM[]
  total: number
  avg: number
  stars: Record<1 | 2 | 3 | 4 | 5, number>
  page?: number
  mine?: boolean
}

const MAX_PHOTOS = 5

export function ReviewSection({ productId, initial }: { productId: string; initial: Summary }) {
  const { status } = useAuthStore()
  const [data, setData] = useState<Summary>(initial)
  const [page, setPage] = useState(1)
  const [loading, setLoading] = useState(false)
  const [formOpen, setFormOpen] = useState(false)
  const [rating, setRating] = useState(5)
  const [comment, setComment] = useState('')
  const [submitting, setSubmitting] = useState(false)
  // নিজের রিভিউ আছে কি না — সার্ভারের `mine` ফ্ল্যাগ (নাম-ম্যাচিং আর নয়, মাস্কড-ফোনে ভুল হত)
  const [mine, setMine] = useState<boolean>(initial.mine ?? false)
  // ছবি-সহ রিভিউ — আপলোড-চলাকালীন প্রিভিউ + বিজি স্টেট
  const [photos, setPhotos] = useState<string[]>([])
  const [uploading, setUploading] = useState(false)
  const fileRef = useRef<HTMLInputElement>(null)
  // লাইটবক্স — থাম্বনেইলে চাপলে বড় করে দেখা
  const [lightbox, setLightbox] = useState<string | null>(null)

  // লগইন থাকলে সেশন টোকেন হেডারে — নিজের লুকানো রিভিউও তালিকায় আসবে
  const fetchPage = useCallback(async (pg: number): Promise<void> => {
    setLoading(true)
    try {
      const { getMeta } = await import('@/lib/db')
      const token = await getMeta<string>('session_token')
      const res = await fetch(`/api/catalog/reviews?productId=${encodeURIComponent(productId)}&page=${pg}`, {
        headers: token ? { authorization: `Bearer ${token}` } : {},
      })
      const json = (await res.json()) as { ok?: boolean; mine?: boolean } & Summary
      if (json.ok) {
        setData(json)
        setPage(pg)
        if (typeof json.mine === 'boolean') setMine(json.mine)
      }
    } catch { /* অফলাইন */ }
    setLoading(false)
  }, [productId])

  useEffect(() => {
    // লগইন/পেজ-লোডে একবারই ফেচ — টোকেনসহ; `mine` এখান থেকেই সেট হয়
    // (আগে দুটো ডুপ্লিকেট ফেচ + নাম-ম্যাচিং ছিল — অপচয় ও ভুল ছিল)
    if (status !== 'authenticated') return
    const t = setTimeout(() => void fetchPage(1), 0)
    return () => clearTimeout(t)
  }, [status, productId, fetchPage])

  /** ছবি বাছাই → কমপ্রেস → ImgBB (/api/upload/review) → প্রিভিউ স্টেট */
  const addPhotos = async (files: FileList | null): Promise<void> => {
    if (!files?.length) return
    const room = MAX_PHOTOS - photos.length
    if (room <= 0) { toast(`সর্বোচ্চ ${bnNum(MAX_PHOTOS)}টি ছবি`, 'err'); return }
    const list = Array.from(files).slice(0, room)
    setUploading(true)
    const added: string[] = []
    for (const f of list) {
      try {
        const dataUrl = await compressImage(f, 1600, 0.82)
        const { getMeta } = await import('@/lib/db')
        const token = await getMeta<string>('session_token')
        const res = await fetch('/api/upload/review', {
          method: 'POST',
          headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
          body: JSON.stringify({ imageBase64: dataUrl, name: f.name.slice(0, 60) }),
        })
        const json = (await res.json()) as { ok?: boolean; url?: string; error?: { message: string } }
        if (json.ok && json.url) added.push(json.url)
        else toast(json.error?.message ?? 'ছবি আপলোড ব্যর্থ', 'err')
      } catch {
        toast('ছবি আপলোড ব্যর্থ — আবার চেষ্টা করুন', 'err')
      }
    }
    if (added.length) setPhotos((p) => [...p, ...added].slice(0, MAX_PHOTOS))
    setUploading(false)
    if (fileRef.current) fileRef.current.value = ''
  }

  const submit = async (): Promise<void> => {
    if (!comment.trim() && !photos.length) { toast('মন্তব্য লিখুন বা ছবি দিন', 'err'); return }
    if (uploading) { toast('ছবি আপলোড হচ্ছে — একটু অপেক্ষা করুন', 'err'); return }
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
        body: JSON.stringify({ productId, rating, comment: comment.trim(), images: photos }),
      })
      const json = (await res.json()) as { ok?: boolean; error?: { message: string }; updated?: boolean; mine?: boolean } & Summary
      if (json.ok) {
        setData(json)
        setFormOpen(false)
        setComment('')
        setPhotos([])
        setMine(true)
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
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-neutral-100 px-4 py-3">
        <h2 className="text-base font-bold">রেটিং ও রিভিউ <span className="text-sm font-normal text-neutral-400">({bnNum(data.total)})</span></h2>
        {status === 'authenticated' ? (
          <button
            onClick={() => setFormOpen((v) => !v)}
            className="rounded-lg border-2 border-orange-500 px-3 py-1.5 text-xs font-bold text-orange-600 hover:bg-orange-50"
          >
            {formOpen ? 'বন্ধ করুন' : mine ? (
              <>
                <span className="sm:hidden">এডিট</span>
                <span className="hidden sm:inline">আমার রিভিউ এডিট করুন</span>
              </>
            ) : (
              <>
                <span className="sm:hidden">রিভিউ দিন</span>
                <span className="hidden sm:inline">রিভিউ লিখুন</span>
              </>
            )}
          </button>
        ) : (
          <Link href="/login?next=/products" className="text-xs font-semibold text-teal-700 hover:underline">রিভিউ দিতে লগইন করুন →</Link>
        )}
      </div>

      {/* সামারি + ফর্ম */}
      <div className="grid items-center gap-4 p-4 sm:grid-cols-[auto_1fr]">
        <div className="flex flex-col items-center justify-center rounded-lg bg-neutral-50 px-4 py-3 sm:px-6 sm:py-4">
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
          <div className="-mx-1.5 mt-1.5 flex gap-0.5">
            {[1, 2, 3, 4, 5].map((s) => (
              <button
                key={s}
                onClick={() => setRating(s)}
                className={`p-1.5 text-3xl sm:text-2xl transition ${s <= rating ? 'text-amber-400' : 'text-neutral-300'}`}
                aria-label={`${bnNum(s)} স্টার`}
              >★</button>
            ))}
          </div>
          <textarea
            value={comment}
            onChange={(e) => setComment(e.target.value)}
            placeholder="পণ্যটি কেমন ছিল? ডেলিভারি, মান, দাম — যা জানেন লিখুন…"
            rows={3}
            className="mt-2 w-full rounded-lg border border-neutral-300 px-3 py-2 text-base outline-none focus:border-teal-500"
          />
          {/* ছবি-সহ রিভিউ — বিশ্বাস বাড়ায়: আসল পণ্যের ছবি দিলে অন্য ক্রেতারা নিশ্চিন্তে কেনে */}
          <div className="mt-2">
            <div className="flex flex-wrap items-center gap-2">
              {photos.map((u) => (
                <span key={u} className="relative">
                  {/* ULTRA-FAST: next/image — ImgBB-অরিজিনাল (১-৪MB) নয়, ৫৬px সাইজড ভার্সন */}
                  <Image src={u} alt="রিভিউ ছবি" width={56} height={56} sizes="56px" className="h-14 w-14 rounded-lg border border-neutral-300 object-cover" />
                  <button
                    onClick={() => setPhotos((p) => p.filter((x) => x !== u))}
                    className="absolute -right-1.5 -top-1.5 flex h-11 w-11 items-center justify-center rounded-full bg-red-500 text-xs font-bold text-white"
                    aria-label="ছবি সরান"
                  >✕</button>
                </span>
              ))}
              {photos.length < MAX_PHOTOS && (
                <button
                  onClick={() => fileRef.current?.click()}
                  disabled={uploading}
                  className="flex h-14 w-14 flex-col items-center justify-center rounded-lg border-2 border-dashed border-neutral-300 text-[11px] font-semibold text-neutral-500 hover:border-teal-400 hover:text-teal-600 disabled:opacity-50"
                >
                  {uploading ? '…' : <>📷<span>ছবি</span></>}
                </button>
              )}
            </div>
            <input ref={fileRef} type="file" accept="image/*" multiple className="hidden" onChange={(e) => void addPhotos(e.target.files)} />
            <p className="mt-1 text-[11px] text-neutral-400">সর্বোচ্চ {bnNum(MAX_PHOTOS)}টি ছবি — আপলোডের আগে ছোট করে সংকুচিত হয়</p>
          </div>
          <button
            onClick={() => void submit()}
            disabled={submitting || uploading}
            className="mt-2 rounded-lg bg-teal-600 px-5 py-2 text-sm font-bold text-white hover:bg-teal-700 disabled:opacity-50"
          >
            {submitting ? 'জমা হচ্ছে…' : uploading ? 'ছবি আপলোড হচ্ছে…' : 'রিভিউ জমা দিন'}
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
            {r.images.length > 0 && (
              <div className="mt-2 flex flex-wrap gap-2">
                {r.images.map((u) => (
                  // ULTRA-FAST: next/image — ৮০px থাম্ব, লাইটবক্সে বড় ভার্সন
                  <Image
                    key={u}
                    src={u}
                    alt="রিভিউ ছবি"
                    width={80}
                    height={80}
                    sizes="80px"
                    loading="lazy"
                    onClick={() => setLightbox(u)}
                    className="h-20 w-20 cursor-zoom-in rounded-lg border border-neutral-200 object-cover transition hover:opacity-90"
                  />
                ))}
              </div>
            )}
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
            className="rounded-lg border border-neutral-300 px-3.5 py-2.5 text-[13px] font-semibold text-neutral-600 disabled:opacity-40"
          >← আগের</button>
          <span className="text-xs text-neutral-500">পৃষ্ঠা {bnNum(page)}</span>
          <button
            onClick={() => void fetchPage(page + 1)}
            // আগে items.length < 10 ছিল — ঠিক ১০-র শেষ পেজে 'পরের' ভুলভাবে চালু থাকত
            disabled={page * 10 >= data.total || loading}
            className="rounded-lg border border-neutral-300 px-3.5 py-2.5 text-[13px] font-semibold text-neutral-600 disabled:opacity-40"
          >পরের →</button>
        </div>
      )}

      {/* লাইটবক্স — ছবিতে চাপলে পুরস্ক্রিনে বড় করে দেখা */}
      {lightbox && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4"
          onClick={() => setLightbox(null)}
          role="dialog"
          aria-label="রিভিউ ছবি"
        >
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={lightbox} alt="রিভিউ ছবি বড়" className="max-h-[85vh] max-w-full rounded-xl object-contain shadow-2xl" />
          <button className="absolute right-4 top-4 rounded-full bg-white/90 px-3 py-1.5 text-sm font-bold text-neutral-700" onClick={() => setLightbox(null)}>✕ বন্ধ</button>
        </div>
      )}
    </section>
  )
}
