'use client'

/**
 * রিজকো — ম্যাপ-পিকার v2 (Leaflet + OpenStreetMap টাইল, API key ছাড়া)
 *
 * USER-FRIENDLY UX (আপগ্রেড):
 * - টাইল প্রোভাইডার অটো-ফলব্যাক: OSM ফেল হলে CARTO Voyager → CARTO Light
 *   (নেটওয়ার্কে এক প্রোভাইডার ব্লক থাকলেও ম্যাপ চলবে)
 * - ফুলস্ক্রিন মোড — মোবাইলে বড় ম্যাপে নিখুঁত পিন; "ঠিক আছে" দিয়ে ফেরত
 * - লোড স্পিনার + ব্যর্থ হলে ব্যাখ্যা + আবার-চেষ্টা
 * - বড় পিন (পালস + ড্রপ-অ্যানিমেশন) — প্রতিবার পিন বসলে অ্যানিমেট হয়
 * - GPS accuracy বৃত্ত — কতটা নিখুঁত লোকেশন পাওয়া গেছে দেখায়
 * - ট্যাপ/ড্র্যাগ → রিভার্স-জিওকোডে ঠিকানা অটো-পূরণ + কপি বোতাম
 * - সার্চ (Nominatim, বাংলাদেশ-লকড) + ক্লিয়ার বোতাম
 * - সেভ করা লোকেশনে অটো-সেন্টার + জুম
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
  setIcon: (icon: unknown) => unknown
  on: (ev: string, fn: (e: { target?: unknown }) => void) => unknown
}
interface LTileLayer {
  addTo: (m: LMap) => unknown
  remove: () => unknown
  on: (ev: string, fn: (e: unknown) => void) => unknown
  off: (ev: string) => unknown
}
interface LCircle {
  setLatLng: (c: [number, number]) => unknown
  setRadius: (r: number) => unknown
  remove: () => unknown
}
interface LGlobal {
  map: (el: HTMLElement, opts?: Record<string, unknown>) => LMap
  tileLayer: (url: string, opts?: Record<string, unknown>) => LTileLayer
  marker: (c: [number, number], opts?: Record<string, unknown>) => LMarker & { addTo: (m: LMap) => LMarker }
  divIcon: (opts: Record<string, unknown>) => unknown
  circle: (c: [number, number], opts?: Record<string, unknown>) => LCircle & { addTo: (m: LMap) => LCircle }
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

/** কাস্টম পিন — বড়, স্পষ্ট, পালস + ড্রপ-অ্যানিমেশনসহ (ডিফল্ট ছোট পিন মোবাইলে হারায়) */
function pinHtml(animate: boolean): string {
  return `
<div class="rzq-pin-wrap${animate ? ' rzq-pin-drop' : ''}">
  <span class="rzq-pin-pulse"></span>
  <svg width="34" height="46" viewBox="0 0 24 32" fill="none" style="filter: drop-shadow(0 2px 3px rgba(0,0,0,.35))">
    <path d="M12 0C5.4 0 0 5.4 0 12c0 8.4 12 20 12 20s12-11.6 12-20c0-6.6-5.4-12-12-12z" fill="#0d9488"/>
    <circle cx="12" cy="12" r="5" fill="#ffffff"/>
  </svg>
</div>`
}

/** টাইল প্রোভাইডার চেইন — একটা ফেল করলে পরেরটা অটো চালু হয় */
const TILE_PROVIDERS: { url: string; label: string }[] = [
  { url: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png', label: 'OSM' },
  { url: 'https://{s}.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}{r}.png', label: 'CARTO' },
  { url: 'https://{s}.basemaps.cartocdn.com/light_all/{z}/{x}/{y}{r}.png', label: 'CARTO-Light' },
]

export function MapPicker({ lat, lng, onChange, height = 260 }: MapPickerProps) {
  const divRef = useRef<HTMLDivElement>(null)
  const mapRef = useRef<LMap | null>(null)
  const markerRef = useRef<LMarker | null>(null)
  const tileRef = useRef<LTileLayer | null>(null)
  const circleRef = useRef<LCircle | null>(null)
  const LRef = useRef<LGlobal | null>(null)
  const providerIdxRef = useRef(0)
  const tileErrRef = useRef(0)
  const onChangeRef = useRef(onChange)
  // প্রতি রেন্ডারে সর্বশেষ onChange রেফে সিঙ্ক (রেন্ডারে রেফ না ছুঁয়ে — effect-এ)
  useEffect(() => { onChangeRef.current = onChange })

  const [ready, setReady] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const [geoHint, setGeoHint] = useState<string | null>(null)
  const [resolvedAddr, setResolvedAddr] = useState<string | null>(null)
  const [gpsBusy, setGpsBusy] = useState(false)
  const [q, setQ] = useState('')
  const [rows, setRows] = useState<SuggestRow[]>([])
  const [searching, setSearching] = useState(false)
  const [accuracy, setAccuracy] = useState<number | null>(null)
  const [full, setFull] = useState(false)
  const debounce = useRef<ReturnType<typeof setTimeout> | null>(null)
  const [loadTick, setLoadTick] = useState(0) // আবার-চেষ্টা

  /** পিন আবার-অ্যানিমেট (ড্রপ) — প্রতিবার জায়গা বদলালে চোখে পড়ে */
  const bouncePin = useCallback((): void => {
    const L = LRef.current
    const pin = markerRef.current
    if (!L || !pin) return
    const c = pin.getLatLng()
    pin.setIcon(L.divIcon({ html: pinHtml(true), className: 'rzq-pin-icon', iconSize: [34, 46], iconAnchor: [17, 44] }))
    pin.setLatLng([c.lat, c.lng])
  }, [])

  /** টাইল লেয়ার তৈরি/বদল — tileerror জমলে পরের প্রোভাইডারে */
  function attachTileLayer(): void {
    const L = LRef.current
    const map = mapRef.current
    if (!L || !map) return
    tileErrRef.current = 0
    tileRef.current?.remove()
    const prov = TILE_PROVIDERS[providerIdxRef.current % TILE_PROVIDERS.length]
    const layer = L.tileLayer(prov.url, {
      maxZoom: 19,
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OSM</a>',
    })
    layer.addTo(map)
    layer.on('tileerror', () => {
      tileErrRef.current += 1
      // ৮টা টাইল ফেল হলেই প্রোভাইডার বদল — সাধারণ নেট ঝামেলায় স্প্যাম হয় না
      if (tileErrRef.current >= 8 && providerIdxRef.current < TILE_PROVIDERS.length - 1) {
        providerIdxRef.current += 1
        setGeoHint(`ম্যাপের ছবি আসছিল না — বিকল্প ম্যাপ সার্ভার (${TILE_PROVIDERS[providerIdxRef.current].label}) চালু হয়েছে`)
        attachTileLayer()
      }
    })
    tileRef.current = layer
  }

  /** রিভার্স-জিওকোড — ঠিকানা কার্ডে দেখায় + autoAddress হিসেবে ফেরত */
  const resolveAddress = useCallback((la: number, ln: number, opts?: { accuracy?: number }): void => {
    setGeoHint('ঠিকানা আনা হচ্ছে…')
    void reverseGeocode(la, ln).then((a) => {
      if (a) {
        setResolvedAddr(a)
        setGeoHint('ঠিকানা পাওয়া গেছে ✔ — প্রয়োজনে বাসা/ফ্ল্যাট নম্বর যোগ করুন')
        onChangeRef.current(la, ln, { ...(opts ?? {}), autoAddress: a })
      } else {
        setResolvedAddr(null)
        setGeoHint('ঠিকানা অটো আসেনি — নিচের ঘরে নিজে লিখুন')
        onChangeRef.current(la, ln, opts)
      }
    })
  }, [])

  /** জিপিএস accuracy বৃত্ত */
  const showAccuracyCircle = useCallback((la: number, ln: number, acc: number): void => {
    const L = LRef.current
    const map = mapRef.current
    if (!L || !map) return
    circleRef.current?.remove()
    circleRef.current = L.circle([la, ln], {
      radius: Math.min(Math.max(acc, 15), 500),
      color: '#0d9488', weight: 1, fillColor: '#14b8a6', fillOpacity: 0.12,
    }).addTo(map)
  }, [])

  const clearAccuracyCircle = useCallback((): void => {
    circleRef.current?.remove()
    circleRef.current = null
    setAccuracy(null)
  }, [])

  // ম্যাপ ইনিশিয়ালাইজ (একবার; ব্যর্থ হলে retry-তে আবার)
  useEffect(() => {
    let dead = false
    loadLeaflet().then((L) => {
      if (dead || !divRef.current || mapRef.current) return
      LRef.current = L
      const map = L.map(divRef.current, { zoomControl: true })
      const pin = L.marker([lat, lng], { draggable: true, icon: L.divIcon({ html: pinHtml(true), className: 'rzq-pin-icon', iconSize: [34, 46], iconAnchor: [17, 44] }) }).addTo(map)
      map.setView([lat, lng], 16)
      map.on('click', (e) => {
        const { lat: la, lng: ln } = e.latlng
        pin.setLatLng([la, ln])
        bouncePin()
        clearAccuracyCircle()
        onChangeRef.current(la, ln)
        resolveAddress(la, ln)
      })
      pin.on('dragend' as never, () => {
        const c = pin.getLatLng()
        onChangeRef.current(c.lat, c.lng)
        clearAccuracyCircle()
        resolveAddress(c.lat, c.lng)
      })
      mapRef.current = map
      markerRef.current = pin
      attachTileLayer()
      // কন্টেইনার পরে দৃশ্যমান হলে (ট্যাব/ফর্ম টগল) সাইজ ঠিক করা
      setTimeout(() => { map.invalidateSize() }, 60)
      setReady(true)
    }).catch((e: Error) => setErr(e.message))
    return () => {
      dead = true
      mapRef.current?.remove()
      mapRef.current = null
      markerRef.current = null
      tileRef.current = null
      circleRef.current = null
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loadTick])

  // রিসাইজে টাইল ঠিক রাখা
  useEffect(() => {
    const onResize = (): void => { mapRef.current?.invalidateSize() }
    window.addEventListener('resize', onResize)
    return () => window.removeEventListener('resize', onResize)
  }, [])

  // ফুলস্ক্রিন টগলে ম্যাপ সাইজ + বডি স্ক্রল-লক
  useEffect(() => {
    const t = setTimeout(() => { mapRef.current?.invalidateSize() }, 120)
    if (full) document.body.style.overflow = 'hidden'
    else document.body.style.overflow = ''
    return () => {
      clearTimeout(t)
      document.body.style.overflow = ''
    }
  }, [full])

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
        const acc = pos.coords.accuracy ?? 0
        setAccuracy(acc)
        markerRef.current?.setLatLng([la, ln])
        mapRef.current?.setView([la, ln], 17)
        if (acc > 0) showAccuracyCircle(la, ln, acc)
        onChangeRef.current(la, ln, { accuracy: acc })
        setGeoHint('GPS পাওয়া গেছে ✔ — পিন সামান্য টেনে ঘরের একদম সঠিক জায়গায় আনুন')
        void reverseGeocode(la, ln).then((a) => {
          if (a) {
            setResolvedAddr(a)
            setGeoHint('ঠিকানা নিচের ঘরে এসেছে ✔ — প্রয়োজনে বাসা/ফ্ল্যাট নম্বর যোগ করুন')
            onChangeRef.current(la, ln, { accuracy: acc, autoAddress: a })
          }
        })
        setGpsBusy(false)
      },
      () => { setErr('GPS অনুমতি দিন অথবা ম্যাপে ট্যাপ করে পিন বসান'); setGpsBusy(false) },
      { enableHighAccuracy: true, timeout: 12000, maximumAge: 30000 },
    )
  }, [showAccuracyCircle])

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
    bouncePin()
    clearAccuracyCircle()
    onChangeRef.current(la, ln, { autoAddress: r.display_name })
    setResolvedAddr(r.display_name)
    setGeoHint('ঠিকানা নিচের ঘরে এসেছে ✔ — পিন টেনে ঘরের একদম সঠিক জায়গায় আনুন')
    setRows([]); setQ('')
  }

  const copyAddr = async (): Promise<void> => {
    if (!resolvedAddr) return
    try {
      await navigator.clipboard.writeText(resolvedAddr)
      setGeoHint('ঠিকানা কপি হয়েছে ✔')
    } catch { /* ignore */ }
  }

  const mapBox = (
    <div className="relative h-full w-full" style={!full ? { height } : undefined}>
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
      {/* ফুলস্ক্রিনে বড় "ঠিক আছে" বোতাম */}
      {full && (
        <div className="absolute inset-x-3 bottom-4 z-[1001] flex gap-2">
          <button
            type="button"
            className="flex-1 rounded-xl bg-teal-600 py-3.5 text-base font-extrabold text-white shadow-xl transition hover:bg-teal-700"
            onClick={() => setFull(false)}
          >
            ✔ এই জায়গাই ঠিক — নিশ্চিত করুন
          </button>
          <button
            type="button"
            className="rounded-xl bg-white/95 px-4 py-3.5 text-sm font-bold text-neutral-600 shadow-xl hover:bg-white"
            onClick={() => setFull(false)}
          >
            বন্ধ
          </button>
        </div>
      )}
    </div>
  )

  if (full) {
    return (
      <div className="fixed inset-0 z-[10000] flex flex-col bg-white">
        {/* ফুলস্ক্রিন হেডার */}
        <div className="flex items-center justify-between bg-gradient-to-r from-teal-700 to-emerald-600 px-3 py-2.5 text-white">
          <div>
            <p className="text-sm font-extrabold">📍 ঠিকানা পিন করুন</p>
            <p className="text-[11px] text-teal-100">ম্যাপে ট্যাপ করুন বা পিন টেনে বাড়ির একদম সঠিক জায়গায় আনুন</p>
          </div>
          <button type="button" className="rounded-lg bg-white/15 px-3 py-1.5 text-xs font-bold hover:bg-white/25" onClick={() => setFull(false)}>✕</button>
        </div>
        {/* সার্চ + GPS */}
        <div className="bg-teal-50 p-2">
          <div className="flex gap-1.5">
            <input
              value={q}
              onChange={(e) => { setQ(e.target.value); doSearch(e.target.value) }}
              placeholder="এলাকা লিখে খুঁজুন (যেমন: মিরপুর ১০, ঢাকা)"
              className="min-w-0 flex-1 rounded-lg border border-neutral-300 bg-white px-3 py-2.5 text-sm outline-none focus:border-teal-500"
            />
            {q && (
              <button type="button" className="rounded-lg border border-neutral-300 bg-white px-3 text-sm font-bold text-neutral-500 hover:bg-neutral-50" onClick={() => { setQ(''); setRows([]) }} aria-label="সার্চ মুছুন">✕</button>
            )}
            <button
              type="button"
              onClick={() => void gpsLocate()}
              disabled={gpsBusy}
              className={`flex-none rounded-lg bg-teal-600 px-3.5 py-2.5 text-xs font-bold text-white transition hover:bg-teal-700 disabled:opacity-60 ${gpsBusy ? 'animate-pulse' : ''}`}
            >
              {gpsBusy ? 'খোঁজা…' : '📍 GPS'}
            </button>
          </div>
        </div>
        <div className="relative flex-1">
          {mapBox}
          {rows.length > 0 && (
            <ul className="absolute inset-x-2 top-2 z-[1002] max-h-56 overflow-y-auto rounded-lg border border-neutral-200 bg-white shadow-xl">
              {rows.map((r, i) => (
                <li key={i}>
                  <button type="button" onClick={() => pickSuggest(r)} className="block w-full px-3 py-2.5 text-left text-xs text-neutral-700 hover:bg-teal-50">
                    {r.display_name}
                  </button>
                </li>
              ))}
            </ul>
          )}
          {searching && <p className="absolute left-3 top-2 z-[1002] rounded bg-white/90 px-2 py-1 text-[10px] text-neutral-400 shadow">খোঁজা হচ্ছে…</p>}
        </div>
        {/* স্ট্যাটাস */}
        <div className="border-t border-neutral-200 bg-white px-3 py-2">
          <div className="flex flex-wrap items-center gap-2">
            <span className="rounded bg-neutral-100 px-2 py-0.5 font-mono text-[11px] text-neutral-600">📌 {lat.toFixed(5)}, {lng.toFixed(5)}</span>
            {accuracy != null && <span className="rounded bg-green-50 px-2 py-0.5 text-[10px] font-semibold text-green-700">GPS ±{Math.round(accuracy)} মি</span>}
            {!inBangladesh(lat, lng) && <span className="rounded bg-red-50 px-2 py-0.5 text-[10px] font-semibold text-red-600">বাংলাদেশের বাইরে</span>}
          </div>
          {resolvedAddr && (
            <p className="mt-1.5 line-clamp-2 text-[11px] leading-snug text-neutral-600">🏠 {resolvedAddr}</p>
          )}
          {geoHint && <p className="mt-1 text-[11px] font-medium text-teal-700">{geoHint}</p>}
        </div>
      </div>
    )
  }

  return (
    <div className={`overflow-hidden rounded-xl border bg-white transition ${full ? 'border-teal-300 shadow-lg' : 'border-neutral-200'}`}>
      {/* সার্চ + GPS + ফুলস্ক্রিন */}
      <div className="relative bg-gradient-to-r from-teal-50 to-emerald-50/60 p-2">
        <div className="flex gap-1.5">
          <input
            value={q}
            onChange={(e) => { setQ(e.target.value); doSearch(e.target.value) }}
            placeholder="এলাকা লিখে খুঁজুন (যেমন: মিরপুর ১০, ঢাকা)"
            className="min-w-0 flex-1 rounded-lg border border-neutral-300 bg-white px-3 py-2 text-sm outline-none focus:border-teal-500"
          />
          {q && (
            <button type="button" className="flex-none rounded-lg border border-neutral-300 bg-white px-2.5 text-sm font-bold text-neutral-400 hover:bg-neutral-50" onClick={() => { setQ(''); setRows([]) }} aria-label="সার্চ মুছুন">✕</button>
          )}
          <button
            type="button"
            onClick={() => void gpsLocate()}
            disabled={gpsBusy}
            className={`flex-none rounded-lg bg-teal-600 px-3 py-2 text-xs font-bold text-white transition hover:bg-teal-700 disabled:opacity-60 ${gpsBusy ? 'animate-pulse' : ''}`}
          >
            {gpsBusy ? 'খোঁজা…' : '📍 আমার GPS'}
          </button>
          <button
            type="button"
            onClick={() => setFull(true)}
            title="বড় ম্যাপ (ফুলস্ক্রিন)"
            className="flex-none rounded-lg border border-teal-600 bg-white px-2.5 py-2 text-xs font-bold text-teal-700 transition hover:bg-teal-600 hover:text-white"
          >
            ⛶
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
      {mapBox}

      {/* স্ট্যাটাস লাইন — কুপন-চিপ স্টাইল */}
      <div className="flex flex-wrap items-center gap-1.5 px-2.5 py-1.5">
        <span className="rounded bg-neutral-100 px-2 py-0.5 font-mono text-[11px] text-neutral-600">📌 {lat.toFixed(5)}, {lng.toFixed(5)}</span>
        {accuracy != null && <span className="rounded bg-green-50 px-2 py-0.5 text-[10px] font-semibold text-green-700">GPS ±{Math.round(accuracy)} মি</span>}
        {!inBangladesh(lat, lng) && <span className="rounded bg-red-50 px-2 py-0.5 text-[10px] font-semibold text-red-600">বাংলাদেশের বাইরে — পিন ঢাকার ভেতরে আনুন</span>}
        <span className="text-[10px] text-neutral-400">ম্যাপে ট্যাপ করুন বা পিন টানুন</span>
      </div>
      {resolvedAddr && (
        <div className="mx-2.5 mb-1.5 flex items-center gap-2 rounded-lg border border-teal-100 bg-teal-50/60 px-2.5 py-1.5">
          <p className="line-clamp-2 min-w-0 flex-1 text-[11px] leading-snug text-neutral-700">🏠 {resolvedAddr}</p>
          <button type="button" className="flex-none rounded border border-teal-200 bg-white px-2 py-1 text-[10px] font-bold text-teal-700 hover:bg-teal-50" onClick={() => void copyAddr()}>কপি</button>
        </div>
      )}
      {geoHint && <p className="px-2.5 pb-1.5 text-[11px] font-medium text-teal-700">{geoHint}</p>}
      {err && <p className="px-2.5 pb-2 text-xs text-red-500">{err}</p>}
    </div>
  )
}
