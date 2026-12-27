'use client'

/**
 * রিজকো — ম্যাপ-পিকার (Leaflet + OpenStreetMap টাইল, API key ছাড়া)
 *
 * USER-FRIENDLY UX:
 * - লোড হওয়া পর্যন্ত স্পিনার (খালি/ভাঙা ম্যাপ আর দেখা যাবে না)
 * - লোড ব্যর্থ হলে ব্যাখ্যা + আবার-চেষ্টা বোতাম
 * - বড়, স্পষ্ট পিন (পালস-অ্যানিমেশনসহ) — কোথায় পিন বসেছে এক নজরে
 * - ম্যাপে ট্যাপ/ক্লিক → পিন বসে + রিভার্স-জিওকোডে ঠিকানা অটো-পূরণ
 * - পিন ড্র্যাগ করে সরানো যায়
 * - "GPS" বোতাম → ফোনের সঠিক লোকেশন (accuracy সহ, বড় বোতাম)
 * - সার্চ বক্স → OpenStreetMap Nominatim জিওকোডিং (বাংলাদেশ লকড)
 * - টাইল লোড ফেল করলেও পিন/সার্চ চলতে থাকে — ব্লক হয় না
 * - সেভ করা লোকেশনে অটো-সেন্টার + জুম (কলকাতা/ভারতের দৃশ্য আর নয়)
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
  getZoom: () => number
  invalidateSize: () => unknown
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
  divIcon: (opts: Record<string, unknown>) => unknown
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
        sc.onerror = () => { w2.__leafletLoading = undefined; rej(new Error('Leaflet লোড ব্যর্থ')) }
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

/** কাস্টম পিন — বড়, স্পষ্ট, পালস-অ্যানিমেশনসহ (ডিফল্ট ছোট পিন মোবাইলে হারায়) */
const PIN_HTML = `
<div class="rzq-pin-wrap">
  <span class="rzq-pin-pulse"></span>
  <svg width="34" height="46" viewBox="0 0 24 32" fill="none" style="filter: drop-shadow(0 2px 3px rgba(0,0,0,.35))">
    <path d="M12 0C5.4 0 0 5.4 0 12c0 8.4 12 20 12 20s12-11.6 12-20c0-6.6-5.4-12-12-12z" fill="#0d9488"/>
    <circle cx="12" cy="12" r="5" fill="#ffffff"/>
  </svg>
</div>`

export function MapPicker({ lat, lng, onChange, height = 260 }: MapPickerProps) {
  const divRef = useRef<HTMLDivElement>(null)
  const mapRef = useRef<LMap | null>(null)
  const markerRef = useRef<LMarker | null>(null)
  const LRef = useRef<LGlobal | null>(null)
  const onChangeRef = useRef(onChange)
  // প্রতি রেন্ডারে সর্বশেষ onChange রেফে সিঙ্ক (রেন্ডারে রেফ না ছুঁয়ে — effect-এ)
  useEffect(() => { onChangeRef.current = onChange })

  const [ready, setReady] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const [geoHint, setGeoHint] = useState<string | null>(null)
  const [gpsBusy, setGpsBusy] = useState(false)
  const [q, setQ] = useState('')
  const [rows, setRows] = useState<SuggestRow[]>([])
  const [searching, setSearching] = useState(false)
  const [accuracy, setAccuracy] = useState<number | null>(null)
  const debounce = useRef<ReturnType<typeof setTimeout> | null>(null)
  const [loadTick, setLoadTick] = useState(0) // আবার-চেষ্টা

  // ম্যাপ ইনিশিয়ালাইজ (একবার; ব্যর্থ হলে retry-তে আবার)
  useEffect(() => {
    let dead = false
    loadLeaflet().then((L) => {
      if (dead || !divRef.current || mapRef.current) return
      LRef.current = L
      const map = L.map(divRef.current, { zoomControl: true })
      L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
        maxZoom: 19,
        // OSM ব্যবহার-নীতি অনুযায়ী অ্যাট্রিবিউশন ম্যাপের ভেতরেই ছোট করে
        attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OSM</a>',
      }).addTo(map)
      const pin = L.marker([lat, lng], { draggable: true, icon: L.divIcon({ html: PIN_HTML, className: 'rzq-pin-icon', iconSize: [34, 46], iconAnchor: [17, 44] }) }).addTo(map)
      map.setView([lat, lng], 16)
      map.on('click', (e) => {
        const { lat: la, lng: ln } = e.latlng
        pin.setLatLng([la, ln])
        onChangeRef.current(la, ln)
        setGeoHint('ঠিকানা আনা হচ্ছে…')
        void reverseGeocode(la, ln).then((a) => {
          setGeoHint(a ? 'ঠিকানা নিচের ঘরে এসেছে ✔ (প্রয়োজনে বাসা/ফ্ল্যাট নম্বর যোগ করুন)' : 'ঠিকানা অটো আসেনি — নিচের ঘরে নিজে লিখুন')
          if (a) onChangeRef.current(la, ln, { autoAddress: a })
        })
      })
      pin.on('dragend' as never, () => {
        const c = pin.getLatLng()
        onChangeRef.current(c.lat, c.lng)
        setGeoHint('ঠিকানা আনা হচ্ছে…')
        void reverseGeocode(c.lat, c.lng).then((a) => {
          setGeoHint(a ? 'ঠিকানা নিচের ঘরে এসেছে ✔' : 'ঠিকানা অটো আসেনি — নিচের ঘরে নিজে লিখুন')
          if (a) onChangeRef.current(c.lat, c.lng, { autoAddress: a })
        })
      })
      mapRef.current = map
      markerRef.current = pin
      // কন্টেইনার পরে দৃশ্যমান হলে (ট্যাব/ফর্ম টগল) সাইজ ঠিক করা
      setTimeout(() => { map.invalidateSize() }, 60)
      setReady(true)
    }).catch((e: Error) => setErr(e.message))
    return () => {
      dead = true
      mapRef.current?.remove()
      mapRef.current = null
      markerRef.current = null
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loadTick])

  // রিসাইজে টাইল ঠিক রাখা
  useEffect(() => {
    const onResize = (): void => { mapRef.current?.invalidateSize() }
    window.addEventListener('resize', onResize)
    return () => window.removeEventListener('resize', onResize)
  }, [])

  // প্রপ বদললে (GPS/সার্চ/সেভড লোকেশন) পিন সরাও — জুম ঠিক রেখে সেন্টার
  useEffect(() => {
    const pin = markerRef.current
    const map = mapRef.current
    if (!pin || !map || !LRef.current) return
    const cur = pin.getLatLng()
    if (Math.abs(cur.lat - lat) > 0.00001 || Math.abs(cur.lng - lng) > 0.00001) {
      pin.setLatLng([lat, lng])
      const z = map.getZoom()
      map.setView([lat, lng], z && z > 14 ? z : 16)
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
        mapRef.current?.setView([la, ln], 17)
        onChangeRef.current(la, ln, { accuracy: pos.coords.accuracy })
        setGeoHint('GPS পাওয়া গেছে ✔ — পিন সামান্য টেনে ঘরের একদম সঠিক জায়গায় আনুন')
        void reverseGeocode(la, ln).then((a) => {
          if (a) {
            setGeoHint('ঠিকানা নিচের ঘরে এসেছে ✔ — প্রয়োজনে বাসা/ফ্ল্যাট নম্বর যোগ করুন')
            onChangeRef.current(la, ln, { accuracy: pos.coords.accuracy, autoAddress: a })
          }
        })
        setGpsBusy(false)
      },
      () => { setErr('GPS অনুমতি দিন অথবা ম্যাপে ট্যাপ করে পিন বসান'); setGpsBusy(false) },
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
        if (!Array.isArray(j) || j.length === 0) setGeoHint('কিছু পাওয়া যায়নি — এলাকার নাম বদলে আবার লিখুন')
      } catch { setGeoHint('সার্চ এখন কাজ করছে না — ম্যাপে ট্যাপ করে পিন বসান') }
      setSearching(false)
    }, 450)
  }, [])

  const pickSuggest = (r: SuggestRow): void => {
    const la = Number(r.lat), ln = Number(r.lon)
    markerRef.current?.setLatLng([la, ln])
    mapRef.current?.setView([la, ln], 17)
    onChangeRef.current(la, ln, { autoAddress: r.display_name })
    setGeoHint('ঠিকানা নিচের ঘরে এসেছে ✔ — পিন টেনে ঘরের একদম সঠিক জায়গায় আনুন')
    setRows([]); setQ('')
  }

  return (
    <div className="overflow-hidden rounded-xl border border-neutral-200 bg-white">
      {/* সার্চ + GPS */}
      <div className="relative bg-teal-50/60 p-2">
        <div className="flex gap-1.5">
          <input
            value={q}
            onChange={(e) => { setQ(e.target.value); doSearch(e.target.value) }}
            placeholder="এলাকা লিখে খুঁজুন (যেমন: মিরপুর ১০, ঢাকা)"
            className="min-w-0 flex-1 rounded-lg border border-neutral-300 bg-white px-3 py-2 text-sm outline-none focus:border-teal-500"
          />
          <button
            type="button"
            onClick={() => void gpsLocate()}
            disabled={gpsBusy}
            className="flex-none rounded-lg bg-teal-600 px-3 py-2 text-xs font-bold text-white transition hover:bg-teal-700 disabled:opacity-60"
          >
            {gpsBusy ? 'খোঁজা হচ্ছে…' : '📍 আমার GPS'}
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
        {searching && <p className="mt-1 text-[10px] text-neutral-400">খোঁজা হচ্ছে…</p>}
      </div>

      {/* ম্যাপ — লোড/এরর স্টেটসহ (খালি গ্রে বক্স আর নয়) */}
      <div className="relative" style={{ height }}>
        <div ref={divRef} className="h-full w-full bg-neutral-100" />
        {!ready && !err && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-neutral-50">
            <span className="h-8 w-8 animate-spin rounded-full border-4 border-teal-500 border-t-transparent" />
            <p className="text-xs font-semibold text-neutral-500">ম্যাপ লোড হচ্ছে…</p>
          </div>
        )}
        {err && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-neutral-50 px-6 text-center">
            <p className="text-2xl">🗺️</p>
            <p className="text-xs font-semibold text-neutral-600">ম্যাপ লোড করা যায়নি — ইন্টারনেট চেক করুন</p>
            <p className="text-[11px] text-neutral-400">নেট ছাড়াও নিচে ঠিকানা লিখে সেভ করা যাবে — নেট এলে ম্যাপ চলবে</p>
            <button type="button" className="rounded-lg bg-teal-600 px-4 py-1.5 text-xs font-bold text-white hover:bg-teal-700" onClick={() => setLoadTick((t) => t + 1)}>
              আবার চেষ্টা করুন
            </button>
          </div>
        )}
      </div>

      {/* স্ট্যাটাস লাইন */}
      <div className="flex flex-wrap items-center justify-between gap-1 px-2.5 py-1.5">
        <p className="font-mono text-[11px] text-neutral-500">
          📌 {lat.toFixed(5)}, {lng.toFixed(5)}
          {accuracy != null && <span className="ml-1 rounded bg-green-50 px-1.5 py-0.5 text-[10px] font-semibold text-green-700">±{Math.round(accuracy)} মি</span>}
          {!inBangladesh(lat, lng) && <span className="ml-1 rounded bg-red-50 px-1.5 py-0.5 text-[10px] font-semibold text-red-600">বাংলাদেশের বাইরে — পিন ঢাকার ভেতরে আনুন</span>}
        </p>
        <p className="text-[10px] text-neutral-400">ম্যাপে ট্যাপ করুন বা পিন টানুন</p>
      </div>
      {geoHint && <p className="px-2.5 pb-1.5 text-[11px] font-medium text-teal-700">{geoHint}</p>}
      {err && <p className="px-2.5 pb-2 text-xs text-red-500">{err}</p>}
    </div>
  )
}
