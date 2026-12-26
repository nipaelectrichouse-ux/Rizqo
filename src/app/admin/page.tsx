'use client'

/**
 * রিজকো — অ্যাডমিন ERP (§৭): অর্ডার ম্যানেজমেন্ট, প্রোডাক্ট/দাম (ইতিহাসসহ), চাহিদা কিউ,
 * পুশ কম্পোজার, বাকি খাতা (DueLedger), অডিট লগ। ফোন মাস্কড (017***678) —
 * রিভিল POST /api/admin/reveal-phone, প্রতিবার AuditLog('PHONE_REVEAL') হয়।
 */
import { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useAuthStore } from '@/stores/auth'
import { apiFetch, ApiError } from '@/lib/api-client'
import { SyncBadge } from '@/components/sync-badge'
import { startSyncLoop } from '@/lib/sync/client'

const STATUS_BN: Record<string, string> = {
  PENDING: 'অপেক্ষমাণ', CONFIRMED: 'নিশ্চিত', PACKING: 'প্যাক হচ্ছে', READY: 'প্রস্তুত',
  ASSIGNED: 'রাইডার নিয়োগ', PICKED_UP: 'নেওয়া হয়েছে', ON_THE_WAY: 'পথে',
  DELIVERED: 'সম্পন্ন', CANCELLED: 'বাতিল', RETURNED: 'রিটার্ন',
}
const NEXT_STEPS: Record<string, { status: string; label: string }[]> = {
  PENDING: [{ status: 'CONFIRMED', label: 'নিশ্চিত করুন' }, { status: 'CANCELLED', label: 'বাতিল' }],
  CONFIRMED: [{ status: 'PACKING', label: 'প্যাকিং শুরু' }, { status: 'CANCELLED', label: 'বাতিল' }],
  PACKING: [{ status: 'READY', label: 'প্রস্তুত' }, { status: 'CANCELLED', label: 'বাতিল' }],
  READY: [{ status: 'ASSIGNED', label: 'রাইডার দিন' }],
  ASSIGNED: [], PICKED_UP: [], ON_THE_WAY: [], DELIVERED: [{ status: 'RETURNED', label: 'রিটার্ন' }],
  CANCELLED: [], RETURNED: [],
}

interface AdminOrder {
  id: string; orderNo: string; status: string; total: string; savingsAmount: string; paymentMethod: string
  customerId: string; riderId: string | null; deliveryOtp?: string | null
  customer?: { name?: string; phone?: string }
  rider?: { name?: string; phone?: string } | null
  location?: { label?: string; address?: string; lat?: number; lng?: number; receiverName?: string; receiverPhone?: string; landmarkNote?: string } | null
  items?: { productNameSnapshot?: string; quantity?: number; unitName?: string; lineTotal?: string }[]
}
interface AdminProduct {
  id: string; title: string; currentPrice: string; retailPrice: string; floorPrice: string | null; ceilingPrice: string | null; isActive: boolean
  category?: { name?: string }
  variants: { id: string; sku: string; unitName: string; price: string; stockQty: number }[]
}
interface DueEntry {
  id: string; amount: string; paidAmount: string; status: string; createdAt: string
  customer?: { name?: string; phone?: string; dueBalance?: string; creditLimit?: string }
  order?: { orderNo?: string; total?: string } | null
}
interface AuditRow {
  id: string; action: string; entityType?: string | null; entityId?: string | null; ip?: string | null; createdAt: string
  metaJson?: Record<string, unknown> | null
  actor?: { name?: string; role?: string } | null
}
interface PriceHistEntry { id: string; previousPrice?: string | null; price: string; reason?: string | null; changedAt: string }

const taka = (n: unknown): string => `৳${Number(n ?? 0).toLocaleString('bn-BD')}`
const bnTime = (iso: unknown): string => {
  const t = Date.parse(String(iso ?? ''))
  return Number.isNaN(t) ? '' : new Date(t).toLocaleString('bn-BD', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })
}

const btn = 'rounded-lg bg-teal-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-teal-700 disabled:opacity-40'
const btn2 = 'rounded-lg border border-neutral-300 px-3 py-1.5 text-xs font-medium hover:bg-neutral-100'
const input = 'rounded-lg border border-neutral-300 px-2.5 py-1.5 text-sm'

export default function AdminPanel() {
  const router = useRouter()
  const { status: authStatus, user, logout, init } = useAuthStore()
  const [tab, setTab] = useState<'orders' | 'products' | 'demand' | 'push' | 'due' | 'audit'>('orders')
  const [orders, setOrders] = useState<AdminOrder[]>([])
  const [riders, setRiders] = useState<{ id: string; name: string; phone: string }[]>([])
  const [products, setProducts] = useState<AdminProduct[]>([])
  const [demands, setDemands] = useState<Record<string, unknown>[]>([])
  const [dueEntries, setDueEntries] = useState<DueEntry[]>([])
  const [auditLogs, setAuditLogs] = useState<AuditRow[]>([])
  const [assigning, setAssigning] = useState<string | null>(null)
  const [riderPick, setRiderPick] = useState('')
  const [msg, setMsg] = useState<string | null>(null)
  const [priceEdit, setPriceEdit] = useState<{ id: string; value: string } | null>(null)
  const [pushForm, setPushForm] = useState({ title: '', body: '', priority: 'NORMAL', userIds: '' })
  const [busy, setBusy] = useState(false)
  const [revealed, setRevealed] = useState<Record<string, { customerPhone: string; receiverPhone: string | null }>>({})
  const [histModal, setHistModal] = useState<{ title: string; entries: PriceHistEntry[] } | null>(null)

  const load = useCallback(async () => {
    try {
      const [o, r, p] = await Promise.all([
        apiFetch<{ orders: AdminOrder[] }>('/api/admin/orders?take=100'),
        apiFetch<{ riders: { id: string; name: string; phone: string }[] }>('/api/admin/riders'),
        apiFetch<{ products: AdminProduct[] }>('/api/admin/products'),
      ])
      setOrders(o.orders)
      setRiders(r.riders)
      setProducts(p.products)
      // চাহিদা কিউ — sync pull (স্টাফ স্কোপ)
      const pull = await apiFetch<{ tables?: Record<string, { rows?: Record<string, unknown>[] }> }>('/api/sync/pull', { method: 'POST', body: { tables: ['demand_signals'], limit: 100 } })
      setDemands(pull.tables?.demand_signals?.rows?.sort((a, b) => Number(b.score) - Number(a.score)).slice(0, 30) ?? [])
    } catch (e) {
      setMsg(e instanceof ApiError ? e.message : 'লোড ব্যর্থ')
    }
  }, [])

  useEffect(() => {
    startSyncLoop()
    void init() // সরাসরি /admin খুললেও সেশন হাইড্রেট হয় (নইলে loading-এ আটকায়)
    const t = setTimeout(() => void load(), 0)
    return () => clearTimeout(t)
  }, [load, init])

  useEffect(() => {
    if (authStatus === 'guest') router.push('/login')
  }, [authStatus])

  const transition = async (orderId: string, nextStatus: string, riderId?: string) => {
    setBusy(true)
    try {
      await apiFetch(`/api/orders/${orderId}/status`, { body: { status: nextStatus, ...(riderId ? { riderId } : {}) } })
      setMsg(`${nextStatus} ✔`)
      await load()
    } catch (e) {
      setMsg(e instanceof ApiError ? e.message : 'ব্যর্থ')
    }
    setBusy(false)
    setAssigning(null)
    setTimeout(() => setMsg(null), 2500)
  }

  const savePrice = async () => {
    if (!priceEdit) return
    setBusy(true)
    try {
      await apiFetch('/api/admin/products/update', { method: 'PATCH', body: { productId: priceEdit.id, currentPrice: Number(priceEdit.value), reason: 'MANUAL' } })
      setMsg('দাম আপডেট হয়েছে — PriceHistory লগ হয়েছে')
      await load()
    } catch (e) {
      setMsg(e instanceof ApiError ? e.message : 'ব্যর্থ')
    }
    setPriceEdit(null)
    setBusy(false)
    setTimeout(() => setMsg(null), 3000)
  }

  const sendPush = async () => {
    setBusy(true)
    try {
      const ids = pushForm.userIds.split(',').map((s) => s.trim()).filter(Boolean)
      const res = await apiFetch<{ sent?: number; scheduled?: boolean }>('/api/admin/notifications', {
        body: {
          title: pushForm.title, body: pushForm.body, priority: pushForm.priority, targetType: ids.length ? 'USER' : 'ALL',
          targetFilterJson: ids.length ? { userIds: ids } : {},
        },
      })
      setMsg(`পুশ পাঠানো হয়েছে (${res.sent ?? 0} ডিভাইস)${res.scheduled ? ' — শিডিউল হয়েছে' : ''}`)
      setPushForm({ title: '', body: '', priority: 'NORMAL', userIds: '' })
    } catch (e) {
      setMsg(e instanceof ApiError ? e.message : 'ব্যর্থ')
    }
    setBusy(false)
    setTimeout(() => setMsg(null), 3000)
  }

  /** মাস্কড ফোন রিভিল — প্রতিবার AuditLog('PHONE_REVEAL') হয় */
  const revealPhone = async (orderId: string) => {
    try {
      const res = await apiFetch<{ customerPhone: string; receiverPhone: string | null }>('/api/admin/reveal-phone', { body: { orderId } })
      setRevealed((r) => ({ ...r, [orderId]: { customerPhone: res.customerPhone, receiverPhone: res.receiverPhone } }))
      setMsg('ফোন রিভিল হয়েছে — অডিট লগ হয়েছে')
      setTimeout(() => setMsg(null), 2500)
    } catch (e) {
      setMsg(e instanceof ApiError ? e.message : 'ব্যর্থ')
      setTimeout(() => setMsg(null), 2500)
    }
  }

  /** বাকি খাতা সেটেল (নগদ গ্রহণ) */
  const settleDue = async (entryId: string) => {
    setBusy(true)
    try {
      const res = await apiFetch<{ settled: string; status: string }>('/api/admin/due-ledger', { body: { entryId } })
      setMsg(`বাকি পরিশোধ রেকর্ড হয়েছে — ${taka(res.settled)} (${res.status})`)
      await loadDue()
    } catch (e) {
      setMsg(e instanceof ApiError ? e.message : 'ব্যর্থ')
    }
    setBusy(false)
    setTimeout(() => setMsg(null), 3000)
  }

  const loadDue = useCallback(async () => {
    try {
      const res = await apiFetch<{ entries: DueEntry[] }>('/api/admin/due-ledger')
      setDueEntries(res.entries ?? [])
    } catch { /* নগণ্য */ }
  }, [])

  const loadAudit = useCallback(async () => {
    try {
      const res = await apiFetch<{ logs: AuditRow[] }>('/api/admin/audit?take=120')
      setAuditLogs(res.logs ?? [])
    } catch { /* নগণ্য */ }
  }, [])

  /** প্রোডাক্টের দামের ইতিহাস মডাল */
  const openHistory = async (p: AdminProduct) => {
    try {
      const res = await apiFetch<{ product: { title: string }; history: PriceHistEntry[] }>(`/api/admin/price-history?productId=${encodeURIComponent(p.id)}`)
      setHistModal({ title: res.product.title, entries: res.history ?? [] })
    } catch (e) {
      setMsg(e instanceof ApiError ? e.message : 'ব্যর্থ')
      setTimeout(() => setMsg(null), 2500)
    }
  }

  if (authStatus === 'loading' || authStatus === 'guest') {
    return <main className="flex flex-1 items-center justify-center p-8"><p className="animate-pulse text-neutral-500">লোড হচ্ছে…</p></main>
  }

  return (
    <main className="mx-auto w-full max-w-5xl flex-1 p-4 pb-16">
      <header className="mb-3 flex items-center justify-between">
        <div>
          <h1 className="text-lg font-bold text-teal-700">রিজকো ERP</h1>
          <p className="text-xs text-neutral-500">{user?.name} · {user?.role}</p>
        </div>
        <div className="flex items-center gap-2">
          <SyncBadge />
          <Link href="/admin/cron" className={btn2}>ক্রন</Link>
          <button className={btn2} onClick={() => void load()}>রিফ্রেশ</button>
          <button className={btn2} onClick={() => void logout()}>লগআউট</button>
        </div>
      </header>

      <nav className="mb-4 flex flex-wrap gap-1 rounded-lg bg-neutral-100 p-1">
        {([['orders', 'অর্ডার'], ['products', 'প্রোডাক্ট ও দাম'], ['demand', 'চাহিদা কিউ'], ['push', 'পুশ'], ['due', 'বাকি খাতা'], ['audit', 'অডিট লগ']] as const).map(([k, l]) => (
          <button key={k} onClick={() => { setTab(k); if (k === 'due') void loadDue(); if (k === 'audit') void loadAudit() }} className={`rounded-md px-3 py-1.5 text-sm font-medium ${tab === k ? 'bg-white text-teal-700 shadow' : 'text-neutral-500'}`}>{l}</button>
        ))}
      </nav>

      {msg && <p className="mb-3 rounded-lg bg-teal-50 px-3 py-2 text-sm text-teal-800">{msg}</p>}

      {tab === 'orders' && (
        <div className="space-y-3">
          {orders.map((o) => (
            <article key={o.id} className="rounded-xl border border-neutral-200 bg-white p-4 shadow-sm">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="text-sm font-semibold">{o.orderNo} <span className={`ml-2 rounded-full bg-neutral-100 px-2 py-0.5 text-xs`}>{STATUS_BN[o.status] ?? o.status}</span></p>
                  <p className="text-xs text-neutral-500">
                    {o.customer?.name} ({o.customer?.phone}) · {taka(o.total)} · {o.paymentMethod} · রাইডার: {o.rider?.name ?? '—'}
                    <button className="ml-2 text-teal-700 underline" onClick={() => void revealPhone(o.id)}>ফোন রিভিল</button>
                    {revealed[o.id] && (
                      <span className="ml-1 font-medium text-neutral-800">→ {revealed[o.id].customerPhone}{revealed[o.id].receiverPhone ? ` / ${revealed[o.id].receiverPhone}` : ''}</span>
                    )}
                  </p>
                  <p className="mt-1 text-xs text-neutral-600">
                    {o.items?.map((i) => `${i.productNameSnapshot} ×${i.quantity}`).join(' · ')}
                  </p>
                  {o.location && <p className="text-xs text-neutral-500">📍 {o.location.address} {o.location.landmarkNote ? `(${o.location.landmarkNote})` : ''} — {o.location.receiverName} {o.location.receiverPhone}</p>}
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {(NEXT_STEPS[o.status] ?? []).map((s) =>
                    s.status === 'ASSIGNED' ? (
                      <button key={s.status} className={btn} onClick={() => setAssigning(assigning === o.id ? null : o.id)} disabled={busy}>{s.label}</button>
                    ) : (
                      <button key={s.status} className={s.status === 'CANCELLED' ? `${btn2} text-red-600` : btn} onClick={() => void transition(o.id, s.status)} disabled={busy}>{s.label}</button>
                    ),
                  )}
                  {['PICKED_UP', 'ON_THE_WAY', 'DELIVERED'].includes(o.status) && o.riderId && (
                    <span className="rounded bg-neutral-100 px-2 py-1 text-xs text-neutral-500">রাইডার অ্যাপ থেকে চলবে</span>
                  )}
                </div>
              </div>
              {assigning === o.id && (
                <div className="mt-3 flex items-center gap-2 rounded-lg bg-neutral-50 p-2.5">
                  <select className={input} value={riderPick} onChange={(e) => setRiderPick(e.target.value)}>
                    <option value="">রাইডার নির্বাচন…</option>
                    {riders.map((r) => <option key={r.id} value={r.id}>{r.name} ({r.phone})</option>)}
                  </select>
                  <button className={btn} disabled={!riderPick || busy} onClick={() => void transition(o.id, 'ASSIGNED', riderPick)}>অ্যাসাইন</button>
                </div>
              )}
            </article>
          ))}
          {orders.length === 0 && <p className="rounded-xl border border-dashed border-neutral-300 p-8 text-center text-sm text-neutral-500">কোনো অর্ডার নেই</p>}
        </div>
      )}

      {tab === 'products' && (
        <div className="overflow-hidden rounded-xl border border-neutral-200 bg-white shadow-sm">
          <table className="w-full text-sm">
            <thead className="bg-neutral-50 text-left text-xs text-neutral-500">
              <tr><th className="p-3">প্রোডাক্ট</th><th className="p-3">বাজার</th><th className="p-3">আজকের দাম</th><th className="p-3">সীমা</th><th className="p-3">স্টক</th><th className="p-3"></th></tr>
            </thead>
            <tbody>
              {products.map((p) => (
                <tr key={p.id} className="border-t border-neutral-100">
                  <td className="p-3 font-medium">{p.title}<br /><span className="text-xs text-neutral-400">{p.category?.name}</span></td>
                  <td className="p-3 text-neutral-500 line-through">৳{Number(p.retailPrice).toLocaleString('bn-BD')}</td>
                  <td className="p-3 font-bold text-teal-700">
                    {priceEdit?.id === p.id ? (
                      <div className="flex gap-1"><input className={`${input} w-24`} value={priceEdit.value} onChange={(e) => setPriceEdit({ id: p.id, value: e.target.value })} /><button className={btn} onClick={() => void savePrice()} disabled={busy}>সেভ</button></div>
                    ) : (
                      <>৳{Number(p.currentPrice).toLocaleString('bn-BD')}</>
                    )}
                  </td>
                  <td className="p-3 text-xs text-neutral-500">{p.floorPrice ? `৳${p.floorPrice}` : '—'} – {p.ceilingPrice ? `৳${p.ceilingPrice}` : '—'}</td>
                  <td className="p-3 text-xs">{p.variants.map((v) => `${v.unitName}: ${v.stockQty}`).join(', ')}</td>
                  <td className="p-3">
                    <div className="flex gap-1.5">
                      <button className={btn2} onClick={() => setPriceEdit({ id: p.id, value: String(p.currentPrice) })}>দাম বদল</button>
                      <button className={btn2} onClick={() => void openHistory(p)}>ইতিহাস</button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="border-t border-neutral-100 p-3 text-xs text-neutral-400">দাম কমালে &quot;দাম কমলে জানান&quot; ওয়াচকারীরা স্বয়ংক্রিয় পুশ পাবেন। floor/ceiling সীমা সম্মানিত হয়।</p>
        </div>
      )}

      {tab === 'demand' && (
        <div className="rounded-xl border border-neutral-200 bg-white p-4 shadow-sm">
          <p className="mb-2 text-sm font-semibold">কাস্টমাররা যা চেয়েছে — সোর্সিং প্রায়োরিটি (§৫.৭)</p>
          <ul className="divide-y divide-neutral-100">
            {demands.map((d, i) => (
              <li key={String(d.id ?? i)} className="flex items-center justify-between py-2 text-sm">
                <span>{String(d.keyword)} <span className="text-xs text-neutral-400">· {String(d.status)}</span></span>
                <span className="text-xs font-medium text-teal-700">{String(d.requestCount)} চাহিদা · স্কোর {Number(d.score).toFixed(0)}</span>
              </li>
            ))}
            {demands.length === 0 && <li className="py-6 text-center text-sm text-neutral-400">এখনো কোনো চাহিদা নেই</li>}
          </ul>
        </div>
      )}

      {tab === 'push' && (
        <div className="rounded-xl border border-neutral-200 bg-white p-4 shadow-sm">
          <p className="mb-2 text-sm font-semibold">পুশ কম্পোজার (§৫.১০)</p>
          <div className="space-y-2">
            <input className={`${input} w-full`} placeholder="শিরোনাম (যেমন: আজকের পাইকারি দাম)" value={pushForm.title} onChange={(e) => setPushForm({ ...pushForm, title: e.target.value })} />
            <textarea className={`${input} w-full`} rows={2} placeholder="বার্তা" value={pushForm.body} onChange={(e) => setPushForm({ ...pushForm, body: e.target.value })} />
            <div className="flex gap-2">
              <select className={input} value={pushForm.priority} onChange={(e) => setPushForm({ ...pushForm, priority: e.target.value })}>
                <option value="NORMAL">NORMAL</option><option value="HIGH">HIGH (নীরব-সময় ভাঙে)</option><option value="LOW">LOW</option>
              </select>
              <input className={`${input} flex-1`} placeholder="নির্দিষ্ট userId (কমা-আলাদা; খালি = সবাই)" value={pushForm.userIds} onChange={(e) => setPushForm({ ...pushForm, userIds: e.target.value })} />
            </div>
            <button className={btn} onClick={() => void sendPush()} disabled={busy || !pushForm.title || !pushForm.body}>পাঠান</button>
            <p className="text-xs text-neutral-400">দিনে ইউজারপ্রতি সর্বোচ্চ ২-৩টি মার্কেটিং পুশ; ২২:০০–৮:০০ (ঢাকা) এ HIGH ছাড়া পাঠানো হয় না — সকাল ৮টায় শিডিউল হবে।</p>
          </div>
        </div>
      )}

      {tab === 'due' && (
        <div className="space-y-3">
          <div className="rounded-xl border border-amber-200 bg-amber-50 p-4">
            <p className="text-sm font-semibold text-amber-800">বাকি খাতা — মোট বাকি: {taka(dueEntries.reduce((s, e) => s + Number(e.amount) - Number(e.paidAmount), 0))}</p>
            <p className="mt-0.5 text-xs text-amber-700">নগদ/বিকাশে টাকা পেয়ে &quot;পরিশোধ&quot; চাপলে DueLedger + ইউজারের dueBalance একসাথে আপডেট হবে (অডিট লগসহ)।</p>
          </div>
          {dueEntries.map((e) => (
            <article key={e.id} className="rounded-xl border border-neutral-200 bg-white p-4 shadow-sm">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="text-sm font-semibold">{e.customer?.name} ({e.customer?.phone})</p>
                  <p className="text-xs text-neutral-500">
                    {e.order?.orderNo ? `অর্ডার ${e.order.orderNo} · ` : ''}মোট {taka(e.amount)} · পরিশোধিত {taka(e.paidAmount)} · বাকি <b className="text-amber-700">{taka(Number(e.amount) - Number(e.paidAmount))}</b> · মোট বাকি লিমিট {taka(e.customer?.creditLimit)}
                  </p>
                  <p className="text-xs text-neutral-400">{bnTime(e.createdAt)} · {String(e.status)}</p>
                </div>
                <button className={btn} onClick={() => void settleDue(e.id)} disabled={busy}>পরিশোধ (পুরোটা)</button>
              </div>
            </article>
          ))}
          {dueEntries.length === 0 && <p className="rounded-xl border border-dashed border-neutral-300 p-8 text-center text-sm text-neutral-500">কোনো বাকি খাতা নেই</p>}
        </div>
      )}

      {tab === 'audit' && (
        <div className="overflow-hidden rounded-xl border border-neutral-200 bg-white shadow-sm">
          <p className="border-b border-neutral-100 p-3 text-sm font-semibold">অডিট লগ (append-only — কে কী করেছে, কবে)</p>
          <div className="max-h-[65vh] overflow-y-auto">
            <table className="w-full text-sm">
              <thead className="bg-neutral-50 text-left text-xs text-neutral-500">
                <tr><th className="p-3">সময়</th><th className="p-3">কে</th><th className="p-3">কাজ</th><th className="p-3">টার্গেট</th></tr>
              </thead>
              <tbody>
                {auditLogs.map((l) => (
                  <tr key={l.id} className="border-t border-neutral-100">
                    <td className="p-3 text-xs text-neutral-500">{bnTime(l.createdAt)}</td>
                    <td className="p-3 text-xs">{l.actor?.name ?? '—'} <span className="text-neutral-400">({l.actor?.role ?? ''})</span></td>
                    <td className="p-3"><span className="rounded bg-neutral-100 px-1.5 py-0.5 font-mono text-xs">{l.action}</span></td>
                    <td className="p-3 text-xs text-neutral-500">{l.entityType ? `${l.entityType} ${(l.entityId ?? '').slice(0, 10)}` : '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {auditLogs.length === 0 && <p className="p-8 text-center text-sm text-neutral-400">কোনো অডিট লগ নেই</p>}
          </div>
        </div>
      )}

      {histModal && (
        <div className="fixed inset-0 z-40 flex items-center justify-center bg-black/40 p-4" onClick={() => setHistModal(null)}>
          <div className="max-h-[80vh] w-full max-w-md overflow-y-auto rounded-xl bg-white p-5" onClick={(e) => e.stopPropagation()}>
            <div className="mb-3 flex items-center justify-between">
              <h2 className="font-bold">দামের ইতিহাস — {histModal.title}</h2>
              <button onClick={() => setHistModal(null)} className="text-neutral-400">✕</button>
            </div>
            {histModal.entries.length === 0 && <p className="py-6 text-center text-sm text-neutral-400">এখনো দাম বদল হয়নি</p>}
            <ul className="divide-y divide-neutral-100">
              {histModal.entries.map((h) => {
                const prev = Number(h.previousPrice ?? 0)
                const now = Number(h.price)
                const drop = prev > 0 && now < prev
                return (
                  <li key={h.id} className="flex items-center justify-between py-2 text-sm">
                    <div>
                      <b className={drop ? 'text-green-700' : prev > 0 && now > prev ? 'text-red-600' : 'text-neutral-800'}>
                        {prev > 0 ? `${taka(prev)} → ${taka(now)}` : taka(now)}
                      </b>
                      <span className="ml-2 text-xs text-neutral-400">{h.reason ?? ''}</span>
                    </div>
                    <span className="text-xs text-neutral-500">{bnTime(h.changedAt)}</span>
                  </li>
                )
              })}
            </ul>
            <p className="mt-3 text-[11px] text-neutral-400">AUTO = সকাল ৪টার রুল-ভিত্তিক অটো দাম (floor/ceiling clamp সহ), MANUAL = অ্যাডমিনের হাতে বদল। প্রতিটি বদল PriceHistory-তে স্থায়ী।</p>
          </div>
        </div>
      )}

      <p className="mt-6 text-center text-xs text-neutral-400">
        <Link href="/admin/cron" className="underline">ক্রন প্যানেল</Link> · <Link href="/" className="underline">কাস্টমার অ্যাপ</Link> · <Link href="/rider" className="underline">রাইডার</Link> · <Link href="/warehouse" className="underline">ওয়্যারহাউজ</Link>
      </p>
    </main>
  )
}
