/**
 * রিজকো — API ক্লায়েন্ট (ব্রাউজার সাইড)
 *
 * নিয়ম:
 *  - সব কল relative URL (/api/…) — প্রিভিউ গেটওয়ে ও Vercel দুটোতেই চলে
 *  - Bearer টোকেন Dexie meta থেকে (অফলাইনেও সেশন মনে থাকে)
 *  - নেটওয়ার্ক ব্যর্থ = OfflineError — sync engine এটা দেখে আউটবক্স ধরে রাখে
 *  - { ok: false, error } শেপ = ApiError — UI বাংলা মেসেজ দেখায়
 */
import { getDb } from './db'

export class ApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
    public details?: unknown,
  ) {
    super(message)
    this.name = 'ApiError'
  }
}

export class OfflineError extends Error {
  constructor(message = 'নেটওয়ার্ক নেই — অফলাইনে কাজ চলছে') {
    super(message)
    this.name = 'OfflineError'
  }
}

interface ApiShape {
  ok?: boolean
  error?: { code: string; message: string; details?: unknown }
  [key: string]: unknown
}

export interface ApiOptions {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE'
  body?: unknown
  timeoutMs?: number
  /** false হলে Bearer টোকেন যোগ হয় না (login/register/reset) */
  auth?: boolean
}

export async function apiFetch<T extends ApiShape = ApiShape>(
  path: string,
  opts: ApiOptions = {},
): Promise<T> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), opts.timeoutMs ?? 20_000)

  let token: string | undefined
  if (opts.auth !== false) {
    try {
      token = (await getDb().meta.get('session_token'))?.value as string | undefined
    } catch {
      token = undefined
    }
  }

  try {
    const res = await fetch(path, {
      method: opts.method ?? (opts.body !== undefined ? 'POST' : 'GET'),
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
      signal: controller.signal,
    })

    const json = (await res.json().catch(() => null)) as ApiShape | null
    if (!json) throw new OfflineError('সার্ভার থেকে অপ্রত্যাশিত উত্তর')
    if (json.ok === false) {
      throw new ApiError(
        res.status,
        json.error?.code ?? 'UNKNOWN',
        json.error?.message ?? 'অজানা সমস্যা হয়েছে',
        json.error?.details,
      )
    }
    return json as T
  } catch (e) {
    if (e instanceof ApiError) throw e
    if (e instanceof Error && e.name === 'AbortError') {
      throw new OfflineError('সার্ভার জবাব দিচ্ছে না (টাইমআউট)')
    }
    throw new OfflineError()
  } finally {
    clearTimeout(timer)
  }
}
