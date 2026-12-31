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
    if (get().loaded) return // আগে প্রতি render-চক্রে Dexie পড়ত — অসীম লুপ (cart/page-এর useEffect-এ পুরো state অবজেক্ট ডিপ ছিল)
    try {
      const rows = await getDb().cart.toArray()
      set({ items: rows as unknown as CartItem[], loaded: true })
    } catch {
      set({ loaded: true })
    }
  },

  add: async (item) => {
    const db = getDb()
    // অ্যাটমিক add — Dexie ট্রানজেকশনের ভেতরে ডিডুপ-খোঁজা + লেখা। আগে স্টোর-স্ন্যাপশট
    // থেকে খুঁজত — দুটো দ্রুত ট্যাপ দুটো লাইন বানাত (badge ৯ বনাম পেজ ৩ আইটেমের কারণ)।
    // ডিডুপ শর্ত — productId + variantId + ফর্ম (টাকা/টোকেন) তিনটাই:
    // একই পণ্যের অরিজিনাল(টাকা) ও ক্লোন(টোকেন) লাইন কার্টে পাশাপাশি থাকতে পারে।
    await db.transaction('rw', db.cart, async () => {
      const all = (await db.cart.toArray()) as unknown as CartItem[]
      const existing = all.find((i) => i.productId === item.productId && i.variantId === item.variantId && Boolean(i.tokenOnly) === Boolean(item.tokenOnly))
      if (existing) {
        // মার্জে সর্বশেষ দাম/ডিল-ফ্ল্যাগ রাখা হয় — আগের স্টেল দামে লাইন জমে যেত
        await db.cart.put({ ...existing, quantity: Math.min(999, existing.quantity + item.quantity), unitPrice: item.unitPrice, retailPrice: item.retailPrice, dealFreeDelivery: item.dealFreeDelivery })
      } else {
        await db.cart.put({ id: newId(), addedAt: Date.now(), ...item })
      }
    })
    const rows = (await db.cart.toArray()) as unknown as CartItem[]
    set({ items: rows })
    void enqueueIntent('ADD_TO_CART', item.productId, { unitName: item.unitName, quantity: item.quantity })
  },

  setQty: async (id, qty) => {
    const db = getDb()
    if (qty <= 0) return get().remove(id)
    const q2 = Math.min(999, Math.max(1, Math.trunc(qty))) // সার্ভার ১-৯৯৯ নেয় — এখানেও ক্ল্যাম্প
    const items = get().items.map((i) => (i.id === id ? { ...i, quantity: q2 } : i))
    const row = items.find((i) => i.id === id)
    if (!row) return
    await db.cart.put(row)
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
