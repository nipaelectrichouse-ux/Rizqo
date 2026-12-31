/**
 * রিজকো — পাসওয়ার্ড ভল্ট (admin রিভিল/রিসেট সাপোর্ট)
 *
 * bcrypt একমুখী — হ্যাশ থেকে পাসওয়ার্ড বের করা যায় না। কিন্তু মালিকের
 * ব্যবসায়িক প্রয়োজন (§ব্যবসা): admin যেন কাস্টমার/স্টাফের পাসওয়ার্ড দেখতে
 * ও প্রয়োজনে বদলাতে পারে। তাই পাসওয়ার্ডের একটি **রিভার্সিবল এনক্রিপ্টেড
 * কপি** (AES-256-GCM) AuthIdentity.secretEnc-এ রাখা হয় — প্লেইনটেক্সট
 * কখনো ডিবি-তে থাকে না।
 *
 * কী: env RIZQO_PASSWORD_KEY (না থাকলে DATABASE_URL + কোড-পেপার থেকে
 * scrypt-derive)। কী ঘুরালে পুরনো কপি পড়া যাবে না — শুধু রিভিল '—' দেখাবে;
 * লগইন bcrypt দিয়েই চলবে।
 *
 * ব্যাকফিল: পুরনো ইউজারের secretEnc নেই — লগইনে সফল যাচাইয়ের পর অটো-ব্যাকফিল
 * হয়; admin setPassword দিলেও ভরে যায়।
 */
import { createCipheriv, createDecipheriv, randomBytes, scryptSync } from 'node:crypto'
import { prisma } from '@/lib/prisma'
import { hashPassword } from './password'

const VERSION = 'v1:'
let vaultKeyWarned = false

function deriveKey(): Buffer {
  if (!process.env.RIZQO_PASSWORD_KEY && process.env.NODE_ENV === 'production' && !vaultKeyWarned) {
    // স্পষ্ট কী না থাকলে কী DATABASE_URL থেকে ডেরাইভ হয় — কানেকশন-স্ট্রিং লিক
    // মানে ভল্টের সব পাসওয়ার্ড ডিক্রিপ্টেবল। Vercel-এ RIZQO_PASSWORD_KEY সেট করা উচিত।
    vaultKeyWarned = true
    console.warn('[rizqo] ⚠ RIZQO_PASSWORD_KEY সেট নেই — ভল্ট-কী DATABASE_URL থেকে ডেরাইভ হচ্ছে')
  }
  const material =
    process.env.RIZQO_PASSWORD_KEY ||
    `rizqo-vault::${process.env.DATABASE_URL ?? ''}::nipa-electric-house`
  // scrypt — ধীর কিন্তু একবারই প্রতি কোল্ড-স্টার্টে চলে (মডিউল ক্যাশ)
  return scryptSync(material, 'rizqo-vault-salt-v1', 32)
}

// কোল্ড-স্টার্টে একবার derive — পরে ক্যাশ
let cachedKey: Buffer | null = null
function key(): Buffer {
  if (!cachedKey) cachedKey = deriveKey()
  return cachedKey
}

/** পাসওয়ার্ড → "v1:<iv>:<tag>:<cipher>" (সব base64) */
export function encryptSecret(plain: string): string {
  const iv = randomBytes(12)
  const cipher = createCipheriv('aes-256-gcm', key(), iv)
  const ct = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()])
  const tag = cipher.getAuthTag()
  return `${VERSION}${iv.toString('base64')}:${tag.toString('base64')}:${ct.toString('base64')}`
}

/** "v1:..." → পাসওয়ার্ড | null (পুরনো/ভাঙা/কী-বদল হলে null) */
export function decryptSecret(enc: string | null | undefined): string | null {
  if (!enc || !enc.startsWith(VERSION)) return null
  try {
    const [ivB64, tagB64, ctB64] = enc.slice(VERSION.length).split(':')
    if (!ivB64 || !tagB64 || !ctB64) return null
    const decipher = createDecipheriv('aes-256-gcm', key(), Buffer.from(ivB64, 'base64'))
    decipher.setAuthTag(Buffer.from(tagB64, 'base64'))
    const plain = Buffer.concat([decipher.update(Buffer.from(ctB64, 'base64')), decipher.final()])
    return plain.toString('utf8')
  } catch {
    return null
  }
}

/**
 * এক জায়গা থেকে পাসওয়ার্ড সেট — bcrypt হ্যাশ + AES কপি দুটোই আপডেট।
 * সব পাথ (register/change/reset/admin-set/login-backfill) এটাই ব্যবহার করে।
 */
export async function setIdentitySecret(identityId: string, password: string): Promise<void> {
  await prisma.authIdentity.update({
    where: { id: identityId },
    data: {
      secretHash: await hashPassword(password),
      secretEnc: encryptSecret(password),
      updatedAt: new Date(),
    },
  })
}
