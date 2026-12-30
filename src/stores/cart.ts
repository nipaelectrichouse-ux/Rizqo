/**
 * রিজকো — কার্ট স্টোর (zustand + Dexie পার্সিস্টেন্স)
 * কার্ট পুরোপুরি লোকাল — অফলাইনেও কাজ করে; চেকআউটে অর্ডার আউটবক্সে যায়।
 */
import { create } from 'zustand'
import { getDb } from '@/lib/db'
import { newId } from '@/lib/id'
import { enqueueIntent } from '@/lib/sync/intent'

export interface CartItem {
  id: string
  productId: string
  variantId: string
  productTitle: string
  unitName: string
  unitPrice: number
  retailPrice: number
  quantity: number
  /** ক্লোন-ফর্ম লাইন — এই লাইনটা টোকেনে কাটা হবে (টোকেন-ডিলের রুপ ২);
   *  unitPrice = টাকা-মূল্য (সার্ভার rate দিয়ে টোকেনে রূপান্তর করে) */
  tokenOnly?: boolean
  /** চালু ডিল এই পণ্যে ফ্রি-ডেলিভারি দেয় — চেকআউট প্রিভিউতে ডেলিভারি-চার্জ ০ দেখায় */
  dealFreeDelivery?: boolean
}

interface CartState {
  items: CartItem[]
  loaded: boolean
  load: () => Promise<void>
  add: (item: Omit<CartItem, 'id'>) => Promise<void>
  setQty: (id: string, qty: number) => Promise<void>
  remove: (id: string) => Promise<void>
  clear: () => Promise<void>
}

export const useCartStore = create<CartState>()((set, get) => ({
  items: [],
  loaded: false,

  load: async () => {
    try {
      const rows = await getDb().cart.toArray()
      set({ items: rows as unknown as CartItem[], loaded: true })
    } catch {
      set({ loaded: true })
    }
  },

  add: async (item) => {
    const db = getDb()
    // ডিডুপ শর্ত — productId + variantId + ফর্ম (টাকা/টোকেন) তিনটাই:
    // একই পণ্যের অরিজিনাল(টাকা) ও ক্লোন(টোকেন) লাইন কার্টে পাশাপাশি থাকতে পারে —
    // ফর্ম না-মিলালে দ্বিতীয় ফর্মটা প্রথমটার পরিমাণ বাড়িয়ে দিত (ফর্ম হারিয়ে যেত)
    const existing = get().items.find((i) => i.productId === item.productId && i.variantId === item.variantId && Boolean(i.tokenOnly) === Boolean(item.tokenOnly))
    if (existing) {
      await get().setQty(existing.id, existing.quantity + item.quantity)
      return
    }
    const row: CartItem = { id: newId(), ...item }
    await db.cart.put(row as never)
    set({ items: [...get().items, row] })
    void enqueueIntent('ADD_TO_CART', item.productId, { unitName: item.unitName, quantity: item.quantity })
  },

  setQty: async (id, qty) => {
    const db = getDb()
    if (qty <= 0) return get().remove(id)
    const items = get().items.map((i) => (i.id === id ? { ...i, quantity: qty } : i))
    await db.cart.put(items.find((i) => i.id === id) as never)
    set({ items })
  },

  remove: async (id) => {
    const db = getDb()
    await db.cart.delete(id)
    set({ items: get().items.filter((i) => i.id !== id) })
  },

  clear: async () => {
    const db = getDb()
    await db.cart.clear()
    set({ items: [] })
  },
}))

export interface CartTotals {
  /** টাকায় সাবটোটাল — টোকেন-অনলি পণ্য বাদ (ওগুলোর জন্য টাকা নেওয়া হয় না) */
  subtotal: number
  /** টোকেন-অনলি পণ্যের টাকা-মূল্য (unitPrice টাকায়) — UI রেট (pointsPerTaka) দিয়ে টোকেনে রূপান্তর করে */
  tokenSubtotal: number
  /** বাজার-দাম বনাম কেনা-দাম সাশ্রয় — টোকেন-অনলি আইটেমও ধরা হয় */
  savings: number
  count: number
}

export function cartTotals(items: CartItem[]): CartTotals {
  const subtotal = items.reduce((s, i) => (i.tokenOnly ? s : s + i.unitPrice * i.quantity), 0)
  const tokenSubtotal = items.reduce((s, i) => (i.tokenOnly ? s + i.unitPrice * i.quantity : s), 0)
  const savings = items.reduce((s, i) => s + Math.max(0, (i.retailPrice - i.unitPrice) * i.quantity), 0)
  const count = items.reduce((s, i) => s + i.quantity, 0)
  return { subtotal, tokenSubtotal, savings, count }
}
