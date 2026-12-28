/**
 * রিজকো — Sync স্টোর (zustand) — ইঞ্জিনের লাইভ স্টেট (হেডার ব্যাজ/কনসোল)
 */
import { create } from 'zustand'
import { setSyncNotifier } from '@/lib/sync/client'
import { useAuthStore } from '@/stores/auth'

interface SyncState {
  status: 'idle' | 'syncing' | 'error' | 'offline'
  lastSyncAt: string | null
  pendingCount: number
  error: string | null
  /** স্থায়ীভাবে ব্যর্থ (dead letter) মিউটেশন — retryOutbox() দিয়ে পুনরুদ্ধার */
  deadCount: number

  setPending: (n: number) => void
  reset: () => void
}

export const useSyncStore = create<SyncState>()((set) => ({
  status: 'idle',
  lastSyncAt: null,
  pendingCount: 0,
  error: null,
  deadCount: 0,

  setPending: (n) => set({ pendingCount: n }),
  reset: () => set({ status: 'idle', lastSyncAt: null, pendingCount: 0, error: null, deadCount: 0 }),
}))

// ইঞ্জিন → স্টোর পালস
setSyncNotifier((patch) => {
  useSyncStore.setState(patch)
  // 401 — সেশন শেষ: লগইন-স্টেটও শেষ করা হয়, নইলে প্রতি ৮ সেকেন্ডে লাল ব্যাজ ঘুরতেই থাকে (A7)
  if (patch.status === 'error' && patch.error?.includes('সেশন শেষ')) {
    useAuthStore.getState().sessionExpired()
  }
})
