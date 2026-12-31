/**
 * রিজকো — ID জেনারেশন (ক্লায়েন্ট + সার্ভার দুই জায়গায় চলে)
 *
 * অফলাইন-ফার্স্টের মূল চ্যালেঞ্জ: নেটওয়ার্ক ছাড়াই ডিভাইস নিজে কনফ্লিক্ট-মুক্ত
 * আইডি বানাবে। crypto.randomUUID() সব আধুনিক ব্রাউজার + Node 19+ এ আছে।
 * Schema-র @default(cuid()) শুধু সার্ভার-সাইড ইনসার্টে কাজে লাগে; ক্লায়েন্ট
 * পুশ করার সময় নিজের আইডি পাঠায়।
 */
export function newId(): string {
  const c = globalThis.crypto
  if (c?.randomUUID) return c.randomUUID()
  // ফলব্যাক (পুরনো ওয়েবভিউ): টাইমস্ট্যাম্প + র‍্যান্ডম
  return `id-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`
}

/** রেফারেল কোড — RZQ-XXXXXX (confusable অক্ষর বাদ: O/0, I/1/l) */
const CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'
export function newReferralCode(): string {
  const c = globalThis.crypto
  let out = ''
  const bytes = new Uint8Array(6)
  if (c?.getRandomValues) c.getRandomValues(bytes)
  else for (let i = 0; i < 6; i++) bytes[i] = Math.floor(Math.random() * 256)
  for (const b of bytes) out += CODE_ALPHABET[b % CODE_ALPHABET.length]
  return `RZQ-${out}`
}

/** অর্ডার নম্বর — RZQ-YYMMDD-XXXXXX (৬ র‍্যান্ডম অক্ষর — ৪ ডিজিটে দিনে ~১১৮ কলিশন হত,
 *  orderNo unique থাকায় P2002 ভুল 'ডুপ্লিকেট অর্ডার' রিজেকশন খেত) */
const ORDER_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'
export function newOrderNo(): string {
  const d = new Date()
  const y = String(d.getFullYear()).slice(2)
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  const c = globalThis.crypto
  let rand = ''
  const bytes = new Uint8Array(6)
  if (c?.getRandomValues) c.getRandomValues(bytes)
  else for (let i = 0; i < 6; i++) bytes[i] = Math.floor(Math.random() * 256)
  for (const b of bytes) rand += ORDER_ALPHABET[b % ORDER_ALPHABET.length]
  return `RZQ-${y}${m}${day}-${rand}`
}

/** ডেলিভারি OTP — ৬ ডিজিট, crypto-random (Math.random প্রেডিক্টেবল) */
export function newOtp(): string {
  const c = globalThis.crypto
  if (c?.getRandomValues) {
    // rejection sampling — আগে b % 10 ছিল (০-৫ একটু বেশি আসত — modulo bias)
    let out = ''
    while (out.length < 6) {
      const batch = new Uint8Array(12)
      c.getRandomValues(batch)
      for (const b of batch) {
        if (b >= 250) continue // 250-255 বাদ — সম-সম্ভাবনা রাখতে
        out += (b % 10).toString()
        if (out.length === 6) break
      }
    }
    return out
  }
  return String(Math.floor(100000 + Math.random() * 900000))
}

/** আইডি ফরম্যাট যাচাই (uuid বা cuid বা id-প্রিফিক্সড) */
export function isValidId(id: unknown): id is string {
  return typeof id === 'string' && /^[a-zA-Z0-9][a-zA-Z0-9_-]{5,40}$/.test(id)
}
