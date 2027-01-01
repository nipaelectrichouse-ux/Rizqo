'use client'

/**
 * রিজকো — হেডার (Daraz-স্টাইল)
 * লোগো + সেন্টার সার্চ (অটোকমপ্লিট) + উইশলিস্ট/অ্যাকাউন্ট/কার্ট + নোটিফিকেশন ঘণ্টা।
 * অফলাইন-ফার্স্ট: সেশন Dexie থেকে, কার্ট zustand, নোটিফিকেশন Dexie।
 */
import { useCallback, useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import Image from 'next/image'
import { useRouter } from 'next/navigation'
import { useAuthStore } from '@/stores/auth'
import { useCartStore, cartTotals } from '@/stores/cart'
import { useWishlistStore } from '@/stores/wishlist'
import { getDb, getMeta, setMeta, type SyncRow } from '@/lib/db'
import { startSyncLoop } from '@/lib/sync/client'
import { useLiveSync } from '@/lib/realtime'
import { taka, bnTime } from '@/lib/format'
import { SyncBadge } from '@/components/sync-badge'

interface Suggest {
  products: { slug: string; title: string; image: string | null; price: number }[]
  categories: { slug: string; name: string }[]
}

interface NotifRow extends SyncRow { title?: string; body?: string; priority?: string; sentAt?: string; updatedAt?: string }

export function Header({ shopName = 'রিজকো', tagline = 'রিজকো ভান্ডারে সবকিছু পাইকারি দামে', logoUrl = '' }: { shopName?: string; tagline?: string; logoUrl?: string }) {
  const router = useRouter()
  const { status, user, init, logout, refresh } = useAuthStore()
  const cart = useCartStore()
  const wish = useWishlistStore()

  const [q, setQ] = useState('')
  const [suggest, setSuggest] = useState<Suggest | null>(null)
  const [suggestOpen, setSuggestOpen] = useState(false)
  const [accountOpen, setAccountOpen] = useState(false)
  const [notifOpen, setNotifOpen] = useState(false)
  const [notifs, setNotifs] = useState<NotifRow[]>([])
  const [lastRead, setLastRead] = useState(0)
  const boxRef = useRef<HTMLDivElement>(null)
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  const { count } = cartTotals(cart.items)

  // নোটিফিকেশন Dexie রি-রিড — মাউন্টেও, লাইভ সিঙ্কেও একই ফাংশন
  const readNotifs = useCallback(() => {
    getDb().notifications.toArray().then((rows) => setNotifs([...(rows as NotifRow[])].sort((a, b) => String(b.updatedAt ?? '').localeCompare(String(a.updatedAt ?? ''))))).catch(() => undefined)
  }, [])

  useEffect(() => {
    startSyncLoop() // প্রতি শপ পেজে পুল-লুপ — প্রোডাক্ট/কার্ট/হোমেও লাইভ সিঙ্ক চলে
    const t = setTimeout(() => {
      void init()
      void cart.load()
      // ULTRA-FAST: গেস্টে /api/wishlist ফেচ = নিশ্চিত 401 রাউন্ড-ট্রিপ — স্কিপ;
      // লগইন-পরবর্তী toggle স্টোরে হয়, সেশন থাকলেই লোড
      void getMeta<string>('session_token').then((tok) => { if (tok) return wish.load().catch(() => undefined) })
      void getMeta<number>('notif_last_read').then((v) => setLastRead(v ?? 0))
      readNotifs()
    }, 0)
    return () => clearTimeout(t)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // লাইভ — নোটিফিকেশন বদলালে অটো আপডেট (২.৫সে ওয়ানশট টাইমারের বদলে)
  useLiveSync((tables) => {
    if (tables.includes('notifications')) readNotifs()
    if (tables.includes('orders')) void refresh()
  }, 4000, [readNotifs, refresh])

  // সার্চ সাজেশন — ডিবাউন্স
  const fetchSuggest = useCallback((term: string) => {
    if (debounceRef.current) clearTimeout(debounceRef.current)
    if (!term.trim()) { setSuggest(null); setSuggestOpen(false); return }
    debounceRef.current = setTimeout(async () => {
      try {
        const res = await fetch(`/api/catalog/suggest?q=${encodeURIComponent(term.trim())}`)
        const json = (await res.json()) as { ok?: boolean } & Suggest
        if (json.ok) { setSuggest({ products: json.products ?? [], categories: json.categories ?? [] }); setSuggestOpen(true) }
      } catch { /* অফলাইন — সাজেশন নেই */ }
    }, 250)
  }, [])

  useEffect(() => {
    const onClick = (e: MouseEvent): void => {
      if (boxRef.current && !boxRef.current.contains(e.target as Node)) setSuggestOpen(false)
    }
    document.addEventListener('click', onClick)
    return () => document.removeEventListener('click', onClick)
  }, [])

  const goSearch = (term: string): void => {
    const t = term.trim()
    if (!t) return
    setSuggestOpen(false)
    router.push(`/search?q=${encodeURIComponent(t)}`)
  }

  const submitSearch = (e: React.FormEvent): void => {
    e.preventDefault()
    goSearch(q)
  }

  const unreadCount = notifs.filter((n) => Date.parse(String(n.updatedAt ?? '')) > lastRead).length

  const markNotifsRead = async (): Promise<void> => {
    const now = Date.now()
    await setMeta('notif_last_read', now)
    setLastRead(now)
  }

  return (
    <header className="sticky top-0 z-40 w-full border-b border-neutral-200 bg-white shadow-sm">
      {/* উপরের স্ট্রিপ */}
      <div className="hidden bg-teal-700 text-white md:block">
        <div className="mx-auto flex max-w-7xl items-center justify-between px-4 py-1.5 text-xs">
          <p>পাইকারি গোডাউন থেকে সরাসরি ঘরে — প্রতিটি অর্ডারে সাশ্রয় গোনা হয়</p>
          <div className="flex items-center gap-4">
            <SyncBadge />
            <Link href="/orders" className="hover:underline">অর্ডার ট্র্যাক করুন</Link>
            <span>সাপোর্ট: ০১৭০০-০০০০০১</span>
          </div>
        </div>
      </div>

      <div className="mx-auto flex max-w-7xl items-center gap-1.5 px-2.5 py-2.5 sm:px-3 md:gap-6 md:px-4">
      {/* লোগো — ERP-সেট লোগো-ছবি থাকলে সেটাই, নইলে 'র' অক্ষর-লোগো */}
        <Link href="/" className="flex flex-none items-center gap-2">
          {logoUrl ? (
            <Image src={logoUrl} alt={shopName} width={36} height={36} sizes="36px" className="h-9 w-9 rounded-lg object-contain" />
          ) : (
            <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-gradient-to-br from-teal-600 to-emerald-500 text-lg font-extrabold text-white">র</span>
          )}
          <span className="hidden flex-col leading-tight sm:flex">
            <b className="text-lg text-teal-700">{shopName}</b>
            <span className="text-[10px] text-neutral-400">{tagline}</span>
          </span>
        </Link>

        {/* সার্চ — min-w-0 অবশ্যই: না দিলে flex মিনিমাম-কনটেন্ট (২৪৭px) ধরে রাখে আর
            মোবাইলে পেজ ৫৩৮px চওড়া হয়ে যায় → ব্রাউজার জুম-আউট-টু-ফিট করে (মোবাইল-বাগ রুট-কজ) */}
        <div ref={boxRef} className="relative min-w-0 flex-1">
          <form onSubmit={submitSearch} className="flex overflow-hidden rounded-lg border-2 border-teal-600 bg-white">
            <input
              value={q}
              onChange={(e) => { setQ(e.target.value); void fetchSuggest(e.target.value) }}
              onFocus={() => { if (suggest) setSuggestOpen(true) }}
              placeholder="পণ্য খুঁজুন… (যেমন: বাল্ব, তার, হাতুড়ি)"
              className="min-w-0 flex-1 px-2.5 py-2 text-base outline-none sm:px-3 sm:text-sm"
              aria-label="পণ্য খুঁজুন"
            />
            <button type="submit" className="flex items-center gap-1 bg-teal-600 px-4 text-sm font-semibold text-white hover:bg-teal-700" aria-label="খুঁজুন">
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round"><circle cx="11" cy="11" r="7" /><path d="m21 21-4.3-4.3" /></svg>
              <span className="hidden sm:inline">খুঁজুন</span>
            </button>
          </form>

          {/* অটোকমপ্লিট ড্রপডাউন */}
          {suggestOpen && suggest && (suggest.products.length > 0 || suggest.categories.length > 0) && (
            <div className="absolute left-0 right-0 top-full z-50 mt-1 overflow-hidden rounded-xl border border-neutral-200 bg-white shadow-xl">
              {suggest.categories.length > 0 && (
                <div className="flex flex-wrap gap-1.5 border-b border-neutral-100 p-2.5">
                  {suggest.categories.map((c) => (
                    <Link key={c.slug} href={`/category/${c.slug}`} onClick={() => setSuggestOpen(false)}
                      className="rounded-full bg-teal-50 px-3 py-1 text-xs font-semibold text-teal-700 hover:bg-teal-100">
                      {c.name}
                    </Link>
                  ))}
                </div>
              )}
              <ul>
                {suggest.products.map((p) => (
                  <li key={p.slug}>
                    <Link href={`/product/${p.slug}`} onClick={() => setSuggestOpen(false)} className="flex items-center gap-3 px-3 py-2 hover:bg-neutral-50">
                      {p.image ? (
                        // থাম্ব-অপটিমাইজার — ফুল-রেজোলিউশন ImgBB অরিজিনাল (১-৪MB) নয়, ৪৮px WebP/AVIF
                        <Image src={p.image} alt="" width={40} height={40} sizes="40px" className="h-10 w-10 rounded-md object-cover" />
                      ) : (
                        <span className="flex h-10 w-10 items-center justify-center rounded-md bg-neutral-100 font-bold text-neutral-400">{p.title.charAt(0)}</span>
                      )}
                      <span className="min-w-0 flex-1 truncate text-sm">{p.title}</span>
                      <span className="text-sm font-bold text-teal-700">{taka(p.price)}</span>
                    </Link>
                  </li>
                ))}
              </ul>
              <button onClick={() => goSearch(q)} className="block w-full border-t border-neutral-100 px-3 py-2 text-center text-xs font-semibold text-teal-700 hover:bg-neutral-50">
                &quot;{q}&quot; দিয়ে সব ফলাফল দেখুন →
              </button>
            </div>
          )}
        </div>

      {/* অ্যাকশন — মোবাইলে আইকন-চিপ (লেবেল sm+); min-h/min-w ৪৪px — আঙুলে মিস-ট্যাপ আর নেই */}
        <div className="flex flex-none items-center gap-1 md:gap-3">
          <Link href="/wishlist" className="relative flex min-h-[44px] min-w-[44px] flex-col items-center justify-center rounded-xl bg-neutral-100 px-2 py-2 text-neutral-700 transition hover:bg-teal-50" aria-label="উইশলিস্ট">
            <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z" /></svg>
            <span className="hidden text-[10px] font-medium sm:inline">পছন্দ</span>
            {wish.ids.size > 0 && <span className="absolute -right-0.5 top-0 rounded-full bg-red-500 px-1.5 text-[10px] font-bold text-white">{wish.ids.size}</span>}
          </Link>

          <button onClick={() => { setNotifOpen(true); void markNotifsRead() }} className="relative flex min-h-[44px] min-w-[44px] flex-col items-center justify-center rounded-xl bg-neutral-100 px-2 py-2 text-neutral-700 transition hover:bg-teal-50" aria-label="নোটিফিকেশন">
            <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9" /><path d="M13.73 21a2 2 0 0 1-3.46 0" /></svg>
            <span className="hidden text-[10px] font-medium sm:inline">নোটিফ</span>
            {unreadCount > 0 && <span className="absolute -right-0.5 top-0 rounded-full bg-red-500 px-1.5 text-[10px] font-bold text-white">{unreadCount}</span>}
          </button>

          {/* অ্যাকাউন্ট */}
          <div className="relative">
            {status === 'authenticated' ? (
              <button onClick={() => setAccountOpen((v) => !v)} className="flex min-h-[44px] min-w-[44px] flex-col items-center justify-center rounded-xl bg-neutral-100 px-2 py-2 text-neutral-700 transition hover:bg-teal-50" aria-label="অ্যাকাউন্ট">
                <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="8" r="4" /><path d="M4 21c0-4 3.6-7 8-7s8 3 8 7" /></svg>
                <span className="max-w-12 truncate text-[10px] sm:max-w-14">{user?.name?.split(' ')[0] ?? 'অ্যাকাউন্ট'}</span>
              </button>
            ) : (
              <Link href="/login" className="flex items-center gap-1 rounded-lg border border-teal-600 px-2.5 py-2 text-xs font-bold text-teal-700 hover:bg-teal-50">
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="8" r="4" /><path d="M4 21c0-4 3.6-7 8-7s8 3 8 7" /></svg>
                লগইন
              </Link>
            )}
            {accountOpen && status === 'authenticated' && (
              <>
                <div className="fixed inset-0 z-40" onClick={() => setAccountOpen(false)} />
                <div className="absolute right-0 top-full z-50 mt-2 w-60 overflow-hidden rounded-xl border border-neutral-200 bg-white shadow-xl">
                  <div className="border-b border-neutral-100 bg-teal-50/70 px-4 py-3">
                    <p className="text-sm font-bold">{user?.name}</p>
                    <p className="text-xs text-neutral-500">{user?.phone}</p>
                    <p className="mt-1 text-xs text-teal-700">টোকেন: <b>🎁 {(user?.pointsBalance ?? 0).toLocaleString('bn-BD')}</b> · সাশ্রয়: <b className="text-green-700">{taka(user?.totalSaved)}</b></p>
                  </div>
                  <nav className="flex flex-col py-1 text-sm">
                    <Link href="/account" onClick={() => setAccountOpen(false)} className="px-4 py-2 hover:bg-neutral-50">আমার প্রোফাইল</Link>
                    <Link href="/orders" onClick={() => setAccountOpen(false)} className="px-4 py-2 hover:bg-neutral-50">আমার অর্ডার</Link>
                    <Link href="/wishlist" onClick={() => setAccountOpen(false)} className="px-4 py-2 hover:bg-neutral-50">পছন্দের তালিকা</Link>
                    {['super_admin', 'admin', 'manager', 'staff_sales', 'staff_warehouse'].includes(user?.role ?? '') && (
                      <Link href="/admin" onClick={() => setAccountOpen(false)} className="px-4 py-2 hover:bg-neutral-50">অ্যাডমিন প্যানেল</Link>
                    )}
                    {user?.role === 'rider' && (
                      <Link href="/rider" onClick={() => setAccountOpen(false)} className="px-4 py-2 hover:bg-neutral-50">রাইডার ডিউটি</Link>
                    )}
                    <button onClick={() => { setAccountOpen(false); void logout() }} className="border-t border-neutral-100 px-4 py-2 text-left text-red-600 hover:bg-red-50">
                      লগআউট
                    </button>
                  </nav>
                </div>
              </>
            )}
          </div>

          {/* কার্ট — ব্যাজে rzq-pop: যোগ করলেই চোখে পড়ে; ৪৪px টাচ-টার্গেট */}
          <Link href="/cart" className="rzq-btn-primary relative flex min-h-[44px] items-center gap-1 px-2.5 py-2 text-xs sm:px-3" aria-label="কার্ট">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="9" cy="21" r="1.5" /><circle cx="19" cy="21" r="1.5" /><path d="M2.5 3h2l2.6 12.5a1.5 1.5 0 0 0 1.5 1.2h9.4a1.5 1.5 0 0 0 1.5-1.2L21.5 7H6" /></svg>
            <span className="hidden sm:inline">কার্ট</span>
            {count > 0 && <span key={count} className="rzq-pop absolute -right-1.5 -top-1.5 rounded-full bg-red-500 px-1.5 text-[10px] font-bold text-white">{count.toLocaleString('bn-BD')}</span>}
          </Link>
        </div>
      </div>

      {/* নোটিফিকেশন স্লাইড-ওভার */}
      {notifOpen && (
        <div className="fixed inset-0 z-50 flex justify-end bg-black/40" onClick={() => setNotifOpen(false)}>
          <aside className="flex w-full max-w-sm flex-col bg-white p-4" onClick={(e) => e.stopPropagation()}>
            <div className="mb-3 flex items-center justify-between">
              <h2 className="font-bold">নোটিফিকেশন</h2>
              <button onClick={() => setNotifOpen(false)} className="text-neutral-400">✕</button>
            </div>
            <div className="flex-1 space-y-2 overflow-y-auto">
              {notifs.length === 0 && <p className="py-8 text-center text-sm text-neutral-400">কোনো নোটিফিকেশন নেই</p>}
              {notifs.map((n) => {
                const unread = Date.parse(String(n.updatedAt ?? '')) > lastRead
                return (
                  <div key={String(n.id)} className={`rounded-xl border p-3 ${unread ? 'border-teal-200 bg-teal-50/70' : 'border-neutral-200 bg-white'}`}>
                    <div className="flex items-start justify-between gap-2">
                      <p className="text-sm font-semibold">{String(n.title ?? '')}</p>
                      {String(n.priority) === 'HIGH' && <span className="rounded bg-red-100 px-1.5 py-0.5 text-[10px] font-bold text-red-600">জরুরি</span>}
                    </div>
                    <p className="mt-0.5 text-xs text-neutral-600">{String(n.body ?? '')}</p>
                    <p className="mt-1 text-[11px] text-neutral-400">{bnTime(n.sentAt ?? n.updatedAt)}</p>
                  </div>
                )
              })}
            </div>
          </aside>
        </div>
      )}
    </header>
  )
}
