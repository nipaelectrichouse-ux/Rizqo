/**
 * রিজকো — Auth স্টোর (zustand)
 *
 * অফলাইন-ফার্স্ট সেশন: টোকেন + ইউজার স্ন্যাপশট Dexie meta-তে। অ্যাপ খুললে
 * নেটওয়ার্ক ছাড়াই 'authenticated' — নেট এলে /me দিয়ে রিফ্রেশ। টোকেন না
 * মিললে 401 → লোকাল লগআউট।
 */
import { create } from 'zustand'
import { getDb, setMeta, delMeta, getMeta, getDeviceId, PERSONAL_TABLES } from '@/lib/db'
import { apiFetch, ApiError, OfflineError } from '@/lib/api-client'

export interface PublicUser {
  id: string
  name: string | null
  phone: string
  role: string
  isVerified: boolean
  referralCode: string
  zoneId: string | null
  creditLimit: string
  dueBalance: string
  totalSaved: string
  savingsStreak: number
  pointsBalance: number
  createdAt: string
}

interface LoginPayload {
  phone: string
  password: string
}

interface RegisterPayload {
  name: string
  phone: string
  password: string
  referralCode?: string
}

interface AuthState {
  status: 'loading' | 'guest' | 'authenticated'
  user: PublicUser | null
  error: string | null
  busy: boolean

  /** অ্যাপ শুরুতে — লোকাল সেশন দিয়ে সাথে সাথেই রেডি */
  init: () => Promise<void>
  login: (p: LoginPayload) => Promise<boolean>
  register: (p: RegisterPayload) => Promise<boolean>
  logout: () => Promise<void>
  /** সার্ভার থেকে /me রিফ্রেশ (অনলাইন হলে) */
  refresh: () => Promise<void>
  /** সিঙ্ক 401-এ পড়লে auth স্টোর বলা হয় */
  sessionExpired: () => void
  clearError: () => void
}

function localLogout(): void {
  void (async () => {
    try {
      const db = getDb()
      await delMeta('session_token')
      await delMeta('session_user')
      // স্টোর-সংরক্ষণ: পুরনো ইনস্টলে বাদ-পড়া Dexie স্টোর থাকলে db.table() এর InvalidTable
      // ছুঁড়ত — পুরো ক্লিনআপ মাঝপথে মরত (কার্ট/সেশন লিক)। আছে-শর্তে মুছি।
      for (const t of PERSONAL_TABLES) {
        if (!db.tables.some((x) => x.name === t)) continue
        await db.table(t).clear()
      }
      await db.meta.delete('last_pull_cursor')
      // কার্ট ডিভাইস-লোকাল (PERSONAL_TABLES-এ নেই) — কিন্তু লগআউটে না-মুছলে
      // শেয়ার্ড-ডিভাইসে পরের ইউজার আগের ইউজারের কার্ট দেখে/অর্ডার করে
      await db.cart.clear()
      const { useCartStore } = await import('@/stores/cart')
      useCartStore.setState({ items: [], loaded: false })
    } catch {
      /* ক্লিনআপ আংশিক হলেও সেশন-স্টেট গেস্ট হবে — পরের লগইনে আবার চেষ্টা */
    }
  })()
}

export const useAuthStore = create<AuthState>()((set, get) => ({
  status: 'loading',
  user: null,
  error: null,
  busy: false,

  init: async () => {
    try {
      const [token, user] = await Promise.all([
        getMeta<string>('session_token'),
        getMeta<PublicUser>('session_user'),
      ])
      if (token && user) {
        set({ status: 'authenticated', user })
        void get().refresh()
      } else {
        set({ status: 'guest' })
      }
    } catch {
      set({ status: 'guest' })
    }
  },

  login: async ({ phone, password }) => {
    set({ busy: true, error: null })
    try {
      const deviceId = await getDeviceId()
      const res = await apiFetch<{ ok: true; token: string; expiresAt: string; deviceId: string; user: PublicUser }>(
        '/api/auth/login',
        { auth: false, body: { phone, password, deviceId, platform: 'WEB' } },
      )
      await Promise.all([
        setMeta('session_token', res.token),
        setMeta('session_user', res.user),
        setMeta('device_id', res.deviceId),
      ])
      set({ status: 'authenticated', user: res.user, busy: false })
      const { scheduleSync } = await import('@/lib/sync/client')
      scheduleSync(0)
      return true
    } catch (e) {
      set({ error: msg(e), busy: false })
      return false
    }
  },

  register: async ({ name, phone, password, referralCode }) => {
    set({ busy: true, error: null })
    try {
      const deviceId = await getDeviceId()
      const res = await apiFetch<{ ok: true; token: string; deviceId: string; user: PublicUser }>(
        '/api/auth/register',
        { auth: false, body: { name, phone, password, referralCode, deviceId, platform: 'WEB', deviceName: 'ওয়েব ব্রাউজার' } },
      )
      await Promise.all([
        setMeta('session_token', res.token),
        setMeta('session_user', res.user),
        setMeta('device_id', res.deviceId),
      ])
      set({ status: 'authenticated', user: res.user, busy: false })
      const { scheduleSync } = await import('@/lib/sync/client')
      scheduleSync(0)
      return true
    } catch (e) {
      set({ error: msg(e), busy: false })
      return false
    }
  },

  logout: async () => {
    // সার্ভার লগআউট ব্যর্থ হলেও লোকাল সেশন শেষ করা হবে
    try {
      await apiFetch('/api/auth/logout', { method: 'POST', timeoutMs: 6000 })
    } catch {
      /* অফলাইন — ঠিক আছে */
    }
    localLogout()
    set({ status: 'guest', user: null, error: null })
  },

  refresh: async () => {
    try {
      const res = await apiFetch<{ ok: true; user: PublicUser }>('/api/auth/me')
      set({ user: res.user, status: 'authenticated' })
      await setMeta('session_user', res.user)
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) get().sessionExpired()
      // অফলাইন হলে লোকাল স্ন্যাপশটই চলবে — সাইলেন্ট
    }
  },

  sessionExpired: () => {
    if (get().status === 'guest') return
    localLogout()
    set({ status: 'guest', user: null, error: 'সেশন শেষ — আবার লগইন করুন' })
  },

  clearError: () => set({ error: null }),
}))

function msg(e: unknown): string {
  if (e instanceof ApiError) return e.message
  if (e instanceof OfflineError) return e.message
  return 'অপ্রত্যাশিত সমস্যা — আবার চেষ্টা করুন'
}
