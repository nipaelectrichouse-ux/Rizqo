'use client'

/**
 * রিজকো — PinMap — ছোট রিড-অনলি ম্যাপ (রাইডার/অ্যাডমিন প্যানেলে কাস্টমারের পিন দেখায়)
 * MapPicker-এর হালকা সহোদর: কোনো ইন্টারঅ্যাকশন নেই, শুধু মার্কার+জুম।
 * Leaflet CDN থেকে লেজি-লোড — মূল বান্ডেলে কিছু যোগ হয় না।
 */
import { useEffect, useRef, useState } from 'react'

interface LMap { remove(): void; setView(c: [number, number], z?: number): LMap; invalidateSize(): void }
interface LMarker { setLatLng(c: [number, number]): LMarker; addTo(m: LMap): LMarker }
interface LGlobal {
  map(el: HTMLElement, o?: Record<string, unknown>): LMap
  marker(c: [number, number], o?: Record<string, unknown>): LMarker
  tileLayer(url: string, o?: Record<string, unknown>): { addTo(m: LMap): void }
  divIcon(o: Record<string, unknown>): unknown
}

let leafletPromise: Promise<LGlobal> | null = null

function loadLeaflet(): Promise<LGlobal> {
  if (typeof window === 'undefined') return Promise.reject(new Error('SSR'))
  const w = window as unknown as { L?: LGlobal }
  if (w.L) return Promise.resolve(w.L)
  if (!leafletPromise) {
    leafletPromise = new Promise<LGlobal>((resolve, reject) => {
      const css = document.createElement('link')
      css.rel = 'stylesheet'
      css.href = 'https://cdn.jsdelivr.net/npm/leaflet@1.9.4/dist/leaflet.css'
      document.head.appendChild(css)
      const s = document.createElement('script')
      s.src = 'https://cdn.jsdelivr.net/npm/leaflet@1.9.4/dist/leaflet.js'
      s.async = true
      s.onload = () => { if (w.L) resolve(w.L); else reject(new Error('Leaflet পাওয়া যায়নি')) }
      s.onerror = () => reject(new Error('ম্যাপ লাইব্রেরি লোড ব্যর্থ'))
      document.head.appendChild(s)
    })
  }
  return leafletPromise
}

function pinHtml(): string {
  return `<svg width="28" height="38" viewBox="0 0 24 32" fill="none" style="filter: drop-shadow(0 2px 3px rgba(0,0,0,.35))">
    <path d="M12 0C5.4 0 0 5.4 0 12c0 8.4 12 20 12 20s12-11.6 12-20c0-6.6-5.4-12-12-12z" fill="#0d9488"/>
    <circle cx="12" cy="12" r="5" fill="#ffffff"/>
  </svg>`
}

interface PinMapProps {
  lat: number
  lng: number
  height?: number
  /** ঐচ্ছিক লেবেল (টুলটিপ) */
  label?: string
}

export function PinMap({ lat, lng, height = 180, label }: PinMapProps) {
  const divRef = useRef<HTMLDivElement>(null)
  const mapRef = useRef<LMap | null>(null)
  const markerRef = useRef<LMarker | null>(null)
  const LRef = useRef<LGlobal | null>(null)
  const [ready, setReady] = useState(false)
  const [err, setErr] = useState(false)

  useEffect(() => {
    let dead = false
    loadLeaflet().then((L) => {
      if (dead || !divRef.current || mapRef.current) return
      LRef.current = L
      const map = L.map(divRef.current, { zoomControl: true, dragging: true, attributionControl: false, scrollWheelZoom: false })
      const icon = L.divIcon({ html: pinHtml(), className: 'rzq-pin-icon', iconSize: [28, 38], iconAnchor: [14, 36] })
      markerRef.current = L.marker([lat, lng], { icon, ...(label ? { title: label } : {}) }).addTo(map)
      map.setView([lat, lng], 16)
      L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19 }).addTo(map)
      mapRef.current = map
      setTimeout(() => { map.invalidateSize() }, 80)
      setReady(true)
    }).catch(() => { if (!dead) setErr(true) })
    return () => {
      dead = true
      mapRef.current?.remove()
      mapRef.current = null
      markerRef.current = null
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // পিন প্রপ বদললে সরাও
  useEffect(() => {
    const m = markerRef.current
    const map = mapRef.current
    if (!m || !map) return
    m.setLatLng([lat, lng])
    map.setView([lat, lng], 16)
  }, [lat, lng])

  if (err || !lat || !lng) return null
  return (
    <div className="overflow-hidden rounded-lg border border-neutral-200" style={{ height }}>
      <div ref={divRef} className="h-full w-full bg-neutral-100" />
      {!ready && <p className="flex h-full items-center justify-center text-xs text-neutral-400">ম্যাপ লোড হচ্ছে…</p>}
    </div>
  )
}
