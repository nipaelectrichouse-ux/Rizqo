/**
 * রিজকো — উইশলিস্ট স্টোর (zustand)
 * অনলাইন REST (/api/wishlist) — অফলাইনে টগল বন্ধ (সিঙ্ক-বহির্ভূত ফিচার)।
 */
import { create } from 'zustand'
import { apiFetch } from '@/lib/api-client'

interface WishlistState {
  ids: Set<string>
  loaded: boolean
  busy: boolean
  load: () => Promise<void>
  toggle: (productId: string) => Promise<boolean> // true = এখন লিস্টে আছে
  has: (productId: string) => boolean
  reset: () => void
}

export const useWishlistStore = create<WishlistState>()((set, get) => ({
  ids: new Set<string>(),
  loaded: false,
  busy: false,

  load: async () => {
    if (get().busy) return
    set({ busy: true })
    try {
      const res = await apiFetch<{ items?: { id: string }[] }>('/api/wishlist', { auth: true, timeoutMs: 8000 })
      set({ ids: new Set((res.items ?? []).map((i) => i.id)), loaded: true, busy: false })
    } catch {
      set({ busy: false })
    }
  },

  toggle: async (productId) => {
    const had = get().ids.has(productId)
    // optimistic
    const next = new Set(get().ids)
    if (had) next.delete(productId)
    else next.add(productId)
    set({ ids: next })
    try {
      const res = await apiFetch<{ active: boolean }>('/api/wishlist', {
        auth: true,
        body: { productId },
        timeoutMs: 8000,
      })
      return res.active
    } catch {
      // rollback
      const back = new Set(get().ids)
      if (had) back.add(productId)
      else back.delete(productId)
      set({ ids: back })
      throw new Error('উইশলিস্ট আপডেট ব্যর্থ — নেট চেক করুন')
    }
  },

  has: (productId) => get().ids.has(productId),
  reset: () => set({ ids: new Set(), loaded: false }),
}))
