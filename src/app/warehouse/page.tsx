'use client'

/**
 * রিজকো — ওয়্যারহাউজ প্যানেল (§৭): স্টক ইন + লেজার দেখা (append-only LedgerMovement)
 */
import { useCallback, useEffect, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { useAuthStore } from '@/stores/auth'
import { apiFetch, ApiError } from '@/lib/api-client'
import { SyncBadge } from '@/components/sync-badge'
import { startSyncLoop } from '@/lib/sync/client'
import { useLiveSync } from '@/lib/realtime'
import type { SyncPullResponse } from '@/lib/sync/types'

interface WProduct {
  id: string; title: string; stockMode: string
  variants: { id: string; sku: string; unitName: string; stockQty: number; lowStockThreshold: number }[]
}
interface LedgerRow { id?: string; type: string; quantity: number; unitName?: string; note?: string; productId?: string; createdAt?: string }

const btn = 'rounded-lg bg-teal-600 px-3.5 py-2 text-sm font-semibold text-white hover:bg-teal-700 disabled:opacity-40'
const input = 'rounded-lg border border-neutral-300 px-3 py-2 text-base sm:text-sm'
const LEDGER_BN: Record<string, string> = {
  STOCK_IN: 'স্টক ইন', SALE: 'বিক্রি', RETURN: 'ফেরত', DAMAGE: 'ক্ষতি', TRANSFER_IN: 'ট্রান্সফার ইন', TRANSFER_OUT: 'ট্রান্সফার আউট', STOCK_COUNT: 'গণনা', ADJUSTMENT: 'সমন্বয়', PURCHASE: 'ক্রয়',
}
/** আউটফ্লো টাইপ — লেজারে ঋণাত্মক (-) দেখাতে হয় (স্টক কমলো যেন চোখে পড়ে) */
const OUTFLOW = new Set(['SALE', 'DAMAGE', 'TRANSFER_OUT'])

export default function WarehousePanel() {
  const router = useRouter()
  const { status: authStatus, user, logout, init } = useAuthStore()
  const [products, setProducts] = useState<WProduct[]>([])
  const [ledger, setLedger] = useState<LedgerRow[]>([])
  const [stockIn, setStockIn] = useState<{ variantId: string; quantity: string }>({ variantId: '', quantity: '10' })
  const [msg, setMsg] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const ledgerSince = useRef('') // লেজার কার্সর — প্রথম পুল ছাড়া, পরেরগুলো since=cursor (শুধু নতুন সারি)

  const load = useCallback(async () => {
    try {
      const p = await apiFetch<{ products: WProduct[] }>('/api/admin/products')
      setProducts(p.products)
      // কার্সর-ভিত্তিক পুল — একই পুরনো ৫০ বারবার নয়; প্রথমবার since ছাড়া, পরে since=res.cursor
      const body: Record<string, unknown> = { tables: ['ledger_movements'], limit: 50 }
      if (ledgerSince.current) body.since = ledgerSince.current
      const pull = await apiFetch<SyncPullResponse>('/api/sync/pull', { method: 'POST', body })
      if (pull.cursor) ledgerSince.current = pull.cursor
      const rows = (pull.tables?.ledger_movements?.rows ?? []) as LedgerRow[]
      setLedger((prev) => {
        // id-মার্জ — gte কার্সরে একই সারি দুবার আসতে পারে; তারপর নতুন→পুরনো সাজাই (সার্ভার ASC দেয়)
        const map = new Map(prev.map((r) => [String(r.id ?? ''), r] as const))
        for (const r of rows) map.set(String(r.id ?? ''), r)
        return [...map.values()]
          .sort((a, b) => String(b.createdAt ?? '').localeCompare(String(a.createdAt ?? '')))
          .slice(0, 60) // সাম্প্রতিক ৬০ — তালিকা অসীম না বাড়ে
      })
    } catch (e) {
      setMsg(e instanceof ApiError ? e.message : 'লোড ব্যর্থ')
    }
  }, [])

  useEffect(() => {
    startSyncLoop()
    void init() // সরাসরি /warehouse খুললেও সেশন হাইড্রেট হয় (নইলে loading-এ আটকায়)
    const t = setTimeout(() => void load(), 0)
    return () => clearTimeout(t)
  }, [load, init])

  useEffect(() => {
    if (authStatus === 'guest') router.push('/login')
  }, [authStatus])

  // লাইভ — স্টক/লেজার বদল অটো দেখা যাবে (রিফ্রেশ নয়)
  useLiveSync(() => { void load() }, 8000, [load])

  const submitStock = async () => {
    const pid = stockIn.variantId.split('|')[0]
    const vid = stockIn.variantId.split('|')[1]
    if (!pid || !vid) return
    setBusy(true)
    try {
      await apiFetch('/api/admin/products/update', {
        method: 'PATCH',
        body: { productId: pid, addStock: [{ variantId: vid, quantity: Number(stockIn.quantity) }] },
      })
      setMsg(`স্টক ইন ✔ (${stockIn.quantity}) — লেজার এন্ট্রি হয়েছে`)
      await load()
    } catch (e) {
      setMsg(e instanceof ApiError ? e.message : 'ব্যর্থ')
    }
    setBusy(false)
    setTimeout(() => setMsg(null), 3000)
  }

  if (authStatus === 'loading' || authStatus === 'guest') {
    return <main className="flex flex-1 items-center justify-center p-8"><p className="animate-pulse text-neutral-500">লোড হচ্ছে…</p></main>
  }

  return (
    <main className="mx-auto w-full max-w-3xl flex-1 p-4 pb-16">
      <header className="mb-3 flex items-center justify-between">
        <div>
          <h1 className="text-lg font-bold text-teal-700">ওয়্যারহাউজ</h1>
          <p className="text-xs text-neutral-500">{user?.name} · স্টক লেজার append-only — কেউ মুছতে পারে না</p>
        </div>
        <div className="flex items-center gap-2">
          <SyncBadge />
          <button className={btn} onClick={() => void load()}>রিফ্রেশ</button>
          <button className="rounded-lg border border-neutral-300 px-3 py-1.5 text-xs" onClick={() => void logout()}>লগআউট</button>
        </div>
      </header>

      {msg && <p className="mb-3 rounded-lg bg-teal-50 px-3 py-2 text-sm text-teal-800">{msg}</p>}

      <section className="mb-4 rounded-xl border border-neutral-200 bg-white p-4 shadow-sm">
        <p className="mb-2 text-sm font-semibold">স্টক ইন</p>
        <div className="flex flex-wrap items-center gap-2">
          <select className={`${input} min-w-0 flex-1 md:min-w-64`} value={stockIn.variantId} onChange={(e) => setStockIn({ ...stockIn, variantId: e.target.value })}>
            <option value="">ভ্যারিয়েন্ট নির্বাচন…</option>
            {products.flatMap((p) => p.variants.map((v) => (
              <option key={v.id} value={`${p.id}|${v.id}`}>{p.title} — {v.unitName} ({v.sku}) · বর্তমান {v.stockQty}{p.stockMode === 'UNLIMITED' ? ' · স্টক-ট্র্যাক হয় না' : ''}</option>
            )))}
          </select>
          <input className={`${input} w-24`} inputMode="numeric" value={stockIn.quantity} onChange={(e) => setStockIn({ ...stockIn, quantity: e.target.value })} />
          <button className={btn} disabled={busy || !stockIn.variantId || !(Number(stockIn.quantity) > 0)} onClick={() => void submitStock()}>স্টক ইন</button>
        </div>
      </section>

      <section className="rounded-xl border border-neutral-200 bg-white p-4 shadow-sm">
        <p className="mb-2 text-sm font-semibold">কম স্টক সতর্কতা</p>
        <div className="space-y-1 text-sm">
          {products.flatMap((p) => p.variants.filter((v) => p.stockMode === 'TRACKED' && v.stockQty <= v.lowStockThreshold).map((v) => (
            <p key={v.id} className="rounded bg-amber-50 px-2.5 py-1.5 text-amber-800">⚠ {p.title} — {v.unitName}: মাত্র {v.stockQty} (সীমা {v.lowStockThreshold})</p>
          )))}
          {products.filter((p) => p.stockMode === 'UNLIMITED').map((p) => (
            <p key={p.id} className="rounded bg-neutral-50 px-2.5 py-1.5 text-neutral-500">∞ {p.title} — স্টক-ট্র্যাক মোড বন্ধ (বিক্রিতে কমে না)</p>
          ))}
          {products.every((p) => p.stockMode !== 'TRACKED' || p.variants.every((v) => v.stockQty > v.lowStockThreshold)) && <p className="text-neutral-400">সব ঠিক আছে ✔</p>}
        </div>
      </section>

      <section className="mt-4 rounded-xl border border-neutral-200 bg-white p-4 shadow-sm">
        <p className="mb-2 text-sm font-semibold">সাম্প্রতিক লেজার (সর্বশেষ {ledger.length})</p>
        <ul className="divide-y divide-neutral-100 text-sm">
          {ledger.map((l, i) => (
            <li key={i} className="flex items-center justify-between py-2">
              <span className="font-medium">
                {LEDGER_BN[l.type] ?? l.type}{' '}
                <span className={OUTFLOW.has(l.type) ? 'font-bold text-red-600' : 'font-bold text-green-700'}>
                  {OUTFLOW.has(l.type) ? '-' : '+'}{l.quantity} {l.unitName ?? ''}
                </span>
              </span>
              <span className="text-xs text-neutral-500">{l.note ?? ''} {l.createdAt ? new Date(l.createdAt).toLocaleString('bn-BD') : ''}</span>
            </li>
          ))}
          {ledger.length === 0 && <li className="py-6 text-center text-neutral-400">লেজার খালি</li>}
        </ul>
      </section>
    </main>
  )
}
