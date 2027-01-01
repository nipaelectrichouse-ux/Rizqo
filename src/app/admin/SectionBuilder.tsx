'use client'

/**
 * রিজকো — হোম বিল্ডার (ERP 'হোম বিল্ডার' ট্যাব)
 *
 * হোম পেজের সেকশন-ইঞ্জিনের নিয়ন্ত্রণ-কেন্দ্র:
 *  - ড্র্যাগ-অ্যান্ড-ড্রপ (ডেস্কটপ) + ▲▼ বাটন (মোবাইল) — সেকশনের ক্রম
 *  - প্রতি সেকশনে অন/অফ টগল + এডিট + (কাস্টম) ডিলিট
 *  - আনলিমিটেড কাস্টম সেকশন: পণ্য (৮ সোর্স: ম্যানুয়াল/ডিল/ক্যাটাগরি-মিক্স/র‍্যান্ডম…) +
 *    ব্যানার (১-৩০, ImgBB-আপলোড, অটো-স্লাইড) + ডিল-শোকেস
 *  - ভ্যারিয়েন্ট: গ্রিড/রো/স্পটলাইট/লিস্ট + স্লাইডার/গ্রিড/সিঙ্গেল + featured/stacked/tabs
 *
 * সেভ → PUT /api/admin/home-sections → revalidateTag — সাইটে সাথে সাথে কার্যকর।
 */
import { useRef, useState } from 'react'
import Image from 'next/image'
import { apiFetch, ApiError } from '@/lib/api-client'
import { compressImage } from '@/lib/image-compress'
import {
  SECTION_TYPE_BN,
  SOURCE_MODE_BN,
  HOME_SECTIONS_DEFAULTS,
  type HomeSection,
  type ProductSourceMode,
  type ProductSectionLayout,
  type BannerSectionLayout,
  type DealShowcaseLayout,
  type SectionBanner,
} from '@/lib/home-sections'
import { bnNum } from '@/lib/format'

interface DealLite { id: string; title: string; isActive: boolean }
interface CatLite { id: string; name: string; slug: string }
interface ProdLite { id: string; title: string; imagesJson: unknown; currentPrice: unknown; tokenOnly?: boolean }

function firstImg(v: unknown): string | null {
  try {
    const arr = typeof v === 'string' ? (JSON.parse(v) as unknown) : v
    if (Array.isArray(arr)) {
      const s = arr.map(String).find((x) => x.startsWith('http'))
      return s ?? null
    }
  } catch { /* ignore */ }
  return null
}

export function SectionBuilder({
  sections,
  setSections,
  deals,
  cats,
  products,
  input,
  btn,
  btn2,
}: {
  sections: HomeSection[]
  setSections: (next: HomeSection[]) => void
  deals: DealLite[]
  cats: CatLite[]
  products: ProdLite[]
  input: string
  btn: string
  btn2: string
}) {
  const [openId, setOpenId] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [busyMsg, setBusyMsg] = useState<string | null>(null)
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)
  const [search, setSearch] = useState('')
  const [catFilter, setCatFilter] = useState('')
  const dragIdx = useRef<number | null>(null)

  const flash = (ok: boolean, text: string): void => {
    setMsg({ ok, text })
    setTimeout(() => setMsg(null), 3500)
  }

  const patch = (id: string, fields: Partial<HomeSection>): void => {
    setSections(sections.map((s) => (s.id === id ? ({ ...s, ...fields } as HomeSection) : s)))
  }

  const move = (i: number, dir: -1 | 1): void => {
    const j = i + dir
    if (j < 0 || j >= sections.length) return
    const next = [...sections]
    ;[next[i], next[j]] = [next[j]!, next[i]!]
    setSections(next)
  }

  const onDragOver = (e: React.DragEvent, i: number): void => {
    e.preventDefault()
    if (dragIdx.current === null || dragIdx.current === i) return
    const next = [...sections]
    const from = dragIdx.current
    const [m] = next.splice(from, 1)
    if (m) next.splice(i, 0, m)
    dragIdx.current = i
    setSections(next)
  }

  const addSection = (type: HomeSection['type']): void => {
    const id = `sec-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`
    const label = SECTION_TYPE_BN[type].label
    let ns: HomeSection
    if (type === 'products') {
      ns = { id, type: 'products', enabled: true, title: label, subtitle: '', layout: 'grid', limit: 12, sourceMode: 'bestSellers', productIds: [], dealId: '', categorySlugs: [] }
    } else if (type === 'banners') {
      ns = { id, type: 'banners', enabled: true, title: label, subtitle: '', layout: 'slider', intervalSec: 5, banners: [] }
    } else {
      ns = { id, type: 'deal-showcase', enabled: true, title: '⚡ লাইভ ডিল — এখন চলছে', subtitle: 'সীমিত সময়ের সেরা ছাড় — শেষ হওয়ার আগেই নিন', layout: 'featured', limitPerDeal: 12 }
    }
    setSections([...sections, ns])
    setOpenId(id)
  }

  const removeSection = (id: string): void => {
    setSections(sections.filter((s) => s.id !== id))
  }

  /** ব্যানার-আপলোড — কমপ্রেস → /api/upload (ImgBB) → URL */
  const uploadBanner = async (sectionId: string, bannerIdx: number, file: File): Promise<void> => {
    setBusyMsg('ছবি আপলোড হচ্ছে…')
    try {
      const base64 = await compressImage(file, 1600, 0.82)
      const res = await apiFetch<{ url: string }>('/api/upload', { body: { imageBase64: base64, name: file.name.slice(0, 40) } })
      const sec = sections.find((s) => s.id === sectionId)
      if (sec && sec.type === 'banners') {
        const banners = [...sec.banners]
        const cur = banners[bannerIdx]
        banners[bannerIdx] = { image: res.url, link: cur?.link ?? '', title: cur?.title ?? file.name.slice(0, 60) }
        patch(sectionId, { banners } as Partial<HomeSection>)
      }
      flash(true, 'ব্যানার যোগ হয়েছে ✔')
    } catch (e) {
      flash(false, e instanceof ApiError ? e.message : 'আপলোড ব্যর্থ')
    }
    setBusyMsg(null)
  }

  const save = async (): Promise<void> => {
    setSaving(true)
    try {
      await apiFetch('/api/admin/home-sections', { method: 'PUT', body: { sections } })
      flash(true, 'সেভ হয়েছে ✔ — হোম পেজে সাথে সাথে কার্যকর')
    } catch (e) {
      flash(false, e instanceof ApiError ? e.message : 'সেভ ব্যর্থ')
    }
    setSaving(false)
  }

  // ম্যানুয়াল পিকারের ফিল্টার্ড তালিকা
  const pickerProducts = products.filter((p) => {
    if (catFilter) {
      // ক্যাটাগরি-ফিল্টার অ্যাডমিন-প্রোডাক্টে categoryId নেই তাই নাম-ম্যাচ — cats-এর slug থেকে
      const c = cats.find((x) => x.id === catFilter)
      if (c && !p.title.toLowerCase().includes(c.name.toLowerCase())) return false
    }
    if (!search.trim()) return true
    const q = search.toLowerCase()
    return p.title.toLowerCase().includes(q)
  })

  return (
    <div className="space-y-3">
      <div className="rounded-xl border border-fuchsia-200 bg-gradient-to-br from-fuchsia-50 to-violet-50 p-4 shadow-sm">
        <h2 className="text-sm font-extrabold text-fuchsia-700">🧩 হোম বিল্ডার — হোম পেজ আপনার হাতে</h2>
        <p className="mt-1 text-xs text-neutral-600">
          সেকশন <b>টেনে উপরে/নিচে</b> সাজান (ডেস্কটপে ড্র্যাগ, ফোনে ▲▼), যেকোনো সেকশন <b>অন/অফ</b> করুন,
          আর <b>আনলিমিটেড কাস্টম সেকশন</b> যোগ করুন — আপনার বাছাই-পণ্য, নির্দিষ্ট ডিল, ১-২০ ক্যাটাগরির মিক্স,
          র‍্যান্ডম পণ্য, বা ১-৩০ ব্যানারের অটো-স্লাইড। সেভ করলেই সাইটে সাথে সাথে কার্যকর।
        </p>
      </div>

      {msg && (
        <p className={`rounded-lg px-3 py-2 text-sm font-semibold ${msg.ok ? 'bg-green-100 text-green-800' : 'bg-red-100 text-red-700'}`} role="status">{msg.ok ? '✔ ' : '⚠ '}{msg.text}</p>
      )}
      {busyMsg && <p className="rounded-lg bg-blue-50 px-3 py-2 text-sm font-semibold text-blue-700" role="status">{busyMsg}</p>}

      {/* নতুন সেকশন — টুলবার */}
      <div className="flex flex-wrap items-center gap-2 rounded-xl border border-neutral-200 bg-white p-3 shadow-sm">
        <span className="text-xs font-bold text-neutral-600">+ নতুন সেকশন:</span>
        <button className={btn2} onClick={() => addSection('products')}>🛍️ পণ্য সেকশন</button>
        <button className={btn2} onClick={() => addSection('banners')}>📣 ব্যানার সেকশন</button>
        <button className={btn2} onClick={() => addSection('deal-showcase')}>⚡ ডিল শোকেস</button>
        <button className="ml-auto rounded-lg border border-neutral-300 px-3 py-2 text-xs font-medium text-neutral-600 hover:bg-neutral-100" onClick={() => { setSections([...HOME_SECTIONS_DEFAULTS.map((s) => ({ ...s }))]); flash(true, 'ডিফল্ট লেআউট লোড হয়েছে — সেভ করলে সাইটে যাবে') }}>↺ ডিফল্ট লেআউট</button>
      </div>

      {/* সেকশন-লিস্ট — ড্র্যাগ-অর্ডার */}
      <ol className="space-y-2">
        {sections.map((s, i) => {
          const meta = SECTION_TYPE_BN[s.type]
          const open = openId === s.id
          const isCustom = s.type === 'products' || s.type === 'banners' || s.type === 'deal-showcase'
          return (
            <li
              key={s.id}
              draggable
              onDragStart={() => { dragIdx.current = i }}
              onDragOver={(e) => onDragOver(e, i)}
              onDragEnd={() => { dragIdx.current = null }}
              className={`rounded-xl border bg-white shadow-sm transition ${s.enabled ? 'border-neutral-200' : 'border-neutral-200 opacity-60'}`}
            >
              <div className="flex items-center gap-2 p-2.5">
                {/* ড্র্যাগ-হ্যান্ডেল */}
                <span className="cursor-grab select-none px-1 text-lg text-neutral-300 active:cursor-grabbing" title="টেনে ক্রম বদলান">⠿</span>
                <span className="flex h-7 w-7 flex-none items-center justify-center rounded-lg bg-neutral-100 text-xs font-bold text-neutral-500">{bnNum(i + 1)}</span>
                <span className="text-lg" aria-hidden>{meta.icon}</span>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-bold text-neutral-800">{s.title || meta.label}</p>
                  <p className="truncate text-[11px] text-neutral-400">{meta.label}{isCustom ? ' · কাস্টম' : ''} — {meta.hint}</p>
                </div>
                {/* মোবাইল-ফ্রেন্ডলি রি-অর্ডার */}
                <button onClick={() => move(i, -1)} disabled={i === 0} aria-label="উপরে তুলুন" className="rounded border border-neutral-200 px-2 py-1 text-xs text-neutral-600 hover:bg-neutral-50 disabled:opacity-30">▲</button>
                <button onClick={() => move(i, 1)} disabled={i === sections.length - 1} aria-label="নিচে নামান" className="rounded border border-neutral-200 px-2 py-1 text-xs text-neutral-600 hover:bg-neutral-50 disabled:opacity-30">▼</button>
                {/* অন/অফ */}
                <label className="flex cursor-pointer items-center gap-1" title="সেকশন অন/অফ">
                  <input
                    type="checkbox"
                    checked={s.enabled}
                    onChange={(e) => patch(s.id, { enabled: e.target.checked } as Partial<HomeSection>)}
                    className="h-4 w-4 accent-teal-600"
                  />
                  <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${s.enabled ? 'bg-green-100 text-green-700' : 'bg-neutral-100 text-neutral-500'}`}>{s.enabled ? 'অন' : 'অফ'}</span>
                </label>
                <button onClick={() => setOpenId(open ? null : s.id)} className="rounded border border-teal-200 bg-teal-50 px-2.5 py-1 text-xs font-bold text-teal-700 hover:bg-teal-100">{open ? 'বন্ধ' : '✎'}</button>
                {isCustom && (
                  <button onClick={() => removeSection(s.id)} aria-label="সেকশন মুছুন" className="rounded border border-red-200 px-2 py-1 text-xs font-bold text-red-500 hover:bg-red-50">✕</button>
                )}
              </div>

              {/* এডিটর */}
              {open && (
                <div className="space-y-2.5 border-t border-neutral-100 bg-neutral-50/60 p-3">
                  {/* কমন — টাইটেল/সাব */}
                  <div className="grid gap-2 sm:grid-cols-2">
                    <label className="text-xs font-semibold text-neutral-600">সেকশনের টাইটেল<input className={`${input} mt-0.5 w-full`} value={s.title} onChange={(e) => patch(s.id, { title: e.target.value.slice(0, 80) } as Partial<HomeSection>)} placeholder={meta.label} /></label>
                    <label className="text-xs font-semibold text-neutral-600">সাব-টাইটেল (ঐচ্ছিক)<input className={`${input} mt-0.5 w-full`} value={s.subtitle} onChange={(e) => patch(s.id, { subtitle: e.target.value.slice(0, 160) } as Partial<HomeSection>)} /></label>
                  </div>

                  {/* ── ডিল শোকেস ── */}
                  {s.type === 'deal-showcase' && (
                    <div className="rounded-lg border border-orange-200 bg-orange-50/50 p-2.5">
                      <p className="text-xs font-bold text-orange-800">⚡ ডিল শোকেস — /flash-sale-এর চেয়েও উপরে: চলমান সব ডিল এক জায়গায় লাইভ কাউন্টডাউনসহ</p>
                      <div className="mt-2 grid gap-2 sm:grid-cols-2">
                        <label className="text-xs font-semibold text-neutral-600">লেআউট
                          <select className={`${input} mt-0.5 w-full`} value={s.layout} onChange={(e) => patch(s.id, { layout: e.target.value as DealShowcaseLayout } as Partial<HomeSection>)}>
                            <option value="featured">featured — বিকট হিরো + বাকি স্ট্রিপ (সুপারিশকৃত)</option>
                            <option value="stacked">stacked — /flash-sale স্টাইল সব ডিল স্ট্যাক</option>
                            <option value="tabs">tabs — Daraz ট্যাব-ভিউ</option>
                          </select>
                        </label>
                        <label className="text-xs font-semibold text-neutral-600">প্রতি ডিলে পণ্য (৩-২৪)<input type="number" min={3} max={24} className={`${input} mt-0.5 w-full`} value={s.limitPerDeal} onChange={(e) => patch(s.id, { limitPerDeal: Math.max(3, Math.min(24, Math.trunc(Number(e.target.value) || 12))) } as Partial<HomeSection>)} /></label>
                      </div>
                    </div>
                  )}

                  {/* ── পণ্য সেকশন ── */}
                  {s.type === 'products' && (
                    <div className="rounded-lg border border-teal-200 bg-teal-50/50 p-2.5">
                      <div className="grid gap-2 sm:grid-cols-2">
                        <label className="text-xs font-semibold text-neutral-600">পণ্য কোথা থেকে আসবে
                          <select className={`${input} mt-0.5 w-full`} value={s.sourceMode} onChange={(e) => patch(s.id, { sourceMode: e.target.value as ProductSourceMode } as Partial<HomeSection>)}>
                            {(Object.keys(SOURCE_MODE_BN) as ProductSourceMode[]).map((m) => (
                              <option key={m} value={m}>{SOURCE_MODE_BN[m]}</option>
                            ))}
                          </select>
                        </label>
                        <label className="text-xs font-semibold text-neutral-600">ভ্যারিয়েন্ট (কেমন দেখাবে)
                          <select className={`${input} mt-0.5 w-full`} value={s.layout} onChange={(e) => patch(s.id, { layout: e.target.value as ProductSectionLayout } as Partial<HomeSection>)}>
                            <option value="grid">grid — গ্রিড (২/৩/৪ কলাম)</option>
                            <option value="row">row — পাশে-সরে স্ক্রল</option>
                            <option value="spotlight">spotlight — প্রথম পণ্য বড় + বাকি গ্রিড</option>
                            <option value="list">list — কম্প্যাক্ট তালিকা</option>
                          </select>
                        </label>
                        <label className="text-xs font-semibold text-neutral-600">কতগুলো পণ্য দেখাবে (২-৪৮)<input type="number" min={2} max={48} className={`${input} mt-0.5 w-full`} value={s.limit} onChange={(e) => patch(s.id, { limit: Math.max(2, Math.min(48, Math.trunc(Number(e.target.value) || 12))) } as Partial<HomeSection>)} /></label>
                      </div>

                      {/* ডিল-সোর্স */}
                      {s.sourceMode === 'deal' && (
                        <label className="mt-2 block text-xs font-semibold text-neutral-600">কোন ডিলের পণ্য
                          <select className={`${input} mt-0.5 w-full`} value={s.dealId} onChange={(e) => patch(s.id, { dealId: e.target.value } as Partial<HomeSection>)}>
                            <option value="">— ডিল বাছুন —</option>
                            {deals.map((d) => (
                              <option key={d.id} value={d.id}>{d.title} {d.isActive ? '(চালু)' : '(বন্ধ — বন্ধ ডিল দেখাবে না)'}</option>
                            ))}
                          </select>
                        </label>
                      )}

                      {/* ক্যাটাগরি-সোর্স — মাল্টি-সিলেক্ট চিপ */}
                      {(s.sourceMode === 'categories' || s.sourceMode === 'randomCategories') && (
                        <div className="mt-2 rounded-lg border border-neutral-200 bg-white p-2.5">
                          <p className="mb-1.5 text-xs font-bold text-neutral-700">🗂️ ক্যাটাগরি বাছাই (১-২০ — মিক্স হবে)</p>
                          <div className="flex flex-wrap gap-1.5">
                            {cats.map((c) => {
                              const on = s.categorySlugs.includes(c.slug)
                              return (
                                <button
                                  key={c.id}
                                  onClick={() => patch(s.id, { categorySlugs: on ? s.categorySlugs.filter((x) => x !== c.slug) : [...s.categorySlugs, c.slug].slice(0, 20) } as Partial<HomeSection>)}
                                  className={`rounded-full px-2.5 py-1 text-xs font-semibold transition ${on ? 'bg-teal-600 text-white' : 'bg-neutral-100 text-neutral-600 hover:bg-neutral-200'}`}
                                >{c.name}</button>
                              )
                            })}
                          </div>
                        </div>
                      )}

                      {/* ম্যানুয়াল সোর্স — পণ্য-পিকার */}
                      {s.sourceMode === 'manual' && (
                        <div className="mt-2 rounded-lg border border-neutral-200 bg-white p-2.5">
                          <p className="mb-1.5 text-xs font-bold text-neutral-700">🛒 পণ্য বাছাই (সর্বোচ্চ ১০০ — আপনার ক্রমেই দেখাবে)</p>
                          <div className="flex flex-wrap gap-2">
                            <input className={`${input} min-w-0 flex-1`} placeholder="পণ্যের নাম সার্চ" value={search} onChange={(e) => setSearch(e.target.value)} />
                            <select className={input} value={catFilter} onChange={(e) => setCatFilter(e.target.value)}>
                              <option value="">সব ক্যাটাগরি</option>
                              {cats.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                            </select>
                          </div>
                          <div className="mt-2 max-h-64 divide-y divide-neutral-100 overflow-y-auto rounded-xl border border-neutral-200">
                            {pickerProducts.map((p) => {
                              const img = firstImg(p.imagesJson)
                              const on = s.productIds.includes(p.id)
                              return (
                                <button
                                  key={p.id}
                                  onClick={() => patch(s.id, { productIds: on ? s.productIds.filter((x) => x !== p.id) : [...s.productIds, p.id].slice(0, 100) } as Partial<HomeSection>)}
                                  className={`flex w-full cursor-pointer items-center gap-2 p-2 text-left hover:bg-neutral-50 ${on ? 'bg-teal-50/60' : ''}`}
                                >
                                  <span className={`flex h-4 w-4 flex-none items-center justify-center rounded border text-[10px] font-bold ${on ? 'border-teal-600 bg-teal-600 text-white' : 'border-neutral-300'}`}>{on ? '✔' : ''}</span>
                                  {img ? <Image src={img} alt="" width={40} height={40} sizes="40px" className="h-10 w-10 flex-none rounded object-cover" /> : <span className="flex h-10 w-10 flex-none items-center justify-center rounded bg-neutral-100 text-sm font-bold text-neutral-400">{(p.title || '?').slice(0, 1)}</span>}
                                  <span className="min-w-0 flex-1 truncate text-sm">{p.title}</span>
                                  {p.tokenOnly && <span className="flex-none rounded bg-amber-100 px-1 py-0.5 text-[10px] font-bold text-amber-700">🎟</span>}
                                </button>
                              )
                            })}
                            {pickerProducts.length === 0 && <p className="p-4 text-center text-xs text-neutral-400">কোনো পণ্য পাওয়া যায়নি</p>}
                          </div>
                          {s.productIds.length > 0 && <p className="mt-1.5 text-xs font-bold text-teal-700">নির্বাচিত: {bnNum(s.productIds.length)}</p>}
                        </div>
                      )}

                      {(s.sourceMode === 'bestSellers' || s.sourceMode === 'newArrivals' || s.sourceMode === 'discount' || s.sourceMode === 'randomDeals') && (
                        <p className="mt-2 rounded-lg bg-white px-2.5 py-1.5 text-[11px] text-neutral-500">এই সোর্সে কোনো বাছাই লাগে না — সাইট নিজেই নতুন/জনপ্রিয়/ছাড়-পণ্য টেনে আনবে (অ্যাডমিন পণ্য বদলালে অটো আপডেট)।</p>
                      )}
                    </div>
                  )}

                  {/* ── ব্যানার সেকশন ── */}
                  {s.type === 'banners' && (
                    <div className="rounded-lg border border-pink-200 bg-pink-50/50 p-2.5">
                      <div className="grid gap-2 sm:grid-cols-2">
                        <label className="text-xs font-semibold text-neutral-600">ভ্যারিয়েন্ট
                          <select className={`${input} mt-0.5 w-full`} value={s.layout} onChange={(e) => patch(s.id, { layout: e.target.value as BannerSectionLayout } as Partial<HomeSection>)}>
                            <option value="slider">slider — অটো-স্লাইড (সুপারিশকৃত)</option>
                            <option value="grid">grid — গ্রিড (২/৩ কলাম)</option>
                            <option value="single">single — একটি বড় ব্যানার</option>
                          </select>
                        </label>
                        {s.layout === 'slider' && (
                          <label className="text-xs font-semibold text-neutral-600">স্লাইড-ব্যবধান (৩-১৫ সেকেন্ড)<input type="number" min={3} max={15} className={`${input} mt-0.5 w-full`} value={s.intervalSec} onChange={(e) => patch(s.id, { intervalSec: Math.max(3, Math.min(15, Math.trunc(Number(e.target.value) || 5))) } as Partial<HomeSection>)} /></label>
                        )}
                      </div>
                      <p className="mt-1.5 text-[11px] text-neutral-500">ব্যানার-ছবি (১-৩০): ফাইল-বাছাই করলে অটো-কমপ্রেস হয়ে ImgBB-তে আপলোড হবে; লিংকে পণ্য-পাথ (/product/...) বা যেকোনো URL দিতে পারেন।</p>
                      <div className="mt-2 space-y-2">
                        {s.banners.map((b, bi) => (
                          <div key={bi} className="flex flex-wrap items-center gap-2 rounded-lg border border-neutral-200 bg-white p-2">
                            <span className="relative h-12 w-24 flex-none overflow-hidden rounded bg-neutral-100">
                              {b.image ? <Image src={b.image} alt="" fill sizes="96px" className="object-cover" /> : <span className="flex h-full items-center justify-center text-[10px] text-neutral-400">ছবি নেই</span>}
                            </span>
                            <label className="cursor-pointer rounded-lg border border-teal-300 bg-teal-50 px-2.5 py-1.5 text-xs font-bold text-teal-700 hover:bg-teal-100">
                              আপলোড
                              <input
                                type="file"
                                accept="image/*"
                                className="hidden"
                                onChange={(e) => {
                                  const f = e.target.files?.[0]
                                  if (f) void uploadBanner(s.id, bi, f)
                                  e.target.value = ''
                                }}
                              />
                            </label>
                            <input className={`${input} min-w-0 flex-1`} placeholder="লিংক (যেমন: /product/bulb-12w)" value={b.link} onChange={(e) => {
                              const banners = [...s.banners]
                              const cur = banners[bi]
                              if (cur) banners[bi] = { ...cur, link: e.target.value.slice(0, 300) }
                              patch(s.id, { banners } as Partial<HomeSection>)
                            }} />
                            <input className={`${input} min-w-0 flex-1`} placeholder="টাইটেল/alt" value={b.title} onChange={(e) => {
                              const banners = [...s.banners]
                              const cur = banners[bi]
                              if (cur) banners[bi] = { ...cur, title: e.target.value.slice(0, 80) }
                              patch(s.id, { banners } as Partial<HomeSection>)
                            }} />
                            <button onClick={() => patch(s.id, { banners: s.banners.filter((_, j) => j !== bi) } as Partial<HomeSection>)} aria-label="ব্যানার মুছুন" className="rounded border border-red-200 px-2 py-1.5 text-xs font-bold text-red-500 hover:bg-red-50">✕</button>
                          </div>
                        ))}
                        {s.banners.length < 30 && (
                          <button
                            className="rounded-lg border border-pink-300 px-3 py-1.5 text-xs font-bold text-pink-600 hover:bg-pink-50"
                            onClick={() => {
                              const banners: SectionBanner[] = [...s.banners, { image: '', link: '', title: '' }]
                              patch(s.id, { banners } as Partial<HomeSection>)
                            }}
                          >+ নতুন ব্যানার (মোট {bnNum(s.banners.length)}/৩০)</button>
                        )}
                      </div>
                    </div>
                  )}

                  {/* বিল্ট-ইন হিন্ট */}
                  {!isCustom && (
                    <p className="rounded-lg bg-white px-2.5 py-1.5 text-[11px] text-neutral-500">
                      বিল্ট-ইন সেকশন — টাইটেল খালি রাখলে ERP 'গ্রোথ'-ট্যাবের শিরোনাম ব্যবহৃত হয়। ক্রম/অন-অফ এখান থেকেই।
                    </p>
                  )}
                </div>
              )}
            </li>
          )
        })}
      </ol>

      {sections.length === 0 && (
        <p className="rounded-xl border border-dashed border-neutral-300 p-8 text-center text-sm text-neutral-500">কোনো সেকশন নেই — উপরের বাটন থেকে যোগ করুন (খালি রাখলে সাইট ডিফল্ট লেআউট দেখাবে)</p>
      )}

      {/* স্টিকি সেভ */}
      <div className="sticky bottom-4 z-10">
        <button className={`${btn} w-full py-3 text-sm shadow-lg`} disabled={saving} onClick={() => void save()}>
          {saving ? 'সেভ হচ্ছে…' : '💾 সেভ করুন — হোম পেজে সাথে সাথে কার্যকর'}
        </button>
      </div>
    </div>
  )
}
