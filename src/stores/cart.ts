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
    // ডিডুপ শর্ত — productId + variantId দুটোই (আগে শুধু variantId ছিল:
    // ভ্যারিয়েন্ট-বিহীন সব পণ্য variantId='' — অন্য পণ্য যোগ করলে
    // আগের পণ্যের পরিমাণ বেড়ে যেত, নতুন পণ্য হারিয়ে যেত!)
    const existing = get().items.find((i) => i.productId === item.productId && i.variantId === item.variantId)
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

export function cartTotals(items: CartItem[]): { subtotal: number; savings: number; count: number } {
  const subtotal = items.reduce((s, i) => s + i.unitPrice * i.quantity, 0)
  const savings = items.reduce((s, i) => s + Math.max(0, (i.retailPrice - i.unitPrice) * i.quantity), 0)
  const count = items.reduce((s, i) => s + i.quantity, 0)
  return { subtotal, savings, count }
}
