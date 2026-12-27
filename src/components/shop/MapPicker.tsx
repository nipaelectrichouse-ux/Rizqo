'use client'

/**
 * রিজকো — ম্যাপ-পিকার (Leaflet + OpenStreetMap টাইল, API key ছাড়া)
 *
 * - ম্যাপে ট্যাপ/ক্লিক করলে পিন বসে (lat/lng আপডেট)
 * - পিন ড্র্যাগ করে সরানো যায়
 * - "GPS" বোতাম → ফোনের সঠিক লোকেশন (accuracy সহ)
 * - সার্চ বক্স → OpenStreetMap Nominatim জিওকোডিং (বাংলাদেশ লকড) —
 *   লোকালিটি লিখে সাজেশন থেকে পিন বসানো যায়
 * - পিন নড়ালে রিভার্স-জিওকোড করে ঠিকানা অটো-পূরণ (এডিটযোগ্য)
 *
 * ইন্টারনেট লাগে শুধু টাইল/জিওকোডের জন্য — পিনের lat/lng ক্লায়েন্টেই থাকে,
 * সেভ অফলাইন-সিঙ্কেও হয় (customer_locations push)।
 */
import { useCallback, useEffect, useRef, useState } from 'react'

interface MapPickerProps {
  lat: number
  lng: number
  onChange: (lat: number, lng: number, opts?: { accuracy?: number; autoAddress?: string }) => void
  height?: number
}

interface LMap {
  remove: () => void
  setView: (c: [number, number], z?: number) => unknown
  on: (ev: string, fn: (e: { latlng: { lat: number; lng: number } }) => void) => unknown
}
interface LMarker {
  setLatLng: (c: [number, number]) => unknown
  getLatLng: () => { lat: number; lng: number }
  on: (ev: string, fn: (e: { target?: unknown }) => void) => unknown
}
interface LGlobal {
  map: (el: HTMLElement, opts?: Record<string, unknown>) => LMap
  tileLayer: (url: string, opts?: Record<string, unknown>) => { addTo: (m: LMap) => unknown }
  marker: (c: [number, number], opts?: Record<string, unknown>) => LMarker & { addTo: (m: LMap) => LMarker }
  icon: (opts: Record<string, unknown>) => unknown
}

let leafletCssInjected = false

/** Leaflet JS/CSS CDN থেকে লোড (একবারই) */
function loadLeaflet(): Promise<LGlobal> {
  return new Promise((resolve, reject) => {
    const w = window as unknown as { L?: LGlobal }
    if (w.L) { resolve(w.L); return }
    if (!leafletCssInjected) {
      leafletCssInjected = true
      const css = document.createElement('link')
      css.rel = 'stylesheet'
      css.href = 'https://cdn.jsdelivr.net/npm/leaflet@1.9.4/dist/leaflet.min.css'
      css.integrity = 'sha256-p4NxAoJBhIIN+hmNHrzRCf9tD/miZyoHS5obTRR9BMY='
      css.crossOrigin = ''
      document.head.appendChild(css)
    }
    const w2 = window as unknown as { L?: LGlobal; __leafletLoading?: Promise<void> }
    if (!w2.__leafletLoading) {
      w2.__leafletLoading = new Promise<void>((res, rej) => {
        const sc = document.createElement('script')
        sc.src = 'https://cdn.jsdelivr.net/npm/leaflet@1.9.4/dist/leaflet.js'
        sc.integrity = 'sha256-20nQCchB9co0qIjJZRGuk2/Z9VM+kNiyxNV1lvTlZBo='
        sc.crossOrigin = ''
        sc.onload = () => res()
        sc.onerror = () => rej(new Error('Leaflet লোড ব্যর্থ'))
        document.head.appendChild(sc)
      })
    }
    w2.__leafletLoading!.then(() => {
      if (w2.L) resolve(w2.L)
      else reject(new Error('Leaflet পাওয়া যায়নি'))
    }).catch(reject)
  })
}

/** বাংলাদেশের ভেতরে আছে কি না (ভুল পিন সেভ রোধ) */
function inBangladesh(lat: number, lng: number): boolean {
  return lat >= 20.5 && lat <= 26.7 && lng >= 88.0 && lng <= 92.7
}

/** Nominatim রিভার্স-জিওকোড — ছোট ঠিকানা স্ট্রিং */
async function reverseGeocode(lat: number, lng: number): Promise<string | null> {
  try {
    const res = await fetch(`https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${lat}&lon=${lng}&zoom=18&addressdetails=1&accept-language=bn,en`, {
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(8000),
    })
    const j = (await res.json()) as { display_name?: string; name?: string }
    return j.display_name ?? j.name ?? null
  } catch { return null }
}

interface SuggestRow { display_name: string; lat: string; lon: string }

export function MapPicker({ lat, lng, onChange, height = 240 }: MapPickerProps) {
  const divRef = useRef<HTMLDivElement>(null)
  const mapRef = useRef<LMap | null>(null)
  const markerRef = useRef<LMarker | null>(null)
  const LRef = useRef<LGlobal | null>(null)
  const onChangeRef = useRef(onChange)
  // প্রতি রেন্ডারে সর্বশেষ onChange রেফে সিঙ্ক (রেন্ডারে রেফ না ছুঁয়ে — effect-এ)
  useEffect(() => { onChangeRef.current = onChange })

  const [err, setErr] = useState<string | null>(null)
  const [gpsBusy, setGpsBusy] = useState(false)
  const [q, setQ] = useState('')
  const [rows, setRows] = useState<SuggestRow[]>([])
  const [searching, setSearching] = useState(false)
  const [accuracy, setAccuracy] = useState<number | null>(null)
  const debounce = useRef<ReturnType<typeof setTimeout> | null>(null)

  // ম্যাপ ইনিশিয়ালাইজ (একবার)
  useEffect(() => {
    let dead = false
    loadLeaflet().then((L) => {
      if (dead || !divRef.current || mapRef.current) return
      LRef.current = L
      const map = L.map(divRef.current, { zoomControl: true, attributionControl: false })
      L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19 }).addTo(map)
      const pin = L.marker([lat, lng], { draggable: true }).addTo(map)
      map.setView([lat, lng], 16)
      map.on('click', (e) => {
        const { lat: la, lng: ln } = e.latlng
        pin.setLatLng([la, ln])
        onChangeRef.current(la, ln)
        void reverseGeocode(la, ln).then((a) => { if (a) onChangeRef.current(la, ln, { autoAddress: a }) })
      })
      pin.on('dragend' as never, () => {
        const c = pin.getLatLng()
        onChangeRef.current(c.lat, c.lng)
        void reverseGeocode(c.lat, c.lng).then((a) => { if (a) onChangeRef.current(c.lat, c.lng, { autoAddress: a }) })
      })
      mapRef.current = map
      markerRef.current = pin
    }).catch((e: Error) => setErr(e.message))
    return () => {
      dead = true
      mapRef.current?.remove()
      mapRef.current = null
      markerRef.current = null
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // প্রপ বদললে পিন সরাও (ম্যাপ প্রস্তুত হলে)
  useEffect(() => {
    const pin = markerRef.current
    const map = mapRef.current
    if (!pin || !map || !LRef.current) return
    const cur = pin.getLatLng()
    if (Math.abs(cur.lat - lat) > 0.00001 || Math.abs(cur.lng - lng) > 0.00001) {
      pin.setLatLng([lat, lng])
      map.setView([lat, lng], map === undefined ? 16 : undefined)
    }
  }, [lat, lng])

  const gpsLocate = useCallback(() => {
    if (!navigator.geolocation) { setErr('এই ডিভাইসে GPS নেই'); return }
    setGpsBusy(true); setErr(null)
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const la = pos.coords.latitude, ln = pos.coords.longitude
        setAccuracy(pos.coords.accuracy ?? null)
        markerRef.current?.setLatLng([la, ln])
        mapRef.current?.setView([la, ln], 18)
        onChangeRef.current(la, ln, { accuracy: pos.coords.accuracy })
        void reverseGeocode(la, ln).then((a) => { if (a) onChangeRef.current(la, ln, { accuracy: pos.coords.accuracy, autoAddress: a }) })
        setGpsBusy(false)
      },
      () => { setErr('GPS অনুমতি দিন বা ম্যাপে পিন বসান'); setGpsBusy(false) },
      { enableHighAccuracy: true, timeout: 12000, maximumAge: 30000 },
    )
  }, [])

  const doSearch = useCallback((term: string) => {
    if (debounce.current) clearTimeout(debounce.current)
    if (!term.trim()) { setRows([]); return }
    debounce.current = setTimeout(async () => {
      setSearching(true)
      try {
        const res = await fetch(`https://nominatim.openstreetmap.org/search?format=jsonv2&q=${encodeURIComponent(term.trim())}&countrycodes=bd&viewbox=88.0,26.7,92.7,20.5&limit=6&accept-language=bn,en`, {
          headers: { Accept: 'application/json' },
          signal: AbortSignal.timeout(8000),
        })
        const j = (await res.json()) as SuggestRow[]
        setRows(j)
      } catch { setRows([]) }
      setSearching(false)
    }, 450)
  }, [])

  const pickSuggest = (r: SuggestRow): void => {
    const la = Number(r.lat), ln = Number(r.lon)
    markerRef.current?.setLatLng([la, ln])
    mapRef.current?.setView([la, ln], 17)
    onChangeRef.current(la, ln, { autoAddress: r.display_name })
    setRows([]); setQ('')
  }

  return (
    <div className="overflow-hidden rounded-xl border border-neutral-200 bg-white">
      {/* সার্চ বার */}
      <div className="relative p-2">
        <div className="flex gap-1.5">
          <input
            value={q}
            onChange={(e) => { setQ(e.target.value); doSearch(e.target.value) }}
            placeholder="লোকালিটি খুঁজুন (যেমন: মিরপুর ১০, ঢাকা)"
            className="min-w-0 flex-1 rounded-lg border border-neutral-300 px-3 py-2 text-sm outline-none focus:border-teal-500"
          />
          <button
            type="button"
            onClick={() => void gpsLocate()}
            disabled={gpsBusy}
            className="flex-none rounded-lg bg-teal-600 px-3 py-2 text-xs font-bold text-white transition hover:bg-teal-700 disabled:opacity-60"
          >
            {gpsBusy ? 'খোঁজা হচ্ছে…' : '📍 GPS'}
          </button>
        </div>
        {rows.length > 0 && (
          <ul className="absolute inset-x-2 top-full z-[1000] mt-1 max-h-44 overflow-y-auto rounded-lg border border-neutral-200 bg-white shadow-lg">
            {rows.map((r, i) => (
              <li key={i}>
                <button type="button" onClick={() => pickSuggest(r)} className="block w-full px-3 py-2 text-left text-xs text-neutral-700 hover:bg-teal-50">
                  {r.display_name}
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>

      {/* ম্যাপ */}
      <div ref={divRef} style={{ height }} className="w-full bg-neutral-100" />

      <div className="flex flex-wrap items-center justify-between gap-1 px-2.5 py-1.5">
        <p className="font-mono text-[11px] text-neutral-500">
          📌 {lat.toFixed(5)}, {lng.toFixed(5)}
          {accuracy != null && <span className="ml-1 rounded bg-green-50 px-1.5 py-0.5 text-[10px] font-semibold text-green-700">±{Math.round(accuracy)} মি</span>}
          {!inBangladesh(lat, lng) && <span className="ml-1 rounded bg-red-50 px-1.5 py-0.5 text-[10px] font-semibold text-red-600">বাংলাদেশের বাইরে</span>}
        </p>
        <p className="text-[10px] text-neutral-400">ম্যাপে ট্যাপ করে বা পিন টেনে ঠিক জায়গা নির্ধারণ করুন</p>
      </div>
      {err && <p className="px-2.5 pb-2 text-xs text-red-500">{err}</p>}
    </div>
  )
}
