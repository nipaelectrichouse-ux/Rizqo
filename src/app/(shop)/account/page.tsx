'use client'

/**
 * রিজকো — /account — আমার প্রোফাইল
 * ওয়ালেট/সাশ্রয় কার্ড, সিকিউরিটি প্রশ্ন, সাশ্রয়ের ইতিহাস, ঠিকানা (ম্যাপ-পিকার),
 * ওয়ালেট লেনদেন, প্রাইস-ওয়াচ, রেফারেল, স্টাফ প্যানেল লিংক, লগআউট।
 * (বাকি খাতা সিস্টেম বাদ — পেমেন্ট শুধু COD/ওয়ালেট।)
 */
import { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useAuthStore } from '@/stores/auth'
import { getDb, type SyncRow } from '@/lib/db'
import { apiFetch } from '@/lib/api-client'
import { startSyncLoop } from '@/lib/sync/client'
import { useLiveSync } from '@/lib/realtime'
import { taka, bnTime, TXN_BN, roleBn } from '@/lib/format'
import { toast } from '@/components/shop/Toast'
import { MapPicker } from '@/components/shop/MapPicker'

const SEC_QUESTIONS = [
  'আপনার প্রথম স্কুলের নাম?',
  'শৈশবের প্রিয় খেলা কী ছিল?',
  'মায়ের জন্ম এলাকার নাম?',
  'প্রথম মোবাইলের মডেল?',
  'প্রিয় শিক্ষকের নাম?',
]

const inputCls = 'w-full rounded-lg border border-neutral-300 bg-white px-3 py-2 text-sm outline-none focus:border-teal-500'
const btnCls = 'rounded-lg bg-teal-600 px-4 py-2 text-sm font-semibold text-white hover:bg-teal-700'

interface SavingsRow extends SyncRow { amount?: string; createdAt?: string }
interface PointTxnRow extends SyncRow { type?: string; points?: number; note?: string; createdAt?: string }
interface WalletTxnRow extends SyncRow { type?: string; amount?: string; createdAt?: string }
interface WatchRow extends SyncRow { productId?: string; isActive?: boolean }
interface ProductRow extends SyncRow { title?: string; slug?: string; imagesJson?: string[] | string }
interface LocRow extends SyncRow { label?: string; address?: string; lat?: number; lng?: number; landmarkNote?: string; isDefault?: boolean; receiverName?: string; receiverPhone?: string }

export default function AccountPage() {
  const router = useRouter()
  const { status, user, wallet, logout, refresh } = useAuthStore()

  const [savingsLogs, setSavingsLogs] = useState<SavingsRow[]>([])
  const [pointTxns, setPointTxns] = useState<PointTxnRow[]>([])
  const [locations, setLocations] = useState<LocRow[]>([])
  const [walletTxns, setWalletTxns] = useState<WalletTxnRow[]>([])
  // রেফারেল বোনাস — ERP-র গ্রোথ-কনফিগ থেকে (আগে ৳৫০ হার্ডকোড ছিল, কনফিগ বদলালে ভুল দেখাত)
  const [refBonusTk, setRefBonusTk] = useState(50)
  const [watches, setWatches] = useState<WatchRow[]>([])
  const [products, setProducts] = useState<ProductRow[]>([])
  const [sqForm, setSqForm] = useState({ question: SEC_QUESTIONS[0], answer: '' })
  const [sqSaved, setSqSaved] = useState(false)
  // ঠিকানা (ম্যাপ-পিকার) — যোগ/এডিট/ডিফল্ট/মুছা, চেকআউটে এই লোকেশনগুলোই দেখা যাবে
  const [locFormOpen, setLocFormOpen] = useState(false)
  const [editLocId, setEditLocId] = useState<string | null>(null) // null = নতুন ঠিকানা
  const [locBusy, setLocBusy] = useState(false)
  const [newLoc, setNewLoc] = useState({ label: '', address: '', landmarkNote: '', lat: 23.7808, lng: 90.2794, receiverName: '', receiverPhone: '', accuracy: null as number | null })

  const reload = useCallback(async () => {
    try {
      const db = getDb()
      const [sl, lc, wt, pw, p, pt] = await Promise.all([
        db.savings_logs.toArray(), db.customer_locations.toArray(), db.wallet_txns.toArray(),
        db.price_watches.toArray(), db.products.toArray(), db.point_txns.toArray(),
      ])
      setSavingsLogs([...(sl as SavingsRow[])].sort((a, b) => String(b.createdAt ?? '').localeCompare(String(a.createdAt ?? ''))))
      setPointTxns([...(pt as PointTxnRow[])].sort((a, b) => String(b.createdAt ?? '').localeCompare(String(a.createdAt ?? ''))))
      setLocations(lc as LocRow[])
      setWalletTxns([...(wt as WalletTxnRow[])].sort((a, b) => String(b.createdAt ?? '').localeCompare(String(a.createdAt ?? ''))))
      setWatches((pw as WatchRow[]).filter((x) => x.isActive !== false))
      setProducts(p as ProductRow[])
    } catch { /* ignore */ }
  }, [])

  useEffect(() => {
    startSyncLoop() // পুল-লুপ চালু — ডেল্টা ৮সে অন্তর আসে, নিচের লাইভ সাবস্ক্রিপশনে UI রিফ্রেশ
    if (status === 'guest') { router.replace('/login?next=/account'); return }
    if (status === 'authenticated') {
      const t = setTimeout(() => { void refresh(); void reload() }, 0)
      return () => clearTimeout(t)
    }
  }, [status, router, refresh, reload])

  // রেফারেল বোনাসের সর্বশেষ কনফিগ — ERP হরমোজি-ট্যাব থেকে বদলালেই এখানে দেখাবে
  useEffect(() => {
    void fetch('/api/growth').then((r) => r.json()).then((j: { ok?: boolean; growth?: { referral?: { referrerBonusTk?: number } } }) => {
      if (j.ok && typeof j.growth?.referral?.referrerBonusTk === 'number') setRefBonusTk(Math.max(0, j.growth.referral.referrerBonusTk))
    }).catch(() => undefined)
  }, [])

  // লাইভ — পুলে রো এলেই পেজ অটো-রিফ্রেশ; ওয়ালেট/পয়েন্ট /me থেকে আসে, তাই refresh()
  useLiveSync((tables) => {
    void reload()
    if (tables.includes('wallet_txns') || tables.includes('orders')) void refresh()
  }, 4000, [reload, refresh])

  if (status !== 'authenticated' || !user) {
    return <p className="animate-pulse py-16 text-center text-sm text-neutral-500">লোড হচ্ছে…</p>
  }

  const saveSecurityQuestions = async (): Promise<void> => {
    if (!sqForm.answer.trim()) { toast('উত্তর লিখুন', 'err'); return }
    try {
      await apiFetch('/api/auth/security-questions', { body: { questions: [{ question: sqForm.question, answer: sqForm.answer.trim() }] } })
      setSqSaved(true)
      toast('সিকিউরিটি প্রশ্ন সেট হয়েছে — প্রথম অর্ডারে এই উত্তরই লাগবে')
    } catch {
      toast('সেভ ব্যর্থ — নেট চেক করুন', 'err')
    }
  }

  const copyReferral = async (): Promise<void> => {
    await navigator.clipboard.writeText(`${window.location.origin}/login?ref=${user.referralCode}`)
    toast('রেফারেল লিংক কপি হয়েছে!')
  }

  const removeWatch = async (w: WatchRow): Promise<void> => {
    try {
      const { updateRemote } = await import('@/lib/sync/outbox')
      await updateRemote('price_watches', String(w.id), { ...w, isActive: false })
      toast('দাম-জানানো বন্ধ করা হয়েছে')
      void reload()
    } catch {
      toast('ব্যর্থ — আবার চেষ্টা করুন', 'err')
    }
  }

  /** নতুন/এডিট করা ঠিকানা সেভ — বাংলাদেশ-সীমা যাচাইসহ (ভুল পিন সেভ আটকায়) */
  const saveLocation = async (): Promise<void> => {
    if (!newLoc.label.trim()) { toast('ঠিকানার নাম লিখুন (যেমন: বাড়ি/দোকান)', 'err'); return }
    if (newLoc.label.trim().length > 40) { toast('ঠিকানার নাম ৪০ অক্ষরের মধ্যে রাখুন', 'err'); return }
    if (newLoc.address.trim().length < 5) { toast('ঠিকানা লিখুন — ম্যাপে পিন বসালে অটো-আসে', 'err'); return }
    if (!(newLoc.lat >= 20.5 && newLoc.lat <= 26.7 && newLoc.lng >= 88.0 && newLoc.lng <= 92.7)) {
      toast('পিন বাংলাদেশের বাইরে — ম্যাপে সঠিক জায়গায় পিন বসান', 'err'); return
    }
    if (newLoc.receiverPhone && !/^[0-9+\-\s]{5,20}$/.test(newLoc.receiverPhone.trim())) {
      toast('প্রাপকের ফোন নম্বর সঠিক নয়', 'err'); return
    }
    setLocBusy(true)
    try {
      const { insertRemote, updateRemote } = await import('@/lib/sync/outbox')
      const payload: Record<string, unknown> = {
        label: newLoc.label.trim(),
        address: newLoc.address.trim(),
        lat: newLoc.lat,
        lng: newLoc.lng,
        ...(newLoc.landmarkNote.trim() ? { landmarkNote: newLoc.landmarkNote.trim().slice(0, 500) } : { landmarkNote: '' }),
        ...(newLoc.receiverName.trim() ? { receiverName: newLoc.receiverName.trim() } : { receiverName: '' }),
        ...(newLoc.receiverPhone.trim() ? { receiverPhone: newLoc.receiverPhone.trim() } : { receiverPhone: '' }),
        ...(typeof newLoc.accuracy === 'number' && Number.isFinite(newLoc.accuracy) ? { accuracy: newLoc.accuracy } : {}),
      }
      if (editLocId) {
        await updateRemote('customer_locations', editLocId, payload)
        toast('ঠিকানা আপডেট হয়েছে ✔')
      } else {
        await insertRemote('customer_locations', {
          customerId: user.id,
          ...payload,
          isDefault: locations.length === 0,
          isVerified: false,
        })
        toast('ঠিকানা সেভ হয়েছে — ম্যাপ-পিনসহ ✔')
      }
      setNewLoc({ label: '', address: '', landmarkNote: '', lat: 23.7808, lng: 90.2794, receiverName: '', receiverPhone: '', accuracy: null })
      setEditLocId(null)
      setLocFormOpen(false)
      void reload()
    } catch {
      toast('সেভ ব্যর্থ — আবার চেষ্টা করুন', 'err')
    }
    setLocBusy(false)
  }

  /** সেভ-করা ঠিকানা এডিট — পুরো রো ফর্মে লোড (নতুন ডুপ্লিকেট তৈরি হয় না) */
  const startEditLoc = (l: LocRow): void => {
    setEditLocId(String(l.id))
    setNewLoc({
      label: String(l.label ?? ''),
      address: String(l.address ?? ''),
      landmarkNote: String(l.landmarkNote ?? ''),
      lat: Number(l.lat),
      lng: Number(l.lng),
      receiverName: String(l.receiverName ?? ''),
      receiverPhone: String(l.receiverPhone ?? ''),
      accuracy: null,
    })
    setLocFormOpen(true)
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  /** ডিফল্ট ঠিকানা বদল — চেকআউটে এটাই আগে দেখা যাবে */
  const setDefaultLoc = async (l: LocRow): Promise<void> => {
    if (l.isDefault === true) return
    try {
      const { updateRemote } = await import('@/lib/sync/outbox')
      await updateRemote('customer_locations', String(l.id), { isDefault: true })
      for (const other of locations.filter((x) => String(x.id) !== String(l.id) && x.isDefault === true)) {
        await updateRemote('customer_locations', String(other.id), { isDefault: false })
      }
      toast('ডিফল্ট ঠিকানা সেট হয়েছে ✔')
      void reload()
    } catch {
      toast('ব্যর্থ — আবার চেষ্টা করুন', 'err')
    }
  }

  const removeLoc = async (l: LocRow): Promise<void> => {
    try {
      const { deleteRemote } = await import('@/lib/sync/outbox')
      await deleteRemote('customer_locations', String(l.id))
      toast('ঠিকানা মুছে ফেলা হয়েছে')
      if (editLocId === String(l.id)) { setEditLocId(null); setLocFormOpen(false) }
      void reload()
    } catch {
      toast('মুছতে ব্যর্থ', 'err')
    }
  }

  const staffPanels: { href: string; label: string; roles: string[] }[] = [
    { href: '/admin', label: 'অ্যাডমিন প্যানেল খুলুন', roles: ['super_admin', 'admin', 'manager', 'staff_sales', 'staff_warehouse'] },
    { href: '/warehouse', label: 'ওয়্যারহাউস প্যানেল খুলুন', roles: ['staff_warehouse'] },
    { href: '/rider', label: 'রাইডার ডিউটি প্যানেল খুলুন', roles: ['rider'] },
  ]
  const myPanel = staffPanels.find((p) => p.roles.includes(user.role))

  return (
    <div className="mx-auto max-w-4xl space-y-4">
      {/* হেডার কার্ড */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-neutral-200 bg-white p-5 shadow-sm">
        <div className="flex items-center gap-3">
          <span className="flex h-14 w-14 items-center justify-center rounded-full bg-gradient-to-br from-teal-500 to-emerald-400 text-xl font-extrabold text-white">
            {(user.name ?? user.phone).charAt(0)}
          </span>
          <div>
            <p className="text-base font-bold">{user.name} <span className="ml-1 rounded bg-teal-100 px-1.5 py-0.5 text-[10px] font-semibold text-teal-700">{roleBn(user.role)}</span>{user.isVerified && <span className="ml-1 rounded bg-green-100 px-1.5 py-0.5 text-[10px] font-semibold text-green-700">ভেরিফায়েড ✔</span>}</p>
            <p className="text-sm text-neutral-500">{user.phone}</p>
          </div>
        </div>
        <div className="grid grid-cols-3 gap-2 text-center">
          <div className="rounded-lg bg-teal-50 px-4 py-2"><p className="text-[10px] text-neutral-500">ওয়ালেট</p><p className="font-bold text-teal-700">{taka(wallet?.balance)}</p></div>
          <div className="rounded-lg bg-green-50 px-4 py-2"><p className="text-[10px] text-neutral-500">মোট সাশ্রয়</p><p className="font-bold text-green-700">{taka(user.totalSaved)}</p></div>
          <div className="rounded-lg bg-amber-50 px-4 py-2"><p className="text-[10px] text-neutral-500">পয়েন্ট</p><p className="font-bold text-amber-700">{(user.pointsBalance ?? 0).toLocaleString('bn-BD')}</p></div>
        </div>
      </div>

      {/* কুইক লিংক */}
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {[
          { href: '/orders', label: 'আমার অর্ডার', icon: '📦' },
          { href: '/wishlist', label: 'পছন্দের তালিকা', icon: '❤️' },
          { href: '/products', label: 'কেনাকাটা', icon: '🛍️' },
          { href: '/checkout', label: 'চেকআউট', icon: '💳' },
        ].map((l) => (
          <Link key={l.href} href={l.href} className="flex items-center gap-2 rounded-xl border border-neutral-200 bg-white p-3 text-sm font-semibold text-neutral-700 shadow-sm transition hover:border-teal-400">
            <span className="text-lg">{l.icon}</span> {l.label}
          </Link>
        ))}
      </div>

      {/* সিকিউরিটি প্রশ্ন */}
      {!sqSaved && (
        <div className="rounded-xl border border-teal-200 bg-teal-50/60 p-4">
          <p className="text-sm font-bold text-teal-800">সিকিউরিটি প্রশ্ন সেট করুন</p>
          <p className="mt-0.5 text-xs text-teal-700">
            {user.isVerified
              ? 'পাসওয়ার্ড ভুলে গেলে এই প্রশ্ন দিয়েই রিসেট করবেন (OTP নেই)।'
              : 'প্রথম অর্ডারের সময় এই উত্তর দিয়েই অ্যাকাউন্ট ভেরিফাই হবে — কোনো OTP লাগবে না।'}
          </p>
          <select className={`${inputCls} mt-2`} value={sqForm.question} onChange={(e) => setSqForm({ ...sqForm, question: e.target.value })}>
            {SEC_QUESTIONS.map((qn) => <option key={qn} value={qn}>{qn}</option>)}
          </select>
          <div className="mt-2 flex gap-2">
            <input className={inputCls} placeholder="আপনার উত্তর" value={sqForm.answer} onChange={(e) => setSqForm({ ...sqForm, answer: e.target.value })} />
            <button className={btnCls} onClick={() => void saveSecurityQuestions()}>সেভ</button>
          </div>
        </div>
      )}

      {/* সাশ্রয়ের ইতিহাস */}
      <section className="rounded-xl border border-neutral-200 bg-white p-4 shadow-sm">
        <p className="text-sm font-bold">সাশ্রয়ের ইতিহাস <span className="text-xs font-normal text-neutral-400">({savingsLogs.length.toLocaleString('bn-BD')} অর্ডারে {taka(savingsLogs.reduce((s, x) => s + Number(x.amount ?? 0), 0))})</span></p>
        {savingsLogs.length === 0 ? (
          <p className="mt-2 text-xs text-neutral-400">অর্ডার করলেই প্রতিটিতে কত সাশ্রয় হলো এখানে জমা হবে</p>
        ) : (
          <ul className="mt-2 divide-y divide-neutral-100">
            {savingsLogs.slice(0, 8).map((s) => (
              <li key={String(s.id)} className="flex items-center justify-between py-1.5 text-sm">
                <span className="text-neutral-600">{bnTime(s.createdAt)}</span>
                <b className="text-green-700">+{taka(s.amount)}</b>
              </li>
            ))}
          </ul>
        )}
      </section>

      {/* রিজকো পয়েন্ট — Hormozi loyalty: অর্ডারে জমে, চেকআউটে টাকায় বদলায় */}
      <section className="rounded-xl border border-amber-200 bg-gradient-to-br from-amber-50 to-orange-50/60 p-4 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-sm font-bold">🎁 রিজকো পয়েন্ট <span className="ml-1 text-xs font-normal text-neutral-500">{user.pointsBalance.toLocaleString('bn-BD')} পয়েন্ট</span></p>
          <Link href="/products" className="rounded-lg bg-amber-500 px-3 py-1.5 text-xs font-bold text-white hover:bg-amber-600">পয়েন্ট বদলাতে কিনুন →</Link>
        </div>
        <p className="mt-1 text-xs text-neutral-500">প্রতিটি অর্ডারে পয়েন্ট জমে — চেকআউটে পয়েন্ট বদলে টাকায় ছাড় নিন। কত পয়েন্টে ১ টাকা — হরমোজি গ্রোথ সেটিংসে সেট হয়।</p>
        {pointTxns.length === 0 ? (
          <p className="mt-2 text-xs text-neutral-400">অর্ডার করলেই পয়েন্ট জমা হবে — ইতিহাস এখানে দেখা যাবে</p>
        ) : (
          <ul className="mt-2 divide-y divide-amber-100">
            {pointTxns.slice(0, 8).map((t) => (
              <li key={String(t.id)} className="flex items-center justify-between py-1.5 text-sm">
                <div>
                  <span className="text-neutral-700">{TXN_BN[String(t.type)] ?? String(t.type)}</span>
                  {t.note && <span className="ml-2 text-xs text-neutral-400">{String(t.note)}</span>}
                  <span className="ml-2 text-xs text-neutral-400">{bnTime(t.createdAt)}</span>
                </div>
                <b className={Number(t.points ?? 0) >= 0 ? 'text-green-700' : 'text-red-600'}>
                  {Number(t.points ?? 0) >= 0 ? '+' : ''}{Number(t.points ?? 0).toLocaleString('bn-BD')} পয়েন্ট
                </b>
              </li>
            ))}
          </ul>
        )}
      </section>

      {/* ঠিকানা — ম্যাপ-পিকার (GPS/সার্চ/ট্যাপ) + এডিট/ডিফল্ট/মুছা */}
      <section className="rounded-xl border border-neutral-200 bg-white p-4 shadow-sm">
        <div className="flex items-center justify-between">
          <p className="text-sm font-bold">আমার ঠিকানা <span className="text-xs font-normal text-neutral-400">({locations.length.toLocaleString('bn-BD')})</span></p>
          {!locFormOpen && (
            <button className="rounded-lg border border-teal-600 px-3 py-1.5 text-xs font-bold text-teal-700 transition hover:bg-teal-600 hover:text-white" onClick={() => { setEditLocId(null); setNewLoc({ label: '', address: '', landmarkNote: '', lat: 23.7808, lng: 90.2794, receiverName: '', receiverPhone: '', accuracy: null }); setLocFormOpen(true) }}>
              + নতুন ঠিকানা
            </button>
          )}
        </div>
        {locations.length === 0 && !locFormOpen && (
          <p className="mt-2 text-xs text-neutral-400">এখনো ঠিকানা নেই — ম্যাপে পিন বসিয়ে সেভ করুন, রাইডার সহজে খুঁজে পাবে।</p>
        )}
        {locations.length > 0 && (
          <ul className="mt-2 space-y-2">
            {locations.map((l) => (
              <li key={String(l.id)} className={`rounded-lg border p-3 text-sm ${l.isDefault === true ? 'border-teal-300 bg-teal-50/50' : 'border-neutral-200 bg-white'}`}>
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="font-semibold">
                      {l.isDefault === true ? '🏠 ' : '📍 '}{String(l.label ?? 'লোকেশন')}
                      {l.isDefault === true && <span className="ml-1.5 rounded bg-teal-600 px-1.5 py-0.5 text-[10px] font-bold text-white">ডিফল্ট</span>}
                    </p>
                    <p className="mt-0.5 text-xs leading-relaxed text-neutral-600">{String(l.address ?? '')}</p>
                    {l.landmarkNote && <p className="mt-0.5 text-xs text-neutral-400">🗺️ ল্যান্ডমার্ক: {String(l.landmarkNote)}</p>}
                    {l.receiverName && <p className="mt-0.5 text-xs text-neutral-500">👤 {String(l.receiverName)}{l.receiverPhone ? ` · ${String(l.receiverPhone)}` : ''}</p>}
                    <p className="font-mono text-[10px] text-neutral-400">📌 {Number(l.lat).toFixed(5)}, {Number(l.lng).toFixed(5)}</p>
                  </div>
                </div>
                <div className="mt-2 flex flex-wrap gap-1.5">
                  <button className="rounded border border-teal-600 px-2.5 py-1 text-[11px] font-bold text-teal-700 hover:bg-teal-50" onClick={() => startEditLoc(l)}>✏️ এডিট</button>
                  {l.isDefault !== true && (
                    <button className="rounded border border-neutral-300 px-2.5 py-1 text-[11px] font-semibold text-neutral-600 hover:bg-neutral-50" onClick={() => void setDefaultLoc(l)}>ডিফল্ট বানান</button>
                  )}
                  <button className="rounded border border-red-200 px-2.5 py-1 text-[11px] font-semibold text-red-500 hover:bg-red-50" onClick={() => void removeLoc(l)}>মুছুন</button>
                </div>
              </li>
            ))}
          </ul>
        )}
        {locFormOpen && (
          <div className="mt-3 space-y-2 rounded-xl border-2 border-teal-200 bg-neutral-50 p-3">
            <p className="text-sm font-bold text-teal-800">{editLocId ? '✏️ ঠিকানা এডিট করুন' : '🏠 নতুন ঠিকানা যোগ করুন'}</p>
            <div className="grid grid-cols-2 gap-2">
              <input className={inputCls} placeholder="ঠিকানার নাম (বাড়ি/দোকান)" value={newLoc.label} onChange={(e) => setNewLoc({ ...newLoc, label: e.target.value })} />
              <input className={inputCls} placeholder="ল্যান্ডমার্ক (ঐচ্ছিক — যেমন: মসজিদের পাশে)" value={newLoc.landmarkNote} onChange={(e) => setNewLoc({ ...newLoc, landmarkNote: e.target.value })} />
            </div>
            <MapPicker lat={newLoc.lat} lng={newLoc.lng} onChange={(la, ln, opts) => setNewLoc((prev) => ({ ...prev, lat: la, lng: ln, ...(opts?.forceAddress ? { address: opts.forceAddress } : opts?.autoAddress && !prev.address.trim() ? { address: opts.autoAddress } : {}), ...(opts && 'accuracy' in opts ? { accuracy: typeof opts.accuracy === 'number' ? opts.accuracy : null } : {}) }))} height={220} />
            <textarea className={inputCls} rows={2} placeholder="ঠিকানা (ম্যাপ থেকে অটো-আসে — বাসা/ফ্ল্যাট নম্বর যোগ করুন)" value={newLoc.address} onChange={(e) => setNewLoc({ ...newLoc, address: e.target.value })} />
            <div className="grid grid-cols-2 gap-2">
              <input className={inputCls} placeholder="প্রাপকের নাম (ঐচ্ছিক)" value={newLoc.receiverName} onChange={(e) => setNewLoc({ ...newLoc, receiverName: e.target.value })} />
              <input className={inputCls} placeholder="প্রাপকের ফোন (ঐচ্ছিক)" inputMode="numeric" value={newLoc.receiverPhone} onChange={(e) => setNewLoc({ ...newLoc, receiverPhone: e.target.value })} />
            </div>
            <div className="flex gap-2">
              <button className={`${btnCls} flex-1`} disabled={locBusy} onClick={() => void saveLocation()}>{locBusy ? 'সেভ হচ্ছে…' : editLocId ? 'আপডেট সেভ করুন' : 'ঠিকানা সেভ করুন'}</button>
              <button className="rounded-lg border border-neutral-300 px-4 py-2 text-sm font-semibold text-neutral-600 hover:bg-neutral-100" onClick={() => { setLocFormOpen(false); setEditLocId(null); setNewLoc({ label: '', address: '', landmarkNote: '', lat: 23.7808, lng: 90.2794, receiverName: '', receiverPhone: '', accuracy: null }) }}>
                বাতিল
              </button>
            </div>
          </div>
        )}
      </section>

      {/* ওয়ালেট লেনদেন */}
      <section className="rounded-xl border border-neutral-200 bg-white p-4 shadow-sm">
        <p className="text-sm font-bold">ওয়ালেট লেনদেন</p>
        {walletTxns.length === 0 ? (
          <p className="mt-2 text-xs text-neutral-400">এখনো কোনো লেনদেন নেই</p>
        ) : (
          <ul className="mt-2 divide-y divide-neutral-100">
            {walletTxns.slice(0, 8).map((t) => (
              <li key={String(t.id)} className="flex items-center justify-between py-1.5 text-sm">
                <div>
                  <span className="text-neutral-700">{TXN_BN[String(t.type)] ?? String(t.type)}</span>
                  <span className="ml-2 text-xs text-neutral-400">{bnTime(t.createdAt)}</span>
                </div>
                <b className={String(t.type) === 'ORDER_PAYMENT' ? 'text-red-600' : 'text-green-700'}>
                  {String(t.type) === 'ORDER_PAYMENT' ? '−' : '+'}{taka(t.amount)}
                </b>
              </li>
            ))}
          </ul>
        )}
      </section>

      {/* প্রাইস-ওয়াচ */}
      {watches.length > 0 && (
        <section className="rounded-xl border border-neutral-200 bg-white p-4 shadow-sm">
          <p className="text-sm font-bold">দাম কমলে জানান — আপনার তালিকা</p>
          <ul className="mt-2 divide-y divide-neutral-100">
            {watches.map((w) => {
              const p = products.find((x) => String(x.id) === String(w.productId))
              return (
                <li key={String(w.id)} className="flex items-center justify-between py-1.5 text-sm">
                  <Link href={p?.slug ? `/product/${p.slug}` : '#'} className="text-neutral-700 hover:text-teal-700">{p?.title ?? 'প্রোডাক্ট'}</Link>
                  <button className="text-xs font-semibold text-red-500 hover:underline" onClick={() => void removeWatch(w)}>বন্ধ করুন</button>
                </li>
              )
            })}
          </ul>
        </section>
      )}

      {/* রেফারেল */}
      <section className="rounded-xl border border-neutral-200 bg-white p-4 shadow-sm">
        <p className="text-sm font-bold">রেফার করুন — দুজনেই {taka(refBonusTk)} পান</p>
        <p className="mt-1 text-xs text-neutral-500">আপনার কোড:</p>
        <div className="mt-1 flex flex-wrap items-center gap-2">
          <code className="rounded bg-neutral-100 px-3 py-1.5 font-mono text-sm font-bold text-teal-700">{user.referralCode}</code>
          <button className="rounded-lg border border-neutral-300 px-3 py-1.5 text-xs font-semibold text-neutral-600 hover:bg-neutral-50" onClick={() => void copyReferral()}>
            লিংক কপি
          </button>
        </div>
      </section>

      {/* স্টাফ প্যানেল + লগআউট */}
      {myPanel && (
        <Link href={myPanel.href} className="block w-full rounded-lg bg-teal-600 py-2.5 text-center text-sm font-bold text-white hover:bg-teal-700">
          {myPanel.label}
        </Link>
      )}
      <button onClick={() => void logout()} className="w-full rounded-lg border border-red-200 bg-white py-2.5 text-sm font-bold text-red-600 hover:bg-red-50">
        লগআউট
      </button>
    </div>
  )
}
