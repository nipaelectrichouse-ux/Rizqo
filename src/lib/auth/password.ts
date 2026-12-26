/**
 * রিজকো — পাসওয়ার্ড পলিসি + bcrypt (§৩)
 *
 * OTP নেই — পাসওয়ার্ডই একমাত্র গেট। তাই পলিসি কড়া:
 *  - ন্যূনতম ৮ অক্ষর, সর্বোচ্চ ৭২ (bcrypt লিমিট)
 *  - সব-ডিজিট / সব-একই অক্ষর নিষিদ্ধ
 */
import bcrypt from 'bcryptjs'

const BCRYPT_ROUNDS = 10
export const MIN_PASSWORD = 8
export const MAX_PASSWORD = 72

/** ভুল হলে বাংলা মেসেজ দেয়, ঠিক হলে null */
export function validatePassword(pw: string): string | null {
  if (typeof pw !== 'string' || pw.length < MIN_PASSWORD) return `পাসওয়ার্ড অন্তত ${MIN_PASSWORD} অক্ষর হতে হবে`
  if (pw.length > MAX_PASSWORD) return `পাসওয়ার্ড সর্বোচ্চ ${MAX_PASSWORD} অক্ষর`
  if (/^\d+$/.test(pw)) return 'পাসওয়ার্ড শুধু ডিজিট হতে পারবে না'
  if (/^(.)\1+$/.test(pw)) return 'পাসওয়ার্ড একই অক্ষরের পুনরাবৃত্তি হতে পারবে না'
  return null
}

export function hashPassword(pw: string): Promise<string> {
  return bcrypt.hash(pw, BCRYPT_ROUNDS)
}

export function verifyPassword(pw: string, hash: string): Promise<boolean> {
  return bcrypt.compare(pw, hash)
}

/**
 * সিকিউরিটি প্রশ্নের উত্তর নরমালাইজ — বাংলা উত্তরে অসংখ্য ফাঁক/কেস বৈচিত্র্য
 * থাকে; তুলনার আগে এক রূপে আনা হয়।
 */
export function normalizeAnswer(a: string): string {
  return (a ?? '').trim().toLowerCase().replace(/\s+/g, ' ')
}

export function hashAnswer(a: string): Promise<string> {
  return bcrypt.hash(normalizeAnswer(a), BCRYPT_ROUNDS)
}

export function verifyAnswer(a: string, hash: string): Promise<boolean> {
  return bcrypt.compare(normalizeAnswer(a), hash)
}
