/**
 * রিজকো — FCM HTTP v1 ক্লায়েন্ট (§৫.১০)
 *
 * Service Account JSON দিয়ে RS256 JWT → Google OAuth2 access token →
 * https://fcm.googleapis.com/v1/projects/{project}/messages:send
 *
 * নোট: spec অনুযায়ী **Server Key নয়** — v1 API বাধ্যতামূলক (legacy key
 * Google ডিপ্রিকেট করেছে)। firebase-admin প্যাকেজ নেই — লাইটওয়েট raw ইমপ্ল।
 *
 * কনফিগ (যেকোনো একটা):
 *   FCM_SERVICE_ACCOUNT_JSON  = inline JSON বা base64(JSON)   (Vercel)
 *   FCM_SERVICE_ACCOUNT_FILE  = ফাইল পাথ                       (dev: ./secrets/)
 */
import { createSign } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

interface ServiceAccount {
  project_id: string
  private_key: string
  client_email: string
  token_uri?: string
}

let cachedSa: ServiceAccount | null = null
let cachedToken: { token: string; expiresAt: number } | null = null

export function loadServiceAccount(): ServiceAccount | null {
  if (cachedSa) return cachedSa
  try {
    if (process.env.FCM_SERVICE_ACCOUNT_JSON) {
      const raw = process.env.FCM_SERVICE_ACCOUNT_JSON.trim()
      const json = raw.startsWith('{') ? raw : Buffer.from(raw, 'base64').toString('utf8')
      cachedSa = JSON.parse(json) as ServiceAccount
      return cachedSa
    }
    if (process.env.FCM_SERVICE_ACCOUNT_FILE) {
      const p = resolve(process.env.FCM_SERVICE_ACCOUNT_FILE)
      cachedSa = JSON.parse(readFileSync(p, 'utf8')) as ServiceAccount
      return cachedSa
    }
  } catch (e) {
    console.error('[rizqo] FCM service account load failed:', e instanceof Error ? e.message : e)
  }
  return null
}

export function fcmConfigured(): boolean {
  return loadServiceAccount() !== null
}

/** RS256 JWT → OAuth2 access token (ক্যাশসহ — ~1 ঘণ্টা মান্য) */
async function getAccessToken(): Promise<string | null> {
  const sa = loadServiceAccount()
  if (!sa) return null
  if (cachedToken && cachedToken.expiresAt > Date.now() + 60_000) return cachedToken.token

  const header = { alg: 'RS256', typ: 'JWT' }
  const now = Math.floor(Date.now() / 1000)
  const claim = {
    iss: sa.client_email,
    scope: 'https://www.googleapis.com/auth/firebase.messaging',
    aud: sa.token_uri ?? 'https://oauth2.googleapis.com/token',
    iat: now,
    exp: now + 3600,
  }
  const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString('base64url')
  const unsigned = `${b64(header)}.${b64(claim)}`
  const signer = createSign('RSA-SHA256')
  signer.update(unsigned)
  const signature = signer.sign(sa.private_key.replace(/\\n/g, '\n')).toString('base64url')
  const jwt = `${unsigned}.${signature}`

  const res = await fetch(sa.token_uri ?? 'https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion: jwt,
    }),
  })
  if (!res.ok) {
    console.error('[rizqo] FCM token exchange failed:', res.status, (await res.text()).slice(0, 200))
    return null
  }
  const json = (await res.json()) as { access_token: string; expires_in: number }
  cachedToken = { token: json.access_token, expiresAt: Date.now() + json.expires_in * 1000 }
  return cachedToken.token
}

export interface FcmMessage {
  token: string
  title: string
  body: string
  imageUrl?: string
  deepLink?: string
  data?: Record<string, string>
}

/** এক ডিভাইসে পুশ। false = ব্যর্থ (টোকেন মৃত হলে caller ডিঅ্যাক্টিভেট করবে) */
export async function sendFcm(msg: FcmMessage): Promise<{ ok: boolean; tokenDead?: boolean; error?: string }> {
  const sa = loadServiceAccount()
  if (!sa) return { ok: false, error: 'FCM কনফিগ নেই' }
  const token = await getAccessToken()
  if (!token) return { ok: false, error: 'OAuth টোকেন পায়নি' }

  const payload = {
    message: {
      token: msg.token,
      notification: { title: msg.title, body: msg.body, ...(msg.imageUrl ? { image: msg.imageUrl } : {}) },
      data: { ...(msg.data ?? {}), ...(msg.deepLink ? { deepLink: msg.deepLink } : {}) },
      android: { priority: 'HIGH' as const },
    },
  }

  try {
    const res = await fetch(`https://fcm.googleapis.com/v1/projects/${sa.project_id}/messages:send`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(10_000),
    })
    if (res.ok) return { ok: true }
    const text = await res.text()
    const tokenDead = res.status === 404 || text.includes('UNREGISTERED') || text.includes('INVALID_ARGUMENT')
    return { ok: false, tokenDead, error: `${res.status}: ${text.slice(0, 200)}` }
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : 'FCM নেটওয়ার্ক ব্যর্থ' }
  }
}

/** এক ইউজারের সব লাইভ ডিভাইসে পুশ; মৃত টোকেন ডিঅ্যাক্টিভেট */
export async function sendFcmToUser(
  userId: string,
  title: string,
  body: string,
  opts: { imageUrl?: string; deepLink?: string; data?: Record<string, string> } = {},
): Promise<number> {
  let tokens: { id: string; fcmToken: string }[] = []
  try {
    const { prisma } = await import('@/lib/prisma')
    tokens = await prisma.deviceToken.findMany({
      where: { userId, isActive: true },
      select: { id: true, fcmToken: true },
    })
  } catch {
    return 0
  }
  if (!tokens.length) return 0
  let delivered = 0
  for (const t of tokens) {
    const r = await sendFcm({ token: t.fcmToken, title, body, ...opts })
    if (r.ok) delivered++
    if (r.tokenDead) {
      const { prisma } = await import('@/lib/prisma')
      await prisma.deviceToken.update({ where: { id: t.id }, data: { isActive: false } }).catch(() => {})
    }
  }
  return delivered
}
