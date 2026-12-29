/**
 * রিজকো — জিও হেল্পার (ক্লায়েন্ট + সার্ভার দুটোতেই নিরাপদ — শুধু গণিত)
 *
 * জোন-অটো-ম্যাচিং: কাস্টমারের ঠিকানার পিন (lat/lng) কোন জোনের ভেতরে পড়ে —
 * প্রতিটি জোনের কেন্দ্র-পিন + radiusKm দিয়ে haversine দূরত্ব মেপে সবচেয়ে কাছের
 * জোন বেছে নেয়। এতে কাস্টমার জোন ম্যানুয়ালি বাছতে না পারলেও ঠিক জোনের
 * ডেলিভারি-চার্জ অটো বসে (সার্ভার হুকেও একই নিয়ম — ক্লায়েন্ট-বিশ্বাস নেই)।
 */

/** দুই কোঅর্ডিনেটের দূরত্ব (কিমি) — haversine */
export function haversineKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const R = 6371 // পৃথিবীর ব্যাসার্ধ km
  const dLat = ((lat2 - lat1) * Math.PI) / 180
  const dLng = ((lng2 - lng1) * Math.PI) / 180
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos((lat1 * Math.PI) / 180) * Math.cos((lat2 * Math.PI) / 180) * Math.sin(dLng / 2) * Math.sin(dLng / 2)
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a))
}

export interface ZoneLike {
  lat?: number | null
  lng?: number | null
  radiusKm?: number | null
}

export interface MatchedZone<T extends ZoneLike> {
  zone: T
  distanceKm: number
}

/**
 * পিন কোন জোনে পড়ে? — কেন্দ্র থেকে দূরত্ব ≤ radiusKm এমন সব জোনের মধ্যে
 * সবচেয়ে কাছেরটা। কোনো জোনে না পড়লে null (জোনের-বাইরে = কাস্টম চার্জ)।
 */
export function matchZone<T extends ZoneLike>(lat: number, lng: number, zones: T[]): MatchedZone<T> | null {
  let best: MatchedZone<T> | null = null
  for (const z of zones) {
    const zLat = Number(z.lat)
    const zLng = Number(z.lng)
    // পিন-বিহীন জোন (lat/lng null) — অটো-ম্যাচ থেকে বাদ (Number(null)=0 হওয়ায় (০,০)-এ ভুল ম্যাচ আটকায়)
    if (z.lat == null || z.lng == null || !Number.isFinite(zLat) || !Number.isFinite(zLng)) continue
    const radius = Number(z.radiusKm)
    if (!Number.isFinite(radius) || radius <= 0) continue
    const d = haversineKm(lat, lng, zLat, zLng)
    if (d <= radius && (best === null || d < best.distanceKm)) {
      best = { zone: z, distanceKm: d }
    }
  }
  return best
}
