'use client'

/**
 * রিজকো — PinMap — ছোট রিড-অনলি ম্যাপ (রাইডার/অ্যাডমিন প্যানেলে কাস্টমারের পিন দেখায়)
 * MapPicker-এর হালকা সহোদর: কোনো ইন্টারঅ্যাকশন নেই, শুধু মার্কার+জুম।
 * v3: Leaflet npm-বান্ডলড (CDN/SRI আর ভাঙবে না); লোড-ব্যর্থ হলে খালি গহ্বর নয় —
 * স্পষ্ট বার্তা + নেভিগেশন-লিংক সবসময় দেখা যায়।
 */
import 'leaflet/dist/leaflet.css'
import { useEffect, useRef, useState } from 'react'
import type * as LeafletNS from 'leaflet'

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

type Leaflet = typeof LeafletNS

export function PinMap({ lat, lng, height = 180, label }: PinMapProps) {
  const divRef = useRef<HTMLDivElement>(null)
  const mapRef = useRef<LeafletNS.Map | null>(null)
  const markerRef = useRef<LeafletNS.Marker | null>(null)
  const [ready, setReady] = useState(false)
  const [err, setErr] = useState(false)

  useEffect(() => {
    let dead = false
    void import('leaflet').then((mod) => {
      const L = ((mod as unknown as { default?: Leaflet }).default ?? (mod as unknown as Leaflet)) as Leaflet
      if (dead || !divRef.current || mapRef.current) return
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

  if (!lat || !lng) return null
  return (
    <div className="overflow-hidden rounded-lg border border-neutral-200" style={{ height }}>
      <div ref={divRef} className="h-full w-full bg-neutral-100" />
      {!ready && !err && <p className="flex h-full items-center justify-center text-xs text-neutral-400">ম্যাপ লোড হচ্ছে…</p>}
      {/* আগে ব্যর্থ হলে নিঃশব্দ null — অ্যাডমিন/রাইডার খালি ফাঁকা দেখত; এখন স্পষ্ট বার্তা */}
      {err && (
        <div className="flex h-full flex-col items-center justify-center gap-1 bg-neutral-50 px-3 text-center">
          <p className="text-lg">🗺️</p>
          <p className="text-[11px] font-semibold text-neutral-500">ম্যাপ এখন দেখা যাচ্ছে না</p>
          <a href={`https://www.google.com/maps?q=${lat},${lng}`} target="_blank" rel="noreferrer" className="text-[11px] font-bold text-teal-700 underline">
            Google Maps-এ দেখুন ({lat.toFixed(5)}, {lng.toFixed(5)})
          </a>
        </div>
      )}
    </div>
  )
}
