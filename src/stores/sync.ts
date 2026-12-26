/**
 * রিজকো — Sync স্টোর (zustand) — ইঞ্জিনের লাইভ স্টেট (হেডার ব্যাজ/কনসোল)
 */
import { create } from 'zustand'
import { setSyncNotifier } from '@/lib/sync/client'

interface SyncState {
  status: 'idle' | 'syncing' | 'error' | 'offline'
  lastSyncAt: string | null
  pendingCount: number
  error: string | null

  setPending: (n: number) => void
  reset: () => void
}

export const useSyncStore = create<SyncState>()((set) => ({
  status: 'idle',
  lastSyncAt: null,
  pendingCount: 0,
  error: null,

  setPending: (n) => set({ pendingCount: n }),
  reset: () => set({ status: 'idle', lastSyncAt: null, pendingCount: 0, error: null }),
}))

// ইঞ্জিন → স্টোর পালস
setSyncNotifier((patch) => {
  useSyncStore.setState(patch)
})
