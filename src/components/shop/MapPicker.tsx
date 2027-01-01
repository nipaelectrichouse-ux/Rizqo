'use client'

/**
 * রিজকো — ম্যাপ-পিকার v3 (Leaflet npm-বান্ডলড + OpenStreetMap টাইল, API key ছাড়া)
 *
 * v3-তে যা বদল (আগের "কাজ করে না" রিপোর্টের মূল কারণগুলো):
 * 1. Leaflet এখন npm প্যাকেজ — অ্যাপের সাথেই বান্ডল হয়। CDN/SRI/হ্যাশ-মিসম্যাচ/
 *    jsdelivr-ব্লক — কোনোটাই আর ম্যাপ ভাঙতে পারে না (আগে ভাঙা CSS-এ টাইল ছড়িয়ে যেত)।
 * 2. GPS-এরর আর ম্যাপ-লোড-এরর আলাদা — GPS অনুমতি না দিলেও ম্যাপ চলতে থাকে
 *    (আগে GPS-denied পুরো ম্যাপ ঢেকে "লোড করা যায়নি" দেখাত — ভুল মেসেজ)।
 * 3. জিওকোড (ঠিকানা-অটো + সার্চ) সার্ভার-প্রক্সি (/api/geo/*) দিয়ে — NAT শেয়ার্ড
 *    IP-তেও Nominatim 403 আর আসবে না, এজ-ক্যাশে দ্রুত।
 * 4. ঠিকানা অটো-পূরণ শুধু খালি ঘরে বসে; ইউজারের টাইপ করা বাসা/ফ্ল্যাট আর মোছে না —
 *    ওভাররাইড করতে চাইলে "ঠিকানায় বসান" বোতাম (স্পষ্ট অনুমতি)।
 * 5. হাতে-পিন বসালে পুরনো GPS accuracy মুছে যায় (ভুল ± মিটার ব্যাজ আর থাকে না)।
 *
 * বাকি সব v2-র UX: টাইল-ফলব্যাক চেইন, ফুলস্ক্রিন, বড় পালস-পিন, accuracy বৃত্ত,
 * সার্চ, কপি বোতাম, বাংলাদেশ-বাউন্ড চেক।
 */
import 'leaflet/dist/leaflet.css'
import { useCallback, useEffect, useRef, useState } from 'react'
import type * as LeafletNS from 'leaflet'

export interface MapPickerChangeOpts {
  accuracy?: number
  /** রিভার্স-জিওকোড থেকে ঠিকানা — প্যারেন্ট খালি ঘরে বসাবে (টাইপ-করা টেক্সট রক্ষা) */
  autoAddress?: string
  /** ইউজার স্পষ্টভাবে "ঠিকানায় বসান" চাপলে — প্যারেন্ট সরাসরি বসাবে */
  forceAddress?: string
}

interface MapPickerProps {
  lat: number
  lng: number
  onChange: (lat: number, lng: number, opts?: MapPickerChangeOpts) => void
  height?: number
}

/** বাংলাদেশের ভেতরে আছে কি না (ভুল পিন সেভ রোধ) */
function inBangladesh(lat: number, lng: number): boolean {
  return lat >= 20.5 && lat <= 26.7 && lng >= 88.0 && lng <= 92.7
}

/** রিভার্স-জিওকোড — সার্ভার-প্রক্সি দিয়ে (NAT/রেট-লিমিট সেফ) */
async function reverseGeocode(lat: number, lng: number): Promise<string | null> {
  try {
    const res = await fetch(`/api/geo/reverse?lat=${lat}&lng=${lng}`, { signal: AbortSignal.timeout(9_000) })
    const j = (await res.json()) as { ok?: boolean; address?: string | null }
    return j.ok ? (j.address ?? null) : null
  } catch { return null }
}

interface SuggestRow { display_name: string; lat: string; lon: string }

/** ঠিকানা-সার্চ — সার্ভার-প্রক্সি (বাংলাদেশ-লকড) */
async function searchPlaces(term: string): Promise<SuggestRow[]> {
  try {
    const res = await fetch(`/api/geo/search?q=${encodeURIComponent(term)}`, { signal: AbortSignal.timeout(9_000) })
    const j = (await res.json()) as { ok?: boolean; rows?: SuggestRow[] }
    return j.ok && Array.isArray(j.rows) ? j.rows : []
  } catch { return [] }
}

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

type Leaflet = typeof LeafletNS

export function MapPicker({ lat, lng, onChange, height = 260 }: MapPickerProps) {
  const divRef = useRef<HTMLDivElement>(null)
  const mapRef = useRef<LeafletNS.Map | null>(null)
  const markerRef = useRef<LeafletNS.Marker | null>(null)
  const tileRef = useRef<LeafletNS.TileLayer | null>(null)
  const circleRef = useRef<LeafletNS.Circle | null>(null)
  const LRef = useRef<Leaflet | null>(null)
  const providerIdxRef = useRef(0)
  const tileErrRef = useRef(0)
  const onChangeRef = useRef(onChange)
  useEffect(() => { onChangeRef.current = onChange })

  const [ready, setReady] = useState(false)
  // ম্যাপ-লোড ব্যর্থ (ম্যাপ ঢেকে যাবে + রিট্রাই) — GPS-সমস্যা এখানে আসবে না
  const [loadErr, setLoadErr] = useState<string | null>(null)
  // GPS সমস্যা — শুধু ইনলাইন হিন্ট (ম্যাপ চলতে থাকে)
  const [gpsErr, setGpsErr] = useState<string | null>(null)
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

  /** রিভার্স-জিওকোড — ঠিকানা কার্ডে দেখায়; autoAddress শুধু খালি ঘরে যাবে (forceAddress স্পষ্ট-বোতামে) */
  const resolveAddress = useCallback((la: number, ln: number, opts?: MapPickerChangeOpts): void => {
    setGeoHint('ঠিকানা আনা হচ্ছে…')
    void reverseGeocode(la, ln).then((a) => {
      if (a) {
        setResolvedAddr(a)
        setGeoHint('ঠিকানা পাওয়া গেছে ✔ — খালি ঘরে অটো-বসবে; টাইপ-করা থাকলে "ঠিকানায় বসান" চাপুন')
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

  // ম্যাপ ইনিশিয়ালাইজ (একবার; ব্যর্থ হলে retry-তে আবার) — npm-বান্ডলড Leaflet
  useEffect(() => {
    let dead = false
    void import('leaflet').then((mod) => {
      const L = ((mod as unknown as { default?: Leaflet }).default ?? (mod as unknown as Leaflet)) as Leaflet
      if (dead || !divRef.current || mapRef.current) return
      LRef.current = L
      const map = L.map(divRef.current, { zoomControl: true })
      const pin = L.marker([lat, lng], { draggable: true, icon: L.divIcon({ html: pinHtml(true), className: 'rzq-pin-icon', iconSize: [34, 46], iconAnchor: [17, 44] }) }).addTo(map)
      map.setView([lat, lng], 16)
      // ট্যাপ → পিন সেট; accuracy সাফ (আগের GPS-মিটার আর প্রযোজ্য নয়)
      map.on('click', (e: LeafletNS.LeafletMouseEvent) => {
        const { lat: la, lng: ln } = e.latlng
        pin.setLatLng([la, ln])
        bouncePin()
        clearAccuracyCircle()
        onChangeRef.current(la, ln, { accuracy: undefined })
        resolveAddress(la, ln, { accuracy: undefined })
      })
      pin.on('dragend', () => {
        const c = pin.getLatLng()
        onChangeRef.current(c.lat, c.lng, { accuracy: undefined })
        clearAccuracyCircle()
        resolveAddress(c.lat, c.lng, { accuracy: undefined })
      })
      mapRef.current = map
      markerRef.current = pin
      attachTileLayer()
      // কন্টেইনার পরে দৃশ্যমান হলে (ট্যাব/ফর্ম টগল) সাইজ ঠিক করা
      setTimeout(() => { map.invalidateSize() }, 60)
      setReady(true)
    }).catch((e: Error) => { if (!dead) setLoadErr(e.message || 'ম্যাপ লোড করা যায়নি') })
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

  // রিসাইজে টাইল ঠিক রাখা (ResizeObserver — ফর্ম-টগলেও ধরা পড়ে)
  useEffect(() => {
    if (!divRef.current) return
    const ro = new ResizeObserver(() => { mapRef.current?.invalidateSize() })
    ro.observe(divRef.current)
    return () => ro.disconnect()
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
    if (!navigator.geolocation) { setGpsErr('এই ডিভাইসে GPS নেই — ম্যাপে ট্যাপ করে পিন বসান'); return }
    setGpsBusy(true); setGpsErr(null)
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
            setGeoHint('ঠিকানা পাওয়া গেছে ✔ — খালি ঘরে অটো-বসবে; পিন টেনে ঘরের সঠিক জায়গায় আনুন')
            onChangeRef.current(la, ln, { accuracy: acc, autoAddress: a })
          }
        })
        setGpsBusy(false)
      },
      () => {
        // GPS ফেল = শুধু হিন্ট — ম্যাপ ঢেকে যাবে না (v2-র ভুল আচরণ)
        setGpsErr('GPS অনুমতি দিন অথবা সরাসরি ম্যাপে ট্যাপ করে পিন বসান')
        setGpsBusy(false)
      },
      { enableHighAccuracy: true, timeout: 12000, maximumAge: 30000 },
    )
  }, [showAccuracyCircle])

  const doSearch = useCallback((term: string) => {
    if (debounce.current) clearTimeout(debounce.current)
    if (!term.trim()) { setRows([]); return }
    debounce.current = setTimeout(async () => {
      setSearching(true)
      const j = await searchPlaces(term.trim())
      setRows(j)
      if (j.length === 0) setGeoHint('কিছু পাওয়া যায়নি — এলাকার নাম বদলে আবার লিখুন')
      setSearching(false)
    }, 450)
  }, [])

  const pickSuggest = (r: SuggestRow): void => {
    const la = Number(r.lat), ln = Number(r.lon)
    markerRef.current?.setLatLng([la, ln])
    mapRef.current?.setView([la, ln], 17)
    bouncePin()
    clearAccuracyCircle()
    onChangeRef.current(la, ln, { accuracy: undefined, autoAddress: r.display_name })
    setResolvedAddr(r.display_name)
    setGeoHint('ঠিকানা পাওয়া গেছে ✔ — পিন টেনে ঘরের একদম সঠিক জায়গায় আনুন')
    setRows([]); setQ('')
  }

  /** স্পষ্ট-অনুমতি — রিভার্স-জিওকোড ঠিকানা ইউজারের ঠিকানা-ঘরে বসাও */
  const applyResolved = (): void => {
    const pin = markerRef.current
    if (!resolvedAddr || !pin) return
    const c = pin.getLatLng()
    onChangeRef.current(c.lat, c.lng, { forceAddress: resolvedAddr })
    setGeoHint('ঠিকানা ঘরে বসে গেছে ✔')
  }

  const copyAddr = async (): Promise<void> => {
    if (!resolvedAddr) return
    try {
      await navigator.clipboard.writeText(resolvedAddr)
      setGeoHint('ঠিকানা কপি হয়েছে ✔')
    } catch { /* ignore */ }
  }

  const mapBox = (
    <div className={full ? 'relative w-full flex-1' : 'relative h-full w-full'} style={full ? undefined : { height }}>
      <div ref={divRef} className="h-full w-full bg-neutral-100" />
      {!ready && !loadErr && (
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-neutral-50">
          <span className="h-8 w-8 animate-spin rounded-full border-4 border-teal-500 border-t-transparent" />
          <p className="text-xs font-semibold text-neutral-500">ম্যাপ লোড হচ্ছে…</p>
        </div>
      )}
      {loadErr && (
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-neutral-50 px-6 text-center">
          <p className="text-2xl">🗺️</p>
          <p className="text-xs font-semibold text-neutral-600">ম্যাপ লোড করা যায়নি</p>
          <p className="text-[11px] text-neutral-400">নেট ছাড়াও নিচে ঠিকানা লিখে সেভ করা যাবে — নেট এলে ম্যাপ চলবে</p>
          <button type="button" className="rounded-lg bg-teal-600 px-4 py-1.5 text-xs font-bold text-white hover:bg-teal-700" onClick={() => { setLoadErr(null); setLoadTick((t) => t + 1) }}>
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

  // একক স্টেবল ট্রি — ফুলস্ক্রিনে শুধু ক্লাস বদল (ম্যাপ-ডিভ কখনো আনমাউন্ট হয় না)
  return (
    <div className={full
      ? 'fixed inset-0 z-[10000] flex flex-col bg-white'
      : 'overflow-hidden rounded-xl border border-neutral-200 bg-white'}>
      {/* ফুলস্ক্রিন হেডার */}
      {full && (
        <div className="flex items-center justify-between bg-gradient-to-r from-teal-700 to-emerald-600 px-3 py-2.5 text-white">
          <div>
            <p className="text-sm font-extrabold">📍 ঠিকানা পিন করুন</p>
            <p className="text-[11px] text-teal-100">ম্যাপে ট্যাপ করুন বা পিন টেনে বাড়ির একদম সঠিক জায়গায় আনুন</p>
          </div>
          <button type="button" className="rounded-lg bg-white/15 px-3 py-1.5 text-xs font-bold hover:bg-white/25" onClick={() => setFull(false)}>✕</button>
        </div>
      )}

      {/* সার্চ + GPS + ফুলস্ক্রিন */}
      <div className="relative bg-gradient-to-r from-teal-50 to-emerald-50/60 p-2">
        <div className="flex gap-1.5">
          <input
            value={q}
            onChange={(e) => { setQ(e.target.value); doSearch(e.target.value) }}
            placeholder="এলাকা লিখে খুঁজুন (যেমন: মিরপুর ১০, ঢাকা)"
            className="min-w-0 flex-1 rounded-lg border border-neutral-300 bg-white px-3 py-2 text-base outline-none focus:border-teal-500 sm:text-sm"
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
            {gpsBusy ? 'খোঁজা…' : '📍 GPS'}
          </button>
          {!full && (
            <button
              type="button"
              onClick={() => setFull(true)}
              title="বড় ম্যাপ (ফুলস্ক্রিন)"
              className="hidden flex-none rounded-lg border border-teal-600 bg-white px-2.5 py-2 text-xs font-bold text-teal-700 transition hover:bg-teal-600 hover:text-white sm:block"
            >
              ⛶
            </button>
          )}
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

      {/* স্ট্যাটাস লাইন */}
      <div className="flex flex-wrap items-center gap-1.5 px-2.5 py-1.5">
        <span className="rounded bg-neutral-100 px-2 py-0.5 font-mono text-[11px] text-neutral-600">📌 {lat.toFixed(5)}, {lng.toFixed(5)}</span>
        {accuracy != null && <span className="rounded bg-green-50 px-2 py-0.5 text-[10px] font-semibold text-green-700">GPS ±{Math.round(accuracy)} মি</span>}
        {!inBangladesh(lat, lng) && <span className="rounded bg-red-50 px-2 py-0.5 text-[11px] font-semibold text-red-600 sm:text-xs">বাংলাদেশের বাইরে — পিন ঢাকার ভেতরে আনুন</span>}
        {!full && <span className="text-[10px] text-neutral-400">ম্যাপে ট্যাপ করুন বা পিন টানুন</span>}
      </div>
      {resolvedAddr && (
        <div className="mx-2.5 mb-1.5 flex items-center gap-2 rounded-lg border border-teal-100 bg-teal-50/60 px-2.5 py-1.5">
          <p className="line-clamp-2 min-w-0 flex-1 text-[11px] leading-snug text-neutral-700">🏠 {resolvedAddr}</p>
          <button type="button" className="flex-none rounded border border-teal-300 bg-white px-2.5 py-1.5 text-xs font-bold text-teal-700 hover:bg-teal-50" onClick={applyResolved}>ঠিকানায় বসান</button>
          <button type="button" className="flex-none rounded border border-teal-200 bg-white px-2.5 py-1.5 text-xs font-bold text-teal-700 hover:bg-teal-50" onClick={() => void copyAddr()}>কপি</button>
        </div>
      )}
      {geoHint && <p className="px-2.5 pb-1.5 text-[11px] font-medium text-teal-700">{geoHint}</p>}
      {/* GPS-সমস্যা — ইনলাইন হিন্ট (ম্যাপ জীবিত থাকে); ম্যাপ-লোড-এরর ওপরে আলাদা */}
      {gpsErr && <p className="px-2.5 pb-2 text-xs font-medium text-red-500">{gpsErr}</p>}
    </div>
  )
}
