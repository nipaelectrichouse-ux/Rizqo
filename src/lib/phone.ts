/**
 * রিজকো — বাংলাদেশি ফোন নম্বর নরমালাইজেশন
 *
 * সব ভ্যারিয়েন্ট এক ফরম্যাটে: 01XXXXXXXXX (১১ ডিজিট)
 *   +8801712345678 → 01712345678
 *   8801712345678  → 01712345678
 *   1712345678     → 01712345678
 *   01712-345678   → 01712345678
 *
 * OTP নেই — তাই ফোনই প্রাইমারি আইডেন্টিটি; নরমালাইজেশন দুর্নীতি রোধ করে
 * (এক নম্বর ভিন্ন ফরম্যাটে একাধিক অ্যাকাউন্ট খুলতে পারবে না)।
 */

const BD_PHONE = /^01[3-9]\d{8}$/

/** নরমালাইজ করলে '01XXXXXXXXX' দেয়, অবৈধ হলে null */
export function normalizePhone(input: string): string | null {
  let d = (input ?? '').replace(/\D+/g, '')
  if (!d) return null
  if (d.startsWith('880') && d.length === 13) d = '0' + d.slice(3)
  else if (d.startsWith('88') && d.length === 12) d = '0' + d.slice(2)
  else if (d.length === 10 && d.startsWith('1')) d = '0' + d
  if (!BD_PHONE.test(d)) return null
  return d
}

/** ডিসপ্লে ফরম্যাট: 01712-345678 */
export function formatPhone(phone: string): string {
  return phone.length === 11 ? `${phone.slice(0, 5)}-${phone.slice(5)}` : phone
}

/** ডিভাইস প্ল্যাটফর্ম ডিফল্ট (User-Agent থেকে অনুমান) */
export function guessPlatform(ua: string | null): 'ANDROID' | 'IOS' | 'WEB' {
  if (!ua) return 'WEB'
  if (/android/i.test(ua)) return 'ANDROID'
  if (/iphone|ipad|ios/i.test(ua)) return 'IOS'
  return 'WEB'
}

/**
 * অ্যাডমিন ERP-এর মাস্কড ভিউ (§৭ প্রাইভেসি) — স্টাফ লিস্টে পুরো নম্বর দেখে না।
 * 01712345678 → 017***678 ; রিভিল আলাদা API দিয়ে, প্রতিবার AuditLog হয়।
 */
export function maskPhone(phone: string): string {
  const p = (phone ?? '').replace(/\D/g, '')
  if (p.length < 6) return '***'
  return `${p.slice(0, 3)}***${p.slice(-3)}`
}
