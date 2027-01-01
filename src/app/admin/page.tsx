'use client'

/**
 * রিজকো — অ্যাডমিন ERP (§৭): অর্ডার ম্যানেজমেন্ট, প্রোডাক্ট/দাম (ইতিহাসসহ), চাহিদা কিউ,
 * পুশ কম্পোজার, প্রশ্ন-উত্তর/রিভিউ মডারেশন, অডিট লগ। ফোন মাস্কড (017***678) —
 * রিভিল POST /api/admin/reveal-phone, প্রতিবার AuditLog('PHONE_REVEAL') হয়।
 * (বাকি খাতা সিস্টেম বাদ — পেমেন্ট শুধু COD/ওয়ালেট।)
 */
import { useCallback, useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useAuthStore } from '@/stores/auth'
import { apiFetch, ApiError } from '@/lib/api-client'
import { SyncBadge } from '@/components/sync-badge'
import { startSyncLoop } from '@/lib/sync/client'
import { useLiveSync } from '@/lib/realtime'
import { MapPicker } from '@/components/shop/MapPicker'
import { PinMap } from '@/components/shop/PinMap'
import { payBn, roleBn, deliveryGroupBn, bannerPositionBn, bnNum, STATUS_BN, STATUS_CLS, statusGroup } from '@/lib/format'
import { SalesChart } from '@/app/admin/SalesChart'
import { SectionBuilder } from '@/app/admin/SectionBuilder'
import type { GrowthConfig } from '@/lib/growth'
import type { HomeSection } from '@/lib/home-sections'

/** Uint8Array → base64 — চাংক-করে কনভার্ট (spread দিলে বড় ছবিতে কলস্ট্যাক ওভারফ্লো) */
function bytesToBase64(bytes: Uint8Array): string {
  let bin = ''
  const CHUNK = 0x8000
  for (let i = 0; i < bytes.length; i += CHUNK) {
    bin += String.fromCharCode(...bytes.subarray(i, i + CHUNK))
  }
  return btoa(bin)
}

/** ক্লায়েন্ট-সাইড কম্প্রেশন — বড় ছবি ক্যানভাসে 1600px-এ ছোট করে JPEG base64.
 *  Vercel serverless-এ ৪.৫MB বডি-লিমিট — কম্প্রেশন ছাড়া ≳৩.৩MB ফোন-ছবিতে
 *  আপলোড সাইলেন্টলি ফেল করত (ডেভে চলত, প্রোডাকশনে হত না)। সাথে ImgBB-ও দ্রুত হয়। */
const MAX_IMG_DIM = 1600
async function compressImage(file: File): Promise<string> {
  try {
    const bitmap = await createImageBitmap(file)
    const scale = Math.min(1, MAX_IMG_DIM / Math.max(bitmap.width, bitmap.height))
    const w = Math.max(1, Math.round(bitmap.width * scale))
    const h = Math.max(1, Math.round(bitmap.height * scale))
    const canvas = document.createElement('canvas')
    canvas.width = w
    canvas.height = h
    const ctx = canvas.getContext('2d')
    if (!ctx) throw new Error('canvas নেই')
    ctx.drawImage(bitmap, 0, 0, w, h)
    bitmap.close()
    const dataUrl = canvas.toDataURL('image/jpeg', 0.82)
    const b64 = dataUrl.slice(dataUrl.indexOf(',') + 1)
    if (b64.length > 100) return b64
    throw new Error('খালি ক্যানভাস')
  } catch {
    // কম্প্রেশন সম্ভব নয় (ওয়েবভিউ/অসমর্থিত ফরম্যাট) — আগের raw-ফাইল আচরণ
    const buf = await file.arrayBuffer()
    return bytesToBase64(new Uint8Array(buf))
  }
}

const NEXT_STEPS: Record<string, { status: string; label: string }[]> = {
  PENDING: [{ status: 'CONFIRMED', label: 'নিশ্চিত করুন' }, { status: 'CANCELLED', label: 'বাতিল' }],
  CONFIRMED: [{ status: 'PACKING', label: 'প্যাকিং শুরু' }, { status: 'CANCELLED', label: 'বাতিল' }],
  PACKING: [{ status: 'READY', label: 'প্রস্তুত' }, { status: 'CANCELLED', label: 'বাতিল' }],
  READY: [{ status: 'ASSIGNED', label: 'রাইডার দিন' }, { status: 'CANCELLED', label: 'বাতিল' }],
  ASSIGNED: [{ status: 'CANCELLED', label: 'বাতিল' }],
  PICKED_UP: [],
  ON_THE_WAY: [{ status: 'CANCELLED', label: 'বাতিল' }],
  FAILED: [{ status: 'ASSIGNED', label: 'আবার রাইডার দিন' }, { status: 'RETURNED', label: 'স্টকে ফেরত' }, { status: 'CANCELLED', label: 'বাতিল' }],
  DELIVERED: [{ status: 'RETURNED', label: 'রিটার্ন' }],
  CANCELLED: [], RETURNED: [],
}

/** ছবি ম্যানেজার — মাল্টি-ফটো + যেকোনো ছবি ফিচার্ড (প্রথম ঘরে এনে) */
function ImageManager({ images, onChange }: { images: string[]; onChange: (imgs: string[]) => void }) {
  const setFeatured = (idx: number): void => {
    if (idx === 0) return
    const next = [...images]
    const [pick] = next.splice(idx, 1)
    onChange([pick, ...next])
  }
  const move = (idx: number, dir: -1 | 1): void => {
    const j = idx + dir
    if (j < 0 || j >= images.length) return
    const next = [...images]
    ;[next[idx], next[j]] = [next[j], next[idx]]
    onChange(next)
  }
  const remove = (idx: number): void => {
    onChange(images.filter((_, i) => i !== idx))
  }
  if (images.length === 0) return null
  return (
    <div className="mt-2 flex flex-wrap gap-2">
      {images.map((url, i) => (
        <div key={`${url}-${i}`} className={`relative rounded-lg border-2 p-0.5 ${i === 0 ? 'border-teal-500 bg-teal-50' : 'border-neutral-200'}`}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={url} alt={`ছবি ${i + 1}`} className="h-16 w-16 rounded-md object-cover" />
          {i === 0 ? (
            <span className="absolute -top-2 left-0 rounded-full bg-teal-600 px-1.5 py-0.5 text-[10px] font-bold text-white">★ ফিচার্ড</span>
          ) : (
            <button onClick={() => setFeatured(i)} title="এটাকে ফিচার্ড ছবি করুন"
              className="absolute -right-1.5 -top-1.5 flex h-8 w-8 items-center justify-center rounded-full bg-amber-400 text-[11px] text-white shadow"
              aria-label="ফিচার্ড করুন">★</button>
          )}
          <div className="mt-0.5 flex items-center justify-center gap-0.5 pb-0.5">
            <button onClick={() => move(i, -1)} disabled={i === 0} className="flex min-h-8 min-w-8 justify-center px-1 text-[11px] text-neutral-500 disabled:opacity-30" aria-label="আগে সরান">◀</button>
            <button onClick={() => remove(i)} className="flex min-h-8 min-w-8 justify-center px-1 text-[11px] text-red-500" aria-label="ছবি সরান">✕</button>
            <button onClick={() => move(i, 1)} disabled={i === images.length - 1} className="flex min-h-8 min-w-8 justify-center px-1 text-[11px] text-neutral-500 disabled:opacity-30" aria-label="পরে সরান">▶</button>
          </div>
        </div>
      ))}
    </div>
  )
}

interface AdminOrder {
  id: string; orderNo: string; status: string; total: string; savingsAmount: string; paymentMethod: string
  customerId: string; riderId: string | null; updatedAt?: string
  otpAttempts?: number
  statusNote?: string | null // FAILED/RETURNED কারণ — লিস্টে সরাসরি দেখায়
  customer?: { name?: string; phone?: string }
  rider?: { name?: string; phone?: string } | null
  location?: { label?: string; address?: string; lat?: number; lng?: number; receiverName?: string; receiverPhone?: string; landmarkNote?: string } | null
  // অর্ডারের সময়ের ঠিকানা-স্ন্যাপশট — সেভ-করা লোকেশন মুছলেও এগুলো থাকে
  shippingAddress?: string | null
  shippingLat?: number | null
  shippingLng?: number | null
  items?: { productNameSnapshot?: string; quantity?: number; unitName?: string; lineTotal?: string }[]
}

/** অর্ডারের ঠিকানা/পিন — লোকেশন মুছে গেলে স্ন্যাপশট ফলব্যাক */
function orderAddr(o: AdminOrder): { address: string | null; lat: number | null; lng: number | null } {
  return {
    address: o.location?.address ?? o.shippingAddress ?? null,
    lat: (o.location?.lat ?? o.shippingLat ?? null) as number | null,
    lng: (o.location?.lng ?? o.shippingLng ?? null) as number | null,
  }
}

/** ISO → datetime-local ইনপুট-ভ্যালু (YYYY-MM-DDTHH:mm) — ফ্ল্যাশ-সেল কাউন্টডাউন সেটার */
function toLocalInput(iso: string): string {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ''
  const pad = (n: number): string => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`
}
interface AdminProduct {
  id: string; title: string; currentPrice: string; retailPrice: string; floorPrice: string | null; ceilingPrice: string | null; isActive: boolean
  stockQty?: number // ভ্যারিয়েন্ট-বিহীন পণ্যের প্রোডাক্ট-লেভেল স্টক
  imagesJson?: unknown
  category?: { name?: string }
  // পূর্ণ-এডিট মোডাল + ডিল পিকার — GET /api/admin/products থেকে আসে
  categoryId?: string
  brand?: string | null
  description?: string | null
  tokenOnly?: boolean
  soldCount?: number // 'X বিক্রি' বেসলাইন — এডিট-মোডালে অ্যাডমিন বদলাতে পারে
  variants: { id: string; sku: string; unitName: string; price: string; stockQty: number }[]
}

interface AdminReviewRow {
  id: string; rating: number; title: string | null; comment: string | null
  imagesJson?: unknown
  isVerifiedPurchase: boolean; isActive: boolean; createdAt: string
  product: { id: string; title: string; slug: string }
  user: { name: string | null; phone: string }
}
interface AdminQuestionRow {
  id: string; question: string; isActive: boolean; createdAt: string
  product: { id: string; title: string; slug: string }
  user: { name: string | null; phone: string }
  answers: { id: string; answer: string; createdAt: string; user: { name: string | null; role: string } }[]
}
interface AuditRow {
  id: string; action: string; entityType?: string | null; entityId?: string | null; ip?: string | null; createdAt: string
  metaJson?: Record<string, unknown> | null
  actor?: { name?: string; role?: string } | null
}
interface PriceHistEntry { id: string; previousPrice?: string | null; price: string; reason?: string | null; changedAt: string }
interface CategoryRow { id: string; name: string; slug: string; deliveryGroup: string; sortOrder: number; isActive: boolean; productCount?: number }
interface ZoneRow { id: string; name: string; district?: string | null; upazila?: string | null; lat?: number | null; lng?: number | null; radiusKm?: number | null; deliveryCharge: string; minOrder: string; freeDeliveryThreshold: string; isActive: boolean; customerCount?: number }
interface UserRow { id: string; name: string; phone: string; role: string; isActive: boolean; isVerified: boolean; isBlocked: boolean; blockedReason?: string | null; referralCode?: string; creditLimit: string; dueBalance: string; totalSaved: string; pointsBalance?: number; createdAt: string }
interface CouponRow { id: string; code: string; description?: string | null; type: string; value: string; minOrder: string; maxDiscount?: string | null; endsAt?: string | null; usageLimit?: number | null; usedCount: number; perUserLimit: number; isActive: boolean; createdAt: string }
interface BannerRow { id: string; title: string; image: string; deepLink?: string | null; position: string; sortOrder: number; isActive: boolean }
/** ফ্ল্যাশ ডিল — /api/admin/deals (Decimal ঘরগুলো JSON-এ string হয়ে আসে — Number() করে দেখাতে হয়) */
interface DealRow {
  id: string; title: string; subtitle: string | null; note: string | null; gift: string | null; message: string | null
  discountType: 'PERCENT' | 'FLAT'; discountValue: string | number
  freeDelivery: boolean; tokenOnly: boolean
  startsAt: string | null; endsAt: string | null; isActive: boolean
  createdAt: string; updatedAt: string
  items: { id: string; productId: string; product?: { id: string; title: string; currentPrice: string; retailPrice: string; imagesJson: unknown; isActive: boolean } | null }[]
}
interface ReportData {
  [key: string]: unknown
  ordersToday: number; orders7d: number; orders30d: number; revenue30d: string; customers: number; riders: number
  pendingOrders: number; activeProducts: number; couponDiscount30d: string
  topProducts: { name: string; qty: number; amount: number }[]
  lowStock: { sku: string; unitName: string; stockQty: number; lowStockThreshold: number; product: { title: string } }[]
  dailySales: { date: string; revenue: number; orders: number }[]
  chartRange?: number; chartRevenue?: number; chartOrders?: number
}

const taka = (n: unknown): string => `৳${Number(n ?? 0).toLocaleString('bn-BD')}`
const bnTime = (iso: unknown): string => {
  const t = Date.parse(String(iso ?? ''))
  return Number.isNaN(t) ? '' : new Date(t).toLocaleString('bn-BD', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })
}

/** imagesJson (JSON-string বা অ্যারে) থেকে প্রথম http-ছবি — ডিফেনসিভ পার্স (ডিল/পিকার থাম্বনেইল) */
/** রিভিউ-ছবি পার্স — imagesJson JSON-স্ট্রিং বা array দুটোতেই চলে (ImgBB URL) */
function reviewImages(raw: unknown): string[] {
  try {
    const arr: unknown = typeof raw === 'string' ? JSON.parse(raw) : raw
    return Array.isArray(arr) ? arr.filter((u): u is string => typeof u === 'string' && /^https:\/\//.test(u)) : []
  } catch {
    return []
  }
}

function firstImg(imagesJson: unknown): string {
  try {
    const arr = typeof imagesJson === 'string' ? (JSON.parse(imagesJson) as unknown) : imagesJson
    if (Array.isArray(arr)) return arr.map(String).find((u) => /^https?:\/\//.test(u)) ?? ''
  } catch { /* ভাঙা JSON — ফলব্যাক */ }
  return ''
}

const btn = 'rounded-lg bg-teal-600 px-3 py-2 text-xs font-semibold text-white hover:bg-teal-700 disabled:opacity-40 md:py-1.5'
const btn2 = 'rounded-lg border border-neutral-300 px-3 py-2 text-xs font-medium hover:bg-neutral-100 md:py-1.5'
// text-base মোবাইলে — iOS অটো-জুম এড়াতে (অ্যাডমিন প্যানেলও ফোনে চলে)
const input = 'rounded-lg border border-neutral-300 px-2.5 py-1.5 text-base sm:text-sm'

export default function AdminPanel() {
  const router = useRouter()
  const { status: authStatus, user, logout, init } = useAuthStore()
  const [tab, setTab] = useState<'orders' | 'products' | 'deals' | 'sections' | 'reviews' | 'demand' | 'push' | 'audit' | 'reports' | 'categories' | 'users' | 'zones' | 'coupons' | 'banners' | 'growth'>('orders')
  const [orders, setOrders] = useState<AdminOrder[]>([])
  // অর্ডার-লিস্ট ফিল্টার — স্ট্যাটাস-গ্রুপ চিপ থেকে (সব/নতুন/প্রক্রিয়াধীন/সম্পন্ন/ব্যর্থ)
  const [orderGroup, setOrderGroup] = useState<'all' | 'new' | 'processing' | 'done' | 'bad'>('all')
  const [riders, setRiders] = useState<{ id: string; name: string; phone: string }[]>([])
  const [products, setProducts] = useState<AdminProduct[]>([])
  const [demands, setDemands] = useState<Record<string, unknown>[]>([])
  const [auditLogs, setAuditLogs] = useState<AuditRow[]>([])
  const [assigning, setAssigning] = useState<string | null>(null)
  const [riderPick, setRiderPick] = useState('')
  const [msg, setMsg] = useState<string | null>(null)
  const [priceEdit, setPriceEdit] = useState<{ id: string; value: string } | null>(null)
  const [stockEdit, setStockEdit] = useState<{ id: string; value: string } | null>(null)
  const [pushForm, setPushForm] = useState({ title: '', body: '', priority: 'NORMAL', userIds: '' })
  const [busy, setBusy] = useState(false)
  const [revealed, setRevealed] = useState<Record<string, { customerPhone: string; receiverPhone: string | null }>>({})
  const [histModal, setHistModal] = useState<{ title: string; entries: PriceHistEntry[] } | null>(null)
  const [editImg, setEditImg] = useState<{ id: string; title: string; images: string[] } | null>(null)
  const imgFileRef = useRef<HTMLInputElement | null>(null)
  const [report, setReport] = useState<ReportData | null>(null)
  const [cats, setCats] = useState<CategoryRow[]>([])
  const [zones, setZones] = useState<ZoneRow[]>([])
  const [users, setUsers] = useState<UserRow[]>([])
  const [userSearch, setUserSearch] = useState('')
  const [userRole, setUserRole] = useState('')
  const [coupons, setCoupons] = useState<CouponRow[]>([])
  const [banners, setBanners] = useState<BannerRow[]>([])
  const [adminReviews, setAdminReviews] = useState<AdminReviewRow[]>([])
  const [adminQuestions, setAdminQuestions] = useState<AdminQuestionRow[]>([])
  // ইনলাইন উত্তর-ড্রাফ্ট (প্রশ্ন-প্রতি)
  const [answerDrafts, setAnswerDrafts] = useState<Record<string, string>>({})
  const [showProdForm, setShowProdForm] = useState(false)
  // প্রোডাক্ট পূর্ণ-এডিট মোডাল — দাম+ফ্লোর+সিলিং একসাথে এক PATCH-এ যায় (সার্ভার সামঞ্জস্য যাচাই করে)
  const [editProd, setEditProd] = useState<AdminProduct | null>(null)
  const [editProdForm, setEditProdForm] = useState({ title: '', brand: '', categoryId: '', retailPrice: '', currentPrice: '', floorPrice: '', ceilingPrice: '', description: '', soldCount: '' })
  // ফ্ল্যাশ ডিল — ক্যাম্পেইন বিল্ডার
  const [deals, setDeals] = useState<DealRow[]>([])
  const [showDealForm, setShowDealForm] = useState(false)
  const [editingDealId, setEditingDealId] = useState<string | null>(null)
  const [dealSearch, setDealSearch] = useState('')
  const [dealCat, setDealCat] = useState('')
  const [dealForm, setDealForm] = useState({ title: '', subtitle: '', note: '', gift: '', message: '', discountType: 'PERCENT', discountValue: '', freeDelivery: false, tokenOnly: false, startsAt: '', endsAt: '', isActive: true, selectedIds: [] as string[] })
  const [dealLoadErr, setDealLoadErr] = useState<string | null>(null)
  // ডিল-ফর্মের নিজস্ব ইনলাইন মেসেজ — গ্লোবাল টোস্ট পেজের উপরে থাকে, মোবাইলে ফর্মের ভিতরে
  // থাকা অবস্থায় দেখা যায় না (ব্যবহারকারী 'ডিল তৈরি হচ্ছে না' ভাবে) — তাই ফর্মের ভিতরেই দেখাই
  const [dealMsg, setDealMsg] = useState<{ ok: boolean; text: string } | null>(null)
  const [catForm, setCatForm] = useState({ name: '', slug: '', deliveryGroup: 'REGULAR', sortOrder: '0' })
  const [zoneForm, setZoneForm] = useState({ name: '', district: '', upazila: '', deliveryCharge: '60', minOrder: '500', freeDeliveryThreshold: '2000', radiusKm: '5', lat: null as number | null, lng: null as number | null })
  // জোন ইনলাইন এডিট — নাম/চার্জ/মিনিমাম/ফ্রি-সীমা/ব্যাসার্ধ টেবিলেই বদলানো যায়
  const [zoneEdit, setZoneEdit] = useState<{ id: string; name: string; deliveryCharge: string; minOrder: string; freeDeliveryThreshold: string; radiusKm: string } | null>(null)
  const [couponForm, setCouponForm] = useState({ code: '', type: 'PERCENT', value: '10', minOrder: '500', maxDiscount: '200', description: '', usageLimit: '', perUserLimit: '1', endsAt: '' })
  const [bannerForm, setBannerForm] = useState({ title: '', image: '', deepLink: '', position: 'HOME_TOP', sortOrder: '0' })
  // Hormozi গ্রোথ কনফিগ — স্টোরফ্রন্টের সব গ্রোথ/মার্কেটিং মডিউল এই ট্যাব থেকে টগল+কাস্টমাইজ
  const [growth, setGrowth] = useState<GrowthConfig | null>(null)
  const [growthSaving, setGrowthSaving] = useState(false)
  // হোম বিল্ডার — সেকশন-কনফিগ + লোগো-আপলোড স্টেট
  const [homeSecs, setHomeSecs] = useState<HomeSection[] | null>(null)
  const [logoUploading, setLogoUploading] = useState(false)
  const [prodForm, setProdForm] = useState({ title: '', brand: '', categoryId: '', stockMode: 'TRACKED', retailPrice: '', currentPrice: '', floorPrice: '', ceilingPrice: '', description: '', sku: '', unitName: 'পিস', unitCapacity: '1', price: '', stockQty: '0', images: [] as string[] })
  // ইউজার ম্যানেজমেন্ট — পাসওয়ার্ড রিভিল/বদল, এডিট, ডিলিট, নতুন ইউজার
  const [showPass, setShowPass] = useState<Record<string, boolean>>({})
  // রিভিল করা পাসওয়ার্ড — প্রতি-কল অডিটেড revealPassword action থেকে আসে (লিস্টে বাল্ক-প্লেইনটেক্সট নেই)
  const [revealedPw, setRevealedPw] = useState<Record<string, string>>({})
  const [passEdit, setPassEdit] = useState<{ id: string; value: string } | null>(null)
  const [pointsEdit, setPointsEdit] = useState<{ id: string; value: string } | null>(null)
  const [editUser, setEditUser] = useState<{ id: string; name: string; phone: string } | null>(null)
  const [showNewUser, setShowNewUser] = useState(false)
  const [newUser, setNewUser] = useState({ name: '', phone: '', password: '', role: 'rider' })
  // কাস্টমারের ঠিকানা — স্টাফ ম্যাপ-পিকার থেকে পিন বসিয়ে সেভ করে (ফোন-অর্ডার/হেল্পডেস্ক)
  const [locUser, setLocUser] = useState<{ id: string; name: string; phone: string } | null>(null)
  const [locForm, setLocForm] = useState({ label: '', address: '', lat: 23.7808, lng: 90.2794 })
  const ordersSince = useRef('') // ডেল্টা ওয়াটারমার্ক — শুধু বদলানো অর্ডার
  const tabRef = useRef(tab)
  const searchRoleRef = useRef({ search: '', role: '' })
  const canSeePass = user?.role === 'admin' || user?.role === 'super_admin'

  const load = useCallback(async () => {
    try {
      // অর্ডার ডেল্টা — প্রথমবার ফুল, পরে শুধু বদলানো অর্ডার (রিয়েল-টাইম পোলিং সস্তা)
      // API ক্যাপ ২০০ — নতুন ২০০ অর্ডার দৃশ্যমান (আগে ১০০-এ আটকে পুরোনো অর্ডার অদৃশ্য ছিল)
      const oq = new URLSearchParams({ take: '200' })
      if (ordersSince.current) oq.set('since', ordersSince.current)
      const [o, r, p, d] = await Promise.all([
        apiFetch<{ orders: AdminOrder[]; serverTime?: string }>('/api/admin/orders?' + oq.toString()),
        apiFetch<{ riders: { id: string; name: string; phone: string }[] }>('/api/admin/riders'),
        apiFetch<{ products: AdminProduct[] }>('/api/admin/products'),
        apiFetch<{ deals: DealRow[] }>('/api/admin/deals'),
      ])
      if (o.serverTime) {
        // ৬ সেকেন্ড সেফটি-মার্জিন — Vercel(US) বনাম TiDB(SG) ঘড়া স্কিউ ঢেকে দিতে, নইলে বদল স্কিপ হয়
        ordersSince.current = new Date(Math.max(Date.parse(o.serverTime) - 6000, 0)).toISOString()
      }
      setOrders((prev) => {
        if (!ordersSince.current || prev.length === 0) return o.orders
        // ডেল্টা মার্জ — বদলানো অর্ডার ঢোকাও, বাকি আগের তালিকা রাখো
        if (o.orders.length === 0) return prev
        const map = new Map(prev.map((x) => [x.id, x]))
        for (const x of o.orders) map.set(x.id, x)
        return [...map.values()].sort((a, b) => String(b.updatedAt ?? b.id).localeCompare(String(a.updatedAt ?? a.id)))
      })
      setRiders(r.riders)
      setProducts(p.products)
      setDeals(d.deals ?? [])
      // চাহিদা কিউ — sync pull (স্টাফ স্কোপ)
      const pull = await apiFetch<{ tables?: Record<string, { rows?: Record<string, unknown>[] }> }>('/api/sync/pull', { method: 'POST', body: { tables: ['demand_signals'], limit: 100 } })
      setDemands(pull.tables?.demand_signals?.rows?.sort((a, b) => Number(b.score) - Number(a.score)).slice(0, 30) ?? [])
    } catch (e) {
      setMsg(e instanceof ApiError ? e.message : 'লোড ব্যর্থ')
    }
  }, [])

  useEffect(() => {
    startSyncLoop()
    void init() // সরাসরি /admin খুললেও সেশন হাইড্রেট হয় (নইলে loading-এ আটকায়)
    const t = setTimeout(() => void load(), 0)
    return () => clearTimeout(t)
  }, [load, init])

  useEffect(() => {
    if (authStatus === 'guest') router.push('/login')
  }, [authStatus])

  const transition = async (orderId: string, nextStatus: string, riderId?: string) => {
    // ব্যর্থ/ফেরত মার্ক করতে কারণ নাও — statusNote-এ থাকে, অ্যাডমিন লিস্টেই দেখা যায়
    let note: string | undefined
    if (nextStatus === 'FAILED') {
      note = window.prompt('ডেলিভারি ব্যর্থ কেন? (যেমন: কাস্টমার পাওয়া যাচ্ছেন না)', 'কাস্টমার পাওয়া যাচ্ছেন না') ?? undefined
      if (note === undefined) return // ক্যান্সেল = না মার্ক করা
    }
    if (nextStatus === 'RETURNED') {
      note = window.prompt('ফেরত নেওয়ার কারণ? (যেমন: পণ্য ভাঙা / কাস্টমার নিতে রাজি না)', 'কাস্টমার নিতে রাজি না') ?? undefined
      if (note === undefined) return
    }
    setBusy(true)
    try {
      await apiFetch(`/api/orders/${orderId}/status`, { body: { status: nextStatus, ...(riderId ? { riderId } : {}), ...(note ? { note } : {}) } })
      setMsg(`${STATUS_BN[nextStatus] ?? nextStatus} ✔`)
      await load()
    } catch (e) {
      setMsg(e instanceof ApiError ? e.message : 'ব্যর্থ')
    }
    setBusy(false)
    setAssigning(null)
    setTimeout(() => setMsg(null), 2500)
  }

  /** OTP রিসেট/রিজেন (rank≥80) — ভুল ৫ বারের লক খোলা বা নতুন কোড দেওয়া */
  const otpAction = async (orderId: string, action: 'resetOtp' | 'regenOtp') => {
    setBusy(true)
    try {
      await apiFetch('/api/admin/orders', { method: 'POST', body: { action, orderId } })
      setMsg(action === 'regenOtp'
        ? 'নতুন OTP জেনারেট হয়েছে ✔ — কাস্টমার অর্ডার-পেজে নতুন কোড দেখবে'
        : 'OTP চেষ্টা-সংখ্যা রিসেট হয়েছে ✔ — রাইডার আবার OTP দিতে পারবে')
      await load()
    } catch (e) {
      setMsg(e instanceof ApiError ? e.message : 'ব্যর্থ')
    }
    setBusy(false)
    setTimeout(() => setMsg(null), 3000)
  }

  const savePrice = async () => {
    if (!priceEdit) return
    setBusy(true)
    try {
      await apiFetch('/api/admin/products/update', { method: 'PATCH', body: { productId: priceEdit.id, currentPrice: Number(priceEdit.value), reason: 'MANUAL' } })
      setMsg('দাম আপডেট হয়েছে — PriceHistory লগ হয়েছে')
      await load()
    } catch (e) {
      setMsg(e instanceof ApiError ? e.message : 'ব্যর্থ')
    }
    setPriceEdit(null)
    setBusy(false)
    setTimeout(() => setMsg(null), 3000)
  }

  /** ভ্যারিয়েন্ট-বিহীন পণ্যের প্রোডাক্ট-লেভেল স্টক সেট — বিক্রিতে এটা থেকেই অটো-কমে */
  const saveStock = async () => {
    if (!stockEdit) return
    setBusy(true)
    try {
      await apiFetch('/api/admin/products/update', { method: 'PATCH', body: { productId: stockEdit.id, stockQty: Math.max(0, Math.trunc(Number(stockEdit.value) || 0)) } })
      setMsg('স্টক আপডেট হয়েছে ✔ — বিক্রিতে অটো-কমবে')
      await load()
    } catch (e) {
      setMsg(e instanceof ApiError ? e.message : 'ব্যর্থ')
    }
    setStockEdit(null)
    setBusy(false)
    setTimeout(() => setMsg(null), 3000)
  }

  const sendPush = async () => {
    setBusy(true)
    try {
      const ids = pushForm.userIds.split(',').map((s) => s.trim()).filter(Boolean)
      const res = await apiFetch<{ sent?: number; scheduled?: boolean }>('/api/admin/notifications', {
        body: {
          title: pushForm.title, body: pushForm.body, priority: pushForm.priority, targetType: ids.length ? 'USER' : 'ALL',
          targetFilterJson: ids.length ? { userIds: ids } : {},
        },
      })
      setMsg(`পুশ পাঠানো হয়েছে (${res.sent ?? 0} ডিভাইস)${res.scheduled ? ' — শিডিউল হয়েছে' : ''}`)
      setPushForm({ title: '', body: '', priority: 'NORMAL', userIds: '' })
    } catch (e) {
      setMsg(e instanceof ApiError ? e.message : 'ব্যর্থ')
    }
    setBusy(false)
    setTimeout(() => setMsg(null), 3000)
  }

  /** মাস্কড ফোন রিভিল — প্রতিবার AuditLog('PHONE_REVEAL') হয় */
  const revealPhone = async (orderId: string) => {
    try {
      const res = await apiFetch<{ customerPhone: string; receiverPhone: string | null }>('/api/admin/reveal-phone', { body: { orderId } })
      setRevealed((r) => ({ ...r, [orderId]: { customerPhone: res.customerPhone, receiverPhone: res.receiverPhone } }))
      setMsg('ফোন রিভিল হয়েছে — অডিট লগ হয়েছে')
      setTimeout(() => setMsg(null), 2500)
    } catch (e) {
      setMsg(e instanceof ApiError ? e.message : 'ব্যর্থ')
      setTimeout(() => setMsg(null), 2500)
    }
  }

  const loadAudit = useCallback(async () => {
    try {
      const res = await apiFetch<{ logs: AuditRow[] }>('/api/admin/audit?take=120')
      setAuditLogs(res.logs ?? [])
    } catch { /* নগণ্য */ }
  }, [])

  const [reportRange, setReportRange] = useState(14)
  const loadReport = useCallback(async (range?: number) => {
    try { setReport(await apiFetch<ReportData>(`/api/admin/reports?range=${range ?? reportRange}`)) } catch { /* নগণ্য */ }
  }, [reportRange])

  const loadCats = useCallback(async () => {
    try { const r = await apiFetch<{ categories: CategoryRow[] }>('/api/admin/categories?includeInactive=1'); setCats(r.categories ?? []) } catch { /* নগণ্য */ }
  }, [])

  const loadZones = useCallback(async () => {
    try { const r = await apiFetch<{ zones: ZoneRow[] }>('/api/admin/zones?includeInactive=1'); setZones(r.zones ?? []) } catch { /* নগণ্য */ }
  }, [])

  const loadUsers = useCallback(async (search = '', role = '') => {
    try {
      const q = new URLSearchParams({ take: '100', ...(search ? { search } : {}), ...(role ? { role } : {}) })
      const r = await apiFetch<{ users: UserRow[] }>('/api/admin/users?' + q.toString())
      setUsers(r.users ?? [])
    } catch { /* নগণ্য */ }
  }, [])

  const loadCoupons = useCallback(async () => {
    try { const r = await apiFetch<{ coupons: CouponRow[] }>('/api/admin/coupons?includeInactive=1'); setCoupons(r.coupons ?? []) } catch { /* নগণ্য */ }
  }, [])

  const loadBanners = useCallback(async () => {
    try { const r = await apiFetch<{ banners: BannerRow[] }>('/api/admin/banners?includeInactive=1'); setBanners(r.banners ?? []) } catch { /* নগণ্য */ }
  }, [])

  const loadDeals = useCallback(async () => {
    try { const r = await apiFetch<{ deals: DealRow[] }>('/api/admin/deals'); setDeals(r.deals ?? []); setDealLoadErr(null) } catch (e) {
      // লোড-ব্যর্থতা চুপচাপ গিলে ফেললে 'ডিল তৈরি হয়নি' ভান হয় — লিস্টে স্পষ্ট এরর দেখাই
      setDealLoadErr(e instanceof ApiError ? e.message : 'ডিল-লিস্ট লোড ব্যর্থ — ইন্টারনেট দেখুন')
    }
  }, [])

  const loadGrowth = useCallback(async () => {
    try { const r = await apiFetch<{ growth: GrowthConfig }>('/api/admin/growth'); setGrowth(r.growth) } catch { /* নগণ্য */ }
  }, [])

  // হোম বিল্ডার — সেকশন-কনফিগ + পিকারের ডাটা (ডিল/ক্যাটাগরি — পণ্য load()-এ আগেই আসে)
  const loadHomeSections = useCallback(async () => {
    try { const r = await apiFetch<{ sections: HomeSection[] }>('/api/admin/home-sections'); setHomeSecs(r.sections ?? []) } catch { /* নগণ্য */ }
    void loadDeals()
    void loadCats()
  }, [loadDeals, loadCats])

  /** লোগো আপলোড — কমপ্রেস → ImgBB → growth.site.logoUrl (সেভ চাপলে সাইটে যাবে) */
  const uploadLogo = async (file: File): Promise<void> => {
    setLogoUploading(true)
    try {
      const base64 = await compressImage(file)
      const res = await apiFetch<{ url: string }>('/api/upload', { body: { imageBase64: base64, name: file.name.slice(0, 40) } })
      setGrow('site', 'logoUrl', res.url)
      setMsg('লোগো আপলোড হয়েছে ✔ — এবার নিচের সেভ-বাটন চাপুন')
      setTimeout(() => setMsg(null), 3500)
    } catch (e) {
      setMsg(e instanceof ApiError ? e.message : 'লোগো আপলোড ব্যর্থ')
      setTimeout(() => setMsg(null), 3500)
    }
    setLogoUploading(false)
  }

  // ─── ফ্ল্যাশ ডিল — ক্যাম্পেইন বিল্ডার হেল্পার ───
  const resetDealForm = (): void => {
    setEditingDealId(null)
    setDealMsg(null)
    setDealForm({ title: '', subtitle: '', note: '', gift: '', message: '', discountType: 'PERCENT', discountValue: '', freeDelivery: false, tokenOnly: false, startsAt: '', endsAt: '', isActive: true, selectedIds: [] })
  }

  /** সেভ-বাটন কেন অকেজো — ব্যবহারকারী বোঝেন না, তাই কারণটা বাটনের ঠিক উপরে দেখাই */
  const dealDisabledReasons: string[] = []
  if (!dealForm.title.trim()) dealDisabledReasons.push('ডিলের নাম লিখুন')
  if (!(Number(dealForm.discountValue) > 0)) dealDisabledReasons.push('ছাড়ের মান দিন')
  if (dealForm.selectedIds.length === 0) dealDisabledReasons.push('অন্তত ১টি পণ্য নির্বাচন করুন')

  /** ডিল পিকারের ফিল্টার্ড প্রোডাক্ট-লিস্ট — সার্চ (নাম/ব্র্যান্ড) + ক্যাটাগরি (ক্লায়েন্ট-সাইড) */
  const dealPickerProducts = products.filter((p) => {
    const q = dealSearch.trim().toLowerCase()
    const okQ = !q || p.title.toLowerCase().includes(q) || (p.brand ?? '').toLowerCase().includes(q)
    const okC = !dealCat || p.categoryId === dealCat
    return okQ && okC
  })

  /** পিকারে পণ্য টগল — সর্বোচ্চ ১০০ (সার্ভার লিমিট) */
  const toggleDealProduct = (id: string): void => {
    const has = dealForm.selectedIds.includes(id)
    if (!has && dealForm.selectedIds.length >= 100) {
      window.alert('সর্বোচ্চ ১০০টি পণ্য নির্বাচন করা যায়')
      return
    }
    setDealForm((f) => ({ ...f, selectedIds: has ? f.selectedIds.filter((x) => x !== id) : [...f.selectedIds, id] }))
  }

  const saveDeal = async (): Promise<void> => {
    if (!dealForm.title.trim() || !(Number(dealForm.discountValue) > 0)) {
      setDealMsg({ ok: false, text: dealDisabledReasons.join(' · ') || 'ফর্ম পূরণ করুন' })
      return
    }
    setBusy(true)
    setDealMsg(null)
    try {
      const payload = {
        title: dealForm.title.trim(),
        ...(dealForm.subtitle ? { subtitle: dealForm.subtitle } : {}),
        ...(dealForm.note ? { note: dealForm.note } : {}),
        ...(dealForm.gift ? { gift: dealForm.gift } : {}),
        ...(dealForm.message ? { message: dealForm.message } : {}),
        discountType: dealForm.discountType,
        discountValue: Number(dealForm.discountValue),
        freeDelivery: dealForm.freeDelivery,
        tokenOnly: dealForm.tokenOnly,
        ...(dealForm.startsAt ? { startsAt: new Date(dealForm.startsAt).toISOString() } : {}),
        ...(dealForm.endsAt ? { endsAt: new Date(dealForm.endsAt).toISOString() } : {}),
        isActive: dealForm.isActive,
        productIds: dealForm.selectedIds,
      }
      if (editingDealId) await apiFetch('/api/admin/deals', { method: 'PATCH', body: { id: editingDealId, ...payload } })
      else await apiFetch('/api/admin/deals', { body: payload })
      const doneMsg = editingDealId ? 'ডিল আপডেট হয়েছে ✔' : 'ফ্ল্যাশ ডিল তৈরি হয়েছে ✔ — নিচের লিস্টে দেখুন'
      setShowDealForm(false)
      resetDealForm()
      setDealMsg({ ok: true, text: doneMsg })
      setMsg(doneMsg)
      await loadDeals()
    } catch (e) {
      setDealMsg({ ok: false, text: e instanceof ApiError ? e.message : 'সেভ ব্যর্থ — ইন্টারনেট দেখে আবার চেষ্টা করুন' })
    }
    setBusy(false)
    setTimeout(() => setMsg(null), 3000)
  }

  /** ডিল চালু/বন্ধ — PATCH {id, isActive} */
  const toggleDeal = async (d: DealRow): Promise<void> => {
    setBusy(true)
    try {
      await apiFetch('/api/admin/deals', { method: 'PATCH', body: { id: d.id, isActive: !d.isActive } })
      setDeals((rows) => rows.map((x) => (x.id === d.id ? { ...x, isActive: !d.isActive } : x)))
      setMsg(d.isActive ? 'ডিল বন্ধ হয়েছে' : 'ডিল চালু হয়েছে ✔')
    } catch (e) {
      setMsg(e instanceof ApiError ? e.message : 'ব্যর্থ')
    }
    setBusy(false)
    setTimeout(() => setMsg(null), 2500)
  }

  /** ডিল মুছুন — DELETE ?id= (আইটেম-সহ cascade) */
  const deleteDeal = async (d: DealRow): Promise<void> => {
    if (!window.confirm(`'${d.title}' ডিলটি মুছবেন? ডিল-পেজ থেকেও সরে যাবে।`)) return
    setBusy(true)
    try {
      await apiFetch(`/api/admin/deals?id=${encodeURIComponent(d.id)}`, { method: 'DELETE' })
      setMsg('ডিল মুছে ফেলা হয়েছে')
      await loadDeals()
    } catch (e) {
      setMsg(e instanceof ApiError ? e.message : 'ব্যর্থ')
    }
    setBusy(false)
    setTimeout(() => setMsg(null), 3000)
  }

  /** ডিল সম্পাদনা — ফর্মে লোড করে ফর্ম-কার্ডে স্ক্রল */
  const editDeal = (d: DealRow): void => {
    setEditingDealId(d.id)
    setShowDealForm(true)
    setDealForm({
      title: d.title,
      subtitle: d.subtitle ?? '',
      note: d.note ?? '',
      gift: d.gift ?? '',
      message: d.message ?? '',
      discountType: String(d.discountType ?? 'PERCENT'),
      discountValue: String(Number(d.discountValue ?? 0)),
      freeDelivery: !!d.freeDelivery,
      tokenOnly: !!d.tokenOnly,
      startsAt: d.startsAt ? toLocalInput(d.startsAt) : '',
      endsAt: d.endsAt ? toLocalInput(d.endsAt) : '',
      isActive: !!d.isActive,
      selectedIds: (d.items ?? []).map((it) => it.productId).filter(Boolean),
    })
    setTimeout(() => document.getElementById('deal-form-card')?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 60)
  }

  /** গ্রোথ কনফিগ সেভ — সাথে সাথে স্টোরফ্রন্টে বসে যায় (revalidateTag 'growth') */
  const saveGrowth = async (): Promise<void> => {
    if (!growth) return
    setGrowthSaving(true)
    try {
      await apiFetch('/api/admin/growth', { method: 'PUT', body: growth })
      setMsg('গ্রোথ কনফিগ সেভ হয়েছে ✔ — সাইটে সাথে সাথে কার্যকর')
      setTimeout(() => setMsg(null), 3500)
    } catch (e) {
      setMsg(e instanceof ApiError ? e.message : 'সেভ ব্যর্থ')
      setTimeout(() => setMsg(null), 3500)
    }
    setGrowthSaving(false)
  }

  /** গ্রোথ সেকশনের একটি ফিল্ড বদলানোর হেল্পার */
  const setGrow = <S extends keyof GrowthConfig, F extends keyof GrowthConfig[S]>(section: S, field: F, value: GrowthConfig[S][F]): void => {
    setGrowth((g) => (g ? { ...g, [section]: { ...g[section], [field]: value } } : g))
  }

  const tabLoader: Partial<Record<typeof tab, () => void>> = {
    reports: loadReport, categories: loadCats, users: () => void loadUsers(userSearch, userRole),
    zones: loadZones, coupons: loadCoupons, banners: loadBanners, growth: loadGrowth, deals: loadDeals,
    sections: () => void loadHomeSections(),
    reviews: () => { loadReviews(); loadQuestions() }, // রিভিউ + প্রশ্ন-উত্তর একসাথে
  }

  /** রিভিউ মডারেশন — লিস্ট */
  function loadReviews(): void {
    apiFetch<{ reviews: AdminReviewRow[] }>('/api/admin/reviews')
      .then((r) => setAdminReviews(r.reviews ?? []))
      .catch(() => undefined)
  }

  /** রিভিউ চালু/বন্ধ */
  const toggleReview = async (id: string, isActive: boolean): Promise<void> => {
    try {
      await apiFetch('/api/admin/reviews', { method: 'PATCH', body: { id, isActive } })
      setAdminReviews((rows) => rows.map((r) => (r.id === id ? { ...r, isActive } : r)))
      setMsg(isActive ? 'রিভিউ চালু হয়েছে' : 'রিভিউ লুকানো হয়েছে')
    } catch (e) {
      setMsg(e instanceof ApiError ? e.message : 'ব্যর্থ')
    }
    setTimeout(() => setMsg(null), 2500)
  }

  /** প্রশ্ন-উত্তর মডারেশন — লিস্ট */
  function loadQuestions(): void {
    apiFetch<{ questions: AdminQuestionRow[] }>('/api/admin/questions')
      .then((r) => setAdminQuestions(r.questions ?? []))
      .catch(() => undefined)
  }

  /** প্রশ্ন লুকাও/চালু — লুকালে শুধু প্রশ্নকর্তা নিজে দেখবে */
  const toggleQuestion = async (id: string, isActive: boolean): Promise<void> => {
    try {
      await apiFetch('/api/admin/questions', { method: 'PATCH', body: { id, isActive } })
      setAdminQuestions((rows) => rows.map((r) => (r.id === id ? { ...r, isActive } : r)))
      setMsg(isActive ? 'প্রশ্ন চালু হয়েছে' : 'প্রশ্ন লুকানো হয়েছে — শুধু প্রশ্নকর্তা দেখবে')
    } catch (e) {
      setMsg(e instanceof ApiError ? e.message : 'ব্যর্থ')
    }
    setTimeout(() => setMsg(null), 3000)
  }

  /** প্রশ্নে ইনলাইন উত্তর — প্যানেল ছেড়ে পণ্য-পেজে যেতে হবে না
   *  (কাস্টমার দেখবে 'রিজকো স্টাফ উত্তর দিয়েছে' — নাম নয়, পরিষ্কার অ্যাট্রিবিউশন) */
  const answerQuestion = async (questionId: string): Promise<void> => {
    const text = (answerDrafts[questionId] ?? '').trim()
    if (!text) return
    try {
      await apiFetch('/api/catalog/questions/answer', { method: 'POST', body: { questionId, answer: text } })
      setAdminQuestions((rows) => rows.map((r) => (
        r.id === questionId
          // অপটিমিস্টিক-রো-তে সত্যিকারের লগইন-করা স্টাফের রোল — আগে হার্ডকোড 'staff_sales' হত
          ? { ...r, answers: [...r.answers, { id: `tmp-${Date.now()}`, answer: text, createdAt: new Date().toISOString(), user: { name: 'রিজকো স্টাফ', role: user?.role ?? 'staff_sales' } }] }
          : r
      )))
      setAnswerDrafts((d) => ({ ...d, [questionId]: '' }))
      setMsg('উত্তর যোগ হয়েছে ✔ — কাস্টমার পেজে তাৎক্ষণিক দেখবে')
    } catch (e) {
      setMsg(e instanceof ApiError ? e.message : 'ব্যর্থ')
    }
    setTimeout(() => setMsg(null), 3000)
  }

  /** ইউজারের ঠিকানা ম্যাপ থেকে সেভ (admin/staff) */
  const saveUserLocation = async (): Promise<void> => {
    if (!locUser) return
    setBusy(true)
    try {
      await apiFetch('/api/admin/users', { method: 'PATCH', body: { id: locUser.id, action: 'addLocation', label: locForm.label || 'লোকেশন', address: locForm.address, lat: locForm.lat, lng: locForm.lng } })
      setMsg(`ঠিকানা সেভ হয়েছে ✔ — ${locUser.name}`)
      setLocUser(null)
      setLocForm({ label: '', address: '', lat: 23.7808, lng: 90.2794 })
    } catch (e) {
      setMsg(e instanceof ApiError ? e.message : 'ব্যর্থ')
    }
    setBusy(false)
    setTimeout(() => setMsg(null), 3000)
  }

  // লাইভ — স্ট্যাটাস বদল/নতুন অর্ডার/স্টক বদল অটো দেখা যাবে (রিফ্রেশ ছাড়াই)
  useEffect(() => { tabRef.current = tab }, [tab])
  useEffect(() => { searchRoleRef.current = { search: userSearch, role: userRole } }, [userSearch, userRole])
  useLiveSync(() => {
    void load() // অর্ডার ডেল্টা — সস্তা (প্রোডাক্ট ট্যাবে এই এক কলেই প্রোডাক্টও রিফ্রেশ)
    const t = tabRef.current
    if (t === 'audit') void loadAudit()
    else if (t === 'users') void loadUsers(searchRoleRef.current.search, searchRoleRef.current.role)
    else if (t === 'categories') void loadCats()
    else if (t === 'products') void load() // প্রোডাক্ট ট্যাব লাইভ — এই লোডারেই প্রোডাক্ট আসে
    else if (t === 'deals') void loadDeals() // ফ্ল্যাশ ডিল ট্যাব লাইভ
    else if (t === 'reviews') { loadReviews(); loadQuestions() } // রিভিউ+প্রশ্ন লাইভ
  }, 6000)

  // ব্যাকআপ পোল — নন-অ্যাডমিন স্টাফের পুল owner-scoped (ফাঁকা এলে লাইভ ইভেন্ট জ্বলে না); বোর্ড বাঁচাতে
  useEffect(() => {
    const iv = setInterval(() => { if (document.visibilityState === 'visible') void load() }, 10_000)
    return () => clearInterval(iv)
  }, [load])

  /** প্রোডাক্ট ছবি আপলোড — ImgBB (/api/upload) — ক্লায়েন্ট-কম্প্রেশনসহ
   *  (আগে raw base64 যেত — বড় ছবিতে Vercel ৪.৫MB লিমিটে ফেল করত) */
  const uploadImages = async (files: FileList): Promise<void> => {
    const urls: string[] = []
    for (const file of Array.from(files).slice(0, 8)) {
      try {
        const base64 = await compressImage(file)
        const res = await apiFetch<{ url: string }>('/api/upload', { body: { imageBase64: base64, name: file.name.slice(0, 40) } })
        urls.push(res.url)
      } catch (e) {
        setMsg(e instanceof ApiError ? e.message : 'ছবি আপলোড ব্যর্থ')
        setTimeout(() => setMsg(null), 3000)
      }
    }
    if (urls.length) setProdForm((f) => ({ ...f, images: [...f.images, ...urls].slice(0, 8) }))
  }

  /** বিদ্যমান প্রোডাক্টে আরও ছবি আপলোড */
  const uploadImagesForEdit = async (files: FileList): Promise<void> => {
    if (!editImg) return
    const urls: string[] = []
    for (const file of Array.from(files).slice(0, 8)) {
      try {
        const base64 = await compressImage(file)
        const res = await apiFetch<{ url: string }>('/api/upload', { body: { imageBase64: base64, name: file.name.slice(0, 40) } })
        urls.push(res.url)
      } catch (e) {
        setMsg(e instanceof ApiError ? e.message : 'ছবি আপলোড ব্যর্থ')
        setTimeout(() => setMsg(null), 3000)
      }
    }
    if (urls.length) setEditImg((cur) => (cur ? { ...cur, images: [...cur.images, ...urls].slice(0, 10) } : cur))
  }

  /** বিদ্যমান প্রোডাক্টের ছবি-অ্যারে সেভ (ফিচার্ড/ক্রম/মুছা — সব এক PATCH-এ) */
  const saveProductImages = async (): Promise<void> => {
    if (!editImg) return
    setBusy(true)
    try {
      await apiFetch('/api/admin/products/update', { method: 'PATCH', body: { productId: editImg.id, imagesJson: editImg.images } })
      setMsg('ছবি আপডেট হয়েছে ✔ — কভার ছবিসহ সব প্লেসে সাথে সাথে বদলে যাবে')
      setEditImg(null)
      await load()
    } catch (e) {
      setMsg(e instanceof ApiError ? e.message : 'ব্যর্থ')
    }
    setBusy(false)
    setTimeout(() => setMsg(null), 3500)
  }

  /** প্রোডাক্টের দামের ইতিহাস মডাল */
  const openHistory = async (p: AdminProduct) => {
    try {
      const res = await apiFetch<{ product: { title: string }; history: PriceHistEntry[] }>(`/api/admin/price-history?productId=${encodeURIComponent(p.id)}`)
      setHistModal({ title: res.product.title, entries: res.history ?? [] })
    } catch (e) {
      setMsg(e instanceof ApiError ? e.message : 'ব্যর্থ')
      setTimeout(() => setMsg(null), 2500)
    }
  }

  /** প্রোডাক্ট পূর্ণ-এডিট মোডাল খোলা — ফিল্ড প্রি-ফিল */
  const openEditProd = (p: AdminProduct): void => {
    setEditProd(p)
    setEditProdForm({
      title: p.title,
      brand: p.brand ?? '',
      categoryId: p.categoryId ?? '',
      retailPrice: p.retailPrice != null ? String(p.retailPrice) : '',
      currentPrice: String(p.currentPrice ?? ''),
      floorPrice: p.floorPrice != null ? String(p.floorPrice) : '',
      ceilingPrice: p.ceilingPrice != null ? String(p.ceilingPrice) : '',
      description: p.description ?? '',
      soldCount: p.soldCount != null ? String(p.soldCount) : '0',
    })
  }

  /** প্রোডাক্ট সেভ — দাম+ফ্লোর+সিলিং একসাথে এক PATCH-এ (floor ≤ current ≤ ceiling সার্ভারে যাচাই হয়) */
  const saveEditProd = async (): Promise<void> => {
    if (!editProd) return
    setBusy(true)
    try {
      await apiFetch('/api/admin/products/update', {
        method: 'PATCH',
        body: {
          productId: editProd.id,
          title: editProdForm.title,
          brand: editProdForm.brand,
          ...(editProdForm.categoryId ? { categoryId: editProdForm.categoryId } : {}),
          ...(editProdForm.retailPrice ? { retailPrice: Number(editProdForm.retailPrice) } : {}),
          currentPrice: Number(editProdForm.currentPrice),
          floorPrice: editProdForm.floorPrice ? Number(editProdForm.floorPrice) : null,
          ceilingPrice: editProdForm.ceilingPrice ? Number(editProdForm.ceilingPrice) : null,
          description: editProdForm.description,
          soldCount: Math.max(0, Math.trunc(Number(editProdForm.soldCount) || 0)),
        },
      })
      setMsg('প্রোডাক্ট আপডেট হয়েছে')
      setEditProd(null)
      await load()
    } catch (e) {
      setMsg(e instanceof ApiError ? e.message : 'ব্যর্থ')
    }
    setBusy(false)
    setTimeout(() => setMsg(null), 3000)
  }

  /** (প্রোডাক্ট-লেভেল টোকেন-টগল বাদ — ক্লোন-সিস্টেম: টোকেন-বিক্রি এখন শুধুই টোকেন-ডিল
   *  থেকে আসে — 'ফ্ল্যাশ ডিল' ট্যাবে ডিল তৈরির সময় 🎟 টগল করলেই হয়) */

  /** প্রোডাক্ট সফট-ডিলিট — rank≥60 (staff_sales-এ 403 আসবে — সার্ভার মেসেজই দেখাই) */
  const deleteProduct = async (p: AdminProduct): Promise<void> => {
    if (!window.confirm(`'${p.title}' মুছবেন? লিস্ট থেকে সরে যাবে।`)) return
    try {
      await apiFetch(`/api/admin/products?id=${encodeURIComponent(p.id)}`, { method: 'DELETE' })
      setMsg('প্রোডাক্ট মুছে ফেলা হয়েছে')
      await load()
    } catch (e) {
      setMsg(e instanceof ApiError ? e.message : 'ব্যর্থ')
    }
    setTimeout(() => setMsg(null), 3000)
  }

  if (authStatus === 'loading' || authStatus === 'guest') {
    return <main className="flex flex-1 items-center justify-center p-8"><p className="animate-pulse text-neutral-500">লোড হচ্ছে…</p></main>
  }

  return (
    <main className="mx-auto w-full max-w-5xl flex-1 p-4 pb-16">
      <header className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-lg font-bold text-teal-700">রিজকো ERP</h1>
          <p className="text-xs text-neutral-500">{user?.name} · {roleBn(user?.role)}</p>
        </div>
        <div className="flex items-center gap-2">
          <SyncBadge />
          <Link href="/admin/cron" className={btn2}>ক্রন</Link>
          <button className={btn2} onClick={() => void load()}>রিফ্রেশ</button>
          <button className={btn2} onClick={() => void logout()}>লগআউট</button>
        </div>
      </header>

      <nav className="mb-4 flex flex-nowrap gap-1 overflow-x-auto rounded-lg bg-neutral-100 p-1 md:flex-wrap">
        {/* প্রতি ট্যাবের নিজস্ব রঙ — দ্রুত চেনা যায় কোন সেকশনে আছি (ব্যবহারকারীর 'বোঝা সহজ করো' অনুরোধ) */}
        {([['orders', '📦 অর্ডার', 'bg-blue-600 text-white'], ['products', '🛒 প্রোডাক্ট', 'bg-teal-600 text-white'], ['deals', '⚡ ফ্ল্যাশ ডিল', 'bg-orange-500 text-white'], ['sections', '🧩 হোম বিল্ডার', 'bg-fuchsia-600 text-white'], ['reviews', '⭐ রিভিউ', 'bg-amber-500 text-white'], ['categories', '🗂️ ক্যাটাগরি', 'bg-violet-600 text-white'], ['users', '👥 ইউজার', 'bg-indigo-600 text-white'], ['zones', '📍 জোন', 'bg-cyan-600 text-white'], ['coupons', '🎟️ কুপন', 'bg-rose-600 text-white'], ['banners', '🖼️ ব্যানার', 'bg-pink-600 text-white'], ['growth', '📈 গ্রোথ', 'bg-emerald-600 text-white'], ['reports', '📊 রিপোর্ট', 'bg-slate-600 text-white'], ['demand', '🔥 চাহিদা', 'bg-fuchsia-600 text-white'], ['push', '🔔 পুশ', 'bg-sky-600 text-white'], ['audit', '🧾 অডিট', 'bg-stone-600 text-white']] as const).map(([k, l, c]) => (
          <button key={k} onClick={() => { setTab(k); if (k === 'audit') void loadAudit(); tabLoader[k]?.() }} className={`whitespace-nowrap rounded-md px-3 py-2.5 text-sm font-bold transition ${tab === k ? `${c} shadow` : 'text-neutral-500 hover:bg-white/70'}`}>{l}</button>
        ))}
      </nav>

      {msg && <p className="mb-3 rounded-lg bg-teal-50 px-3 py-2 text-sm text-teal-800">{msg}</p>}

      {tab === 'orders' && (
        <div className="space-y-3">
          {/* স্ট্যাটাস-গ্রুপ ফিল্টার — প্রথম চোখে কোথায় কী আটকে আছে বোঝা যায় (নতুন/প্রক্রিয়াধীন/সম্পন্ন/ব্যর্থ) */}
          {(() => {
            const groups = [
              { k: 'all', label: 'সব', cls: 'bg-neutral-100 text-neutral-700' },
              { k: 'new', label: '🆕 নতুন', cls: 'bg-amber-100 text-amber-800' },
              { k: 'processing', label: '⚙️ প্রক্রিয়াধীন', cls: 'bg-blue-100 text-blue-800' },
              { k: 'done', label: '✔ সম্পন্ন', cls: 'bg-green-100 text-green-800' },
              { k: 'bad', label: '⚠ ব্যর্থ/রিটার্ন', cls: 'bg-red-100 text-red-800' },
            ] as const
            return (
              <div className="flex flex-wrap gap-1.5">
                {groups.map((g) => {
                  const n = g.k === 'all' ? orders.length : orders.filter((o) => statusGroup(o.status) === g.k).length
                  const active = orderGroup === g.k
                  return (
                    <button key={g.k} onClick={() => setOrderGroup(g.k)} className={`rounded-full px-3 py-1.5 text-xs font-bold transition ${active ? `${g.cls} ring-2 ring-offset-1 ring-neutral-300` : `${g.cls} opacity-60 hover:opacity-100`}`}>
                      {g.label} ({bnNum(n)})
                    </button>
                  )
                })}
              </div>
            )
          })()}
          {orders.filter((o) => orderGroup === 'all' || statusGroup(o.status) === orderGroup).map((o) => (
            <article key={o.id} className="rounded-xl border border-neutral-200 bg-white p-4 shadow-sm">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="text-sm font-semibold">{o.orderNo} <span className={`ml-2 rounded-full px-2.5 py-0.5 text-xs font-bold ${STATUS_CLS[o.status] ?? 'bg-neutral-100 text-neutral-600'}`}>{STATUS_BN[o.status] ?? o.status}</span></p>
                  <p className="text-xs text-neutral-500">
                    {o.customer?.name} ({o.customer?.phone}) · {taka(o.total)} · {payBn(o.paymentMethod)} · রাইডার: {o.rider?.name ?? '—'}
                    <button className="ml-2 text-teal-700 underline" onClick={() => void revealPhone(o.id)}>ফোন রিভিল</button>
                    {revealed[o.id] && (
                      <span className="ml-1 font-medium text-neutral-800">→ {revealed[o.id].customerPhone}{revealed[o.id].receiverPhone ? ` / ${revealed[o.id].receiverPhone}` : ''}</span>
                    )}
                  </p>
                  <p className="mt-1 text-xs text-neutral-600">
                    {o.items?.map((i) => `${i.productNameSnapshot} ×${i.quantity}`).join(' · ')}
                  </p>
                  {orderAddr(o).address && <p className="text-xs text-neutral-500">📍 {orderAddr(o).address} {o.location?.landmarkNote ? `(${o.location.landmarkNote})` : ''} — {o.location?.receiverName} {o.location?.receiverPhone}</p>}
                  {/* ডেলিভারি পিন ম্যাপ + নেভিগেশন — অ্যাডমিন অ্যাসাইন/মনিটরে সুবিধা */}
                  {orderAddr(o).lat != null && orderAddr(o).lng != null && (
                    <div className="mt-1.5">
                      <PinMap lat={Number(orderAddr(o).lat)} lng={Number(orderAddr(o).lng)} height={150} label={orderAddr(o).address ?? 'কাস্টমারের ঠিকানা'} />
                      <div className="mt-1 flex gap-2">
                        <a href={`geo:${orderAddr(o).lat},${orderAddr(o).lng}?q=${orderAddr(o).lat},${orderAddr(o).lng}`} className="rounded border border-teal-600 px-3 py-2 text-xs font-bold text-teal-700 hover:bg-teal-50">🧭 নেভিগেশন</a>
                        <a href={`https://www.google.com/maps/dir/?api=1&destination=${orderAddr(o).lat},${orderAddr(o).lng}`} target="_blank" rel="noreferrer" className="rounded border border-neutral-300 px-3 py-2 text-xs font-bold text-neutral-600 hover:bg-neutral-50">Google Maps</a>
                      </div>
                    </div>
                  )}
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {(NEXT_STEPS[o.status] ?? []).map((s) =>
                    s.status === 'ASSIGNED' ? (
                      <button key={s.status} className={btn} onClick={() => setAssigning(assigning === o.id ? null : o.id)} disabled={busy}>{s.label}</button>
                    ) : (
                      <button key={s.status} className={s.status === 'CANCELLED' ? `${btn2} text-red-600` : btn} onClick={() => void transition(o.id, s.status)} disabled={busy}>{s.label}</button>
                    ),
                  )}
                  {['PICKED_UP', 'ON_THE_WAY', 'DELIVERED'].includes(o.status) && o.riderId && (
                    <span className="rounded bg-neutral-100 px-2 py-1 text-xs text-neutral-500">রাইডার অ্যাপ থেকে চলবে</span>
                  )}
                  {o.status === 'FAILED' && (
                    <span className="rounded bg-red-50 px-2 py-1 text-xs font-semibold text-red-600">
                      ডেলিভারি ব্যর্থ{o.statusNote ? ` — কারণ: ${o.statusNote}` : ''} — আবার রাইডার দিন বা স্টকে ফেরতান
                    </span>
                  )}
                  {o.status === 'RETURNED' && o.statusNote && (
                    <span className="rounded bg-orange-50 px-2 py-1 text-xs font-semibold text-orange-700">ফেরত কারণ: {o.statusNote}</span>
                  )}
                  {/* OTP-লক রিসেট/রিজেন — যে-কোনো চলমান স্ট্যাটাসে ভুল OTP থাকলে দেখায় */}
                  {!['DELIVERED', 'CANCELLED', 'RETURNED'].includes(o.status) && (o.otpAttempts ?? 0) > 0 && (
                    canSeePass ? (
                      <>
                        <button className="rounded border border-red-400 bg-red-50 px-3 py-2 text-xs font-bold text-red-700 hover:bg-red-100" disabled={busy} onClick={() => void otpAction(o.id, 'resetOtp')}>
                          OTP ভুল ×{(o.otpAttempts ?? 0).toLocaleString('bn-BD')} — রিসেট করুন
                        </button>
                        <button className="rounded border border-teal-400 bg-teal-50 px-3 py-2 text-xs font-bold text-teal-700 hover:bg-teal-100" disabled={busy} onClick={() => void otpAction(o.id, 'regenOtp')}>
                          নতুন OTP দিন (কাস্টমার নতুন কোড পাবে)
                        </button>
                      </>
                    ) : (
                      <span className="rounded bg-neutral-100 px-2 py-1 text-xs text-neutral-500">OTP রিসেট করতে admin (র‍্যাঙ্ক ৮০) লাগবে — ভুল ×{(o.otpAttempts ?? 0).toLocaleString('bn-BD')}</span>
                    )
                  )}
                </div>
              </div>
              {assigning === o.id && (
                <div className="mt-3 flex flex-wrap items-center gap-2 rounded-lg bg-neutral-50 p-2.5">
                  <select className={`${input} min-w-0 flex-1 sm:flex-none`} value={riderPick} onChange={(e) => setRiderPick(e.target.value)}>
                    <option value="">রাইডার নির্বাচন…</option>
                    {riders.map((r) => <option key={r.id} value={r.id}>{r.name} ({r.phone})</option>)}
                  </select>
                  <button className={btn} disabled={!riderPick || busy} onClick={() => void transition(o.id, 'ASSIGNED', riderPick)}>অ্যাসাইন</button>
                </div>
              )}
            </article>
          ))}
          {orders.length === 0 && <p className="rounded-xl border border-dashed border-neutral-300 p-8 text-center text-sm text-neutral-500">কোনো অর্ডার নেই</p>}
        </div>
      )}

      {tab === 'products' && (
        <div className="space-y-3">
          <div className="flex justify-end">
            <button className={btn} onClick={() => setShowProdForm(!showProdForm)}>{showProdForm ? 'ফর্ম বন্ধ' : '+ নতুন প্রোডাক্ট'}</button>
          </div>
          {showProdForm && (
            <div className="rounded-xl border border-teal-200 bg-teal-50/50 p-4">
              <p className="mb-2 text-sm font-semibold">নতুন প্রোডাক্ট + ভ্যারিয়েন্ট</p>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 md:grid-cols-3">
                <input className={input} placeholder="প্রোডাক্টের নাম *" value={prodForm.title} onChange={(e) => setProdForm({ ...prodForm, title: e.target.value })} />
                <input className={input} placeholder="ব্র্যান্ড (যেমন BRB, Walton)" value={prodForm.brand} onChange={(e) => setProdForm({ ...prodForm, brand: e.target.value })} />
                <select className={input} value={prodForm.categoryId} onChange={(e) => setProdForm({ ...prodForm, categoryId: e.target.value })}>
                  <option value="">ক্যাটাগরি *</option>
                  {cats.filter((c) => c.isActive).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                </select>
                <select className={input} value={prodForm.stockMode} onChange={(e) => setProdForm({ ...prodForm, stockMode: e.target.value })}>
                  <option value="TRACKED">স্টক ট্র্যাকড</option><option value="UNLIMITED">আনলিমিটেড</option><option value="DEMAND_ONLY">ডিমান্ড কিউ</option>
                </select>
                <input className={input} placeholder="বাজার দাম (রিটেইল)" inputMode="numeric" value={prodForm.retailPrice} onChange={(e) => setProdForm({ ...prodForm, retailPrice: e.target.value })} />
                <input className={input} placeholder="আজকের পাইকারি দাম *" inputMode="numeric" value={prodForm.currentPrice} onChange={(e) => setProdForm({ ...prodForm, currentPrice: e.target.value })} />
                <input className={input} placeholder="ফ্লোর (সর্বনিম্ন)" inputMode="numeric" value={prodForm.floorPrice} onChange={(e) => setProdForm({ ...prodForm, floorPrice: e.target.value })} />
                <input className={input} placeholder="সিলিং (সর্বোচ্চ)" inputMode="numeric" value={prodForm.ceilingPrice} onChange={(e) => setProdForm({ ...prodForm, ceilingPrice: e.target.value })} />
                <input className={input} placeholder="SKU * (যেমন LED12W)" value={prodForm.sku} onChange={(e) => setProdForm({ ...prodForm, sku: e.target.value })} />
                <input className={input} placeholder="ইউনিট (পিস/বস্তা)" value={prodForm.unitName} onChange={(e) => setProdForm({ ...prodForm, unitName: e.target.value })} />
                <input className={input} placeholder="ইউনিট ক্যাপাসিটি" inputMode="numeric" value={prodForm.unitCapacity} onChange={(e) => setProdForm({ ...prodForm, unitCapacity: e.target.value })} />
                <input className={input} placeholder="ভ্যারিয়েন্ট দাম (খালি = আজকের দাম)" inputMode="numeric" value={prodForm.price} onChange={(e) => setProdForm({ ...prodForm, price: e.target.value })} />
                <input className={input} placeholder="স্টক (পিস)" inputMode="numeric" value={prodForm.stockQty} onChange={(e) => setProdForm({ ...prodForm, stockQty: e.target.value })} />
              </div>
              <textarea className={`${input} mt-2 w-full`} rows={2} placeholder="বর্ণনা" value={prodForm.description} onChange={(e) => setProdForm({ ...prodForm, description: e.target.value })} />
              {/* ছবি আপলোড — ImgBB (প্রথমটাই কার্ড-কভার) */}
              <div className="mt-2">
                <input
                  type="file"
                  accept="image/*"
                  multiple
                  className="block w-full rounded-lg border border-neutral-300 bg-white px-3 py-2 text-xs"
                  onChange={(e) => { if (e.target.files?.length) void uploadImages(e.target.files) }}
                />
                <ImageManager images={prodForm.images} onChange={(imgs) => setProdForm((f) => ({ ...f, images: imgs }))} />
                <p className="mt-1 text-xs text-neutral-400">একসাথে একাধিক ছবি নির্বাচন করা যায় (সর্বোচ্চ ৮) — ImgBB-তে হোস্ট হয়। যেকোনো ছবিতে ★ চেপে সেটাকে ফিচার্ড (কভার) বানান; ◀ ▶ দিয়ে ক্রম ঠিক করুন।</p>
              </div>
              <button
                className={`${btn} mt-2`}
                disabled={busy || !prodForm.title || !prodForm.categoryId || !prodForm.currentPrice || !prodForm.sku || !prodForm.unitName}
                onClick={async () => {
                  setBusy(true)
                  try {
                    await apiFetch('/api/admin/products', {
                      body: {
                        title: prodForm.title, categoryId: prodForm.categoryId, stockMode: prodForm.stockMode,
                        ...(prodForm.brand ? { brand: prodForm.brand } : {}),
                        ...(prodForm.retailPrice ? { retailPrice: Number(prodForm.retailPrice) } : {}),
                        currentPrice: Number(prodForm.currentPrice),
                        ...(prodForm.floorPrice ? { floorPrice: Number(prodForm.floorPrice) } : {}),
                        ...(prodForm.ceilingPrice ? { ceilingPrice: Number(prodForm.ceilingPrice) } : {}),
                        ...(prodForm.description ? { description: prodForm.description } : {}),
                        ...(prodForm.images.length ? { imagesJson: prodForm.images } : {}),
                        variants: [{ sku: prodForm.sku, unitName: prodForm.unitName, unitCapacity: Number(prodForm.unitCapacity) || 1, ...(prodForm.price ? { price: Number(prodForm.price) } : {}), stockQty: Number(prodForm.stockQty) || 0 }],
                      },
                    })
                    setMsg('প্রোডাক্ট তৈরি হয়েছে ✔')
                    setProdForm({ title: '', brand: '', categoryId: '', stockMode: 'TRACKED', retailPrice: '', currentPrice: '', floorPrice: '', ceilingPrice: '', description: '', sku: '', unitName: 'পিস', unitCapacity: '1', price: '', stockQty: '0', images: [] })
                    setShowProdForm(false)
                    await load()
                  } catch (e2) { setMsg(e2 instanceof ApiError ? e2.message : 'ব্যর্থ') }
                  setBusy(false)
                  setTimeout(() => setMsg(null), 3000)
                }}
              >প্রোডাক্ট তৈরি করুন</button>
              <p className="mt-1.5 text-xs text-neutral-400">SKU ইউনিক হতে হবে। স্টক পরে ওয়্যারহাউজ পেজ থেকেও ঢোকানো যাবে।</p>
            </div>
          )}
          <div className="overflow-x-auto rounded-xl border border-neutral-200 bg-white shadow-sm">
          <table className="min-w-[720px] w-full text-sm">
            <thead className="bg-neutral-50 text-left text-xs text-neutral-500">
              <tr><th className="p-3">প্রোডাক্ট</th><th className="p-3">বাজার</th><th className="p-3">আজকের দাম</th><th className="p-3">সীমা</th><th className="p-3">স্টক</th><th className="p-3"></th></tr>
            </thead>
            <tbody>
              {products.map((p) => (
                <tr key={p.id} className="border-t border-neutral-100">
                  <td className="p-3 font-medium">{p.title}<br /><span className="text-xs text-neutral-400">{p.category?.name}</span></td>
                  <td className="p-3 text-neutral-500 line-through">৳{Number(p.retailPrice).toLocaleString('bn-BD')}</td>
                  <td className="p-3 font-bold text-teal-700">
                    {priceEdit?.id === p.id ? (
                      <div className="flex gap-1"><input className={`${input} w-24`} value={priceEdit.value} onChange={(e) => setPriceEdit({ id: p.id, value: e.target.value })} /><button className={btn} onClick={() => void savePrice()} disabled={busy}>সেভ</button></div>
                    ) : (
                      <>৳{Number(p.currentPrice).toLocaleString('bn-BD')}</>
                    )}
                  </td>
                  <td className="p-3 text-xs text-neutral-500">{p.floorPrice ? `৳${p.floorPrice}` : '—'} – {p.ceilingPrice ? `৳${p.ceilingPrice}` : '—'}</td>
                  <td className="p-3 text-xs">
                    {p.variants.length > 0
                      ? p.variants.map((v) => `${v.unitName}: ${v.stockQty}`).join(', ')
                      : stockEdit?.id === p.id ? (
                          <div className="flex gap-1"><input className={`${input} w-20`} inputMode="numeric" value={stockEdit.value} onChange={(e) => setStockEdit({ id: p.id, value: e.target.value })} /><button className={btn} onClick={() => void saveStock()} disabled={busy}>সেভ</button></div>
                        ) : (
                          <button className="rounded border border-neutral-300 px-2.5 py-1.5 text-xs font-semibold text-neutral-600 hover:bg-neutral-50" onClick={() => setStockEdit({ id: p.id, value: String(p.stockQty ?? 0) })} title="ভ্যারিয়েন্ট নেই — প্রোডাক্ট-লেভেল স্টক">স্টক: {p.stockQty ?? 0} ▾</button>
                        )}
                  </td>
                  <td className="p-3">
                    <div className="flex flex-wrap gap-1.5">
                      <button className={btn2} onClick={() => setPriceEdit({ id: p.id, value: String(p.currentPrice) })}>দাম বদল</button>
                      <button className={btn2} onClick={() => void openHistory(p)}>ইতিহাস</button>
                      <button className={btn2} onClick={() => {
                        const imgs = Array.isArray(p.imagesJson) ? (p.imagesJson as unknown[]).map(String).filter((x) => /^https?:\/\//.test(x)) : []
                        setEditImg({ id: p.id, title: p.title, images: imgs })
                      }}>ছবি</button>
                      <button className={btn2} onClick={() => openEditProd(p)}>✎ সম্পাদনা</button>
                      {p.isActive && (
                        <button className={`${btn2} text-red-600`} onClick={() => void deleteProduct(p)}>🗑 ডিলিট</button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="border-t border-neutral-100 p-3 text-xs text-neutral-400">দাম কমালে &quot;দাম কমলে জানান&quot; ওয়াচকারীরা স্বয়ংক্রিয় পুশ পাবেন। floor/ceiling সীমা সম্মানিত হয়।</p>
          </div>
          {/* এডিট-প্যানেল/মোডাল overflow wrapper-এর বাইরে — টেবিল-স্ক্রলের সাথে নড়ত না (iOS fixed-বাগ) */}
          {editImg && (
            <div className="m-3 rounded-xl border border-teal-200 bg-teal-50/40 p-4">
              <div className="mb-2 flex items-center justify-between">
                <p className="text-sm font-semibold text-teal-800">🖼️ ছবি ম্যানেজ — {editImg.title}</p>
                <button className={btn2} onClick={() => setEditImg(null)}>বন্ধ</button>
              </div>
              <ImageManager images={editImg.images} onChange={(imgs) => setEditImg((cur) => (cur ? { ...cur, images: imgs } : cur))} />
              <input
                ref={imgFileRef}
                type="file"
                accept="image/*"
                multiple
                className="hidden"
                onChange={(e) => { if (e.target.files?.length) void uploadImagesForEdit(e.target.files); e.target.value = '' }}
              />
              <div className="mt-2 flex flex-wrap gap-2">
                <button className={btn2} onClick={() => imgFileRef.current?.click()}>+ নতুন ছবি যোগ (একাধিক)</button>
                <button className={btn} disabled={busy} onClick={() => void saveProductImages()}>সেভ করুন ({editImg.images.length} ছবি)</button>
              </div>
              <p className="mt-1 text-xs text-neutral-500">যেকোনো ছবিতে ★ চাপলে সেটা ফিচার্ড/কভার হবে — স্টোরফ্রন্ট কার্ডে প্রথমেই দেখা যাবে।</p>
            </div>
          )}
          {editProd && (
            <div className="fixed inset-0 z-40 flex items-center justify-center bg-black/40 p-4" onClick={() => setEditProd(null)}>
              <div className="max-h-[85vh] w-full max-w-lg overflow-y-auto rounded-xl bg-white p-5" onClick={(e) => e.stopPropagation()}>
                <div className="mb-3 flex items-center justify-between">
                  <h2 className="font-bold">✎ প্রোডাক্ট সম্পাদনা — {editProd.title}</h2>
                  <button onClick={() => setEditProd(null)} className="text-neutral-400">✕</button>
                </div>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  <label className="text-xs font-semibold text-neutral-600 sm:col-span-2">প্রোডাক্টের নাম *<input className={`${input} mt-0.5 w-full`} value={editProdForm.title} onChange={(e) => setEditProdForm({ ...editProdForm, title: e.target.value })} /></label>
                  <label className="text-xs font-semibold text-neutral-600">ব্র্যান্ড<input className={`${input} mt-0.5 w-full`} placeholder="যেমন BRB, Walton" value={editProdForm.brand} onChange={(e) => setEditProdForm({ ...editProdForm, brand: e.target.value })} /></label>
                  <label className="text-xs font-semibold text-neutral-600">ক্যাটাগরি
                    <select className={`${input} mt-0.5 w-full`} value={editProdForm.categoryId} onChange={(e) => setEditProdForm({ ...editProdForm, categoryId: e.target.value })}>
                      <option value="">— নির্বাচন —</option>
                      {cats.filter((c) => c.isActive).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                    </select>
                  </label>
                  <label className="text-xs font-semibold text-neutral-600">বাজার দাম (রিটেইল)<input className={`${input} mt-0.5 w-full`} inputMode="numeric" value={editProdForm.retailPrice} onChange={(e) => setEditProdForm({ ...editProdForm, retailPrice: e.target.value })} /></label>
                  <label className="text-xs font-semibold text-neutral-600">আজকের দাম *<input className={`${input} mt-0.5 w-full`} inputMode="numeric" value={editProdForm.currentPrice} onChange={(e) => setEditProdForm({ ...editProdForm, currentPrice: e.target.value })} /></label>
                  <label className="text-xs font-semibold text-neutral-600">ফ্লোর (সর্বনিম্ন)<input className={`${input} mt-0.5 w-full`} inputMode="numeric" value={editProdForm.floorPrice} onChange={(e) => setEditProdForm({ ...editProdForm, floorPrice: e.target.value })} /></label>
                  <label className="text-xs font-semibold text-neutral-600">সিলিং (সর্বোচ্চ)<input className={`${input} mt-0.5 w-full`} inputMode="numeric" value={editProdForm.ceilingPrice} onChange={(e) => setEditProdForm({ ...editProdForm, ceilingPrice: e.target.value })} /></label>
                  <label className="text-xs font-semibold text-neutral-600">'X বিক্রি' শুরু-সংখ্যা (সোশ্যাল-প্রুফ বেসলাইন — অর্ডারে এর উপরেই বাস্তবে বাড়ে)<input className={`${input} mt-0.5 w-full`} inputMode="numeric" value={editProdForm.soldCount} onChange={(e) => setEditProdForm({ ...editProdForm, soldCount: e.target.value })} /></label>
                  <label className="text-xs font-semibold text-neutral-600 sm:col-span-2">বর্ণনা<textarea className={`${input} mt-0.5 w-full`} rows={3} value={editProdForm.description} onChange={(e) => setEditProdForm({ ...editProdForm, description: e.target.value })} /></label>
                </div>
                <p className="mt-2 rounded-lg bg-teal-50/60 px-2.5 py-2 text-[11px] text-teal-700">🎟 টোকেনে-বিক্রি এখন ডিল-স্কোপড — &apos;ফ্ল্যাশ ডিল&apos; ট্যাবে ডিল বানিয়ে <b>টোকেন-ডিল</b> টগল করলেই নির্বাচিত পণ্যের টোকেন-ফর্ম টোকেন-দামে চলবে (ডিল শেষ হলে টোকেন-ফর্ম অটো-গায়েব)।</p>
                <div className="mt-3 flex flex-wrap gap-2">
                  <button className={btn} disabled={busy || !editProdForm.title || !editProdForm.currentPrice} onClick={() => void saveEditProd()}>সেভ করুন</button>
                  <button className={btn2} onClick={() => setEditProd(null)}>বাতিল</button>
                </div>
                <p className="mt-2 text-[11px] text-neutral-400">দাম+ফ্লোর+সিলিং একসাথে সেভ হয় — floor ≤ আজকের দাম ≤ ceiling সার্ভারে যাচাই হয়। দাম কমলে ওয়াচকারীরা পুশ পাবেন।</p>
              </div>
            </div>
          )}
        </div>
      )}

      {/* ⚡ ফ্ল্যাশ ডিল — ক্যাম্পেইন বিল্ডার (নতুন ডিল তৈরি/সম্পাদনা + পণ্য-পিকার + চালু লিস্ট) */}
      {tab === 'deals' && (
        <div className="space-y-3">
          {dealLoadErr && (
            <p className="rounded-lg bg-red-50 px-3 py-2 text-sm font-semibold text-red-700" role="alert">⚠ {dealLoadErr} — ডিল তৈরি হলেও লিস্ট না-দেখালে এটাই কারণ হতে পারে</p>
          )}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-sm text-neutral-500">ফ্ল্যাশ ডিল ক্যাম্পেইন — নির্বাচিত পণ্যে ছাড়/ফ্রি-ডেলিভারি অফার; টোকেন-ডিল চালু করলে পণ্যের <b>টোকেন-ফর্ম</b> টোকেন-দামে ডিল-পেজে চলবে (অরিজিনাল স্বাভাবিক টাকায়-দামে সাইটেই থাকবে)।</p>
            <button className={btn} onClick={() => { if (!showDealForm) { resetDealForm(); setDealMsg(null) } setShowDealForm(!showDealForm) }}>{showDealForm ? 'ফর্ম বন্ধ' : '+ নতুন ডিল'}</button>
          </div>

          {showDealForm && (
            <div id="deal-form-card" className="rounded-xl border border-teal-200 bg-teal-50/50 p-4">
              <p className="mb-2 text-sm font-semibold">{editingDealId ? '✎ ডিল সম্পাদনা' : 'নতুন ডিল তৈরি'}</p>
              {dealMsg && (
                <p className={`mb-2 rounded-lg px-3 py-2 text-sm font-semibold ${dealMsg.ok ? 'bg-green-100 text-green-800' : 'bg-red-100 text-red-700'}`} role="status">{dealMsg.ok ? '✔ ' : '⚠ '}{dealMsg.text}</p>
              )}
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                <label className="text-xs font-semibold text-neutral-600 sm:col-span-2">ডিলের নাম *<input className={`${input} mt-0.5 w-full`} placeholder="যেমন: ঈদ ফ্ল্যাশ ডিল" value={dealForm.title} onChange={(e) => setDealForm({ ...dealForm, title: e.target.value })} /></label>
                <label className="text-xs font-semibold text-neutral-600">সাবটাইটেল<input className={`${input} mt-0.5 w-full`} placeholder="ছোট লাইন" value={dealForm.subtitle} onChange={(e) => setDealForm({ ...dealForm, subtitle: e.target.value })} /></label>
                <label className="text-xs font-semibold text-neutral-600">কাস্টম নোট — ডিল-পেজে দেখাবে<input className={`${input} mt-0.5 w-full`} value={dealForm.note} onChange={(e) => setDealForm({ ...dealForm, note: e.target.value })} /></label>
                <label className="text-xs font-semibold text-neutral-600">গিফট — যেমন &lsquo;সাথে ফ্রি ব্রেসলেট&rsquo;<input className={`${input} mt-0.5 w-full`} value={dealForm.gift} onChange={(e) => setDealForm({ ...dealForm, gift: e.target.value })} /></label>
                <label className="text-xs font-semibold text-neutral-600">মার্কেটিং মেসেজ<input className={`${input} mt-0.5 w-full`} value={dealForm.message} onChange={(e) => setDealForm({ ...dealForm, message: e.target.value })} /></label>
                <label className="text-xs font-semibold text-neutral-600">ছাড়ের ধরন
                  <select className={`${input} mt-0.5 w-full`} value={dealForm.discountType} onChange={(e) => setDealForm({ ...dealForm, discountType: e.target.value })}>
                    <option value="PERCENT">শতকরা ছাড় (%)</option>
                    <option value="FLAT">ফ্ল্যাট ছাড় (৳ কমবে)</option>
                  </select>
                </label>
                <label className="text-xs font-semibold text-neutral-600">ছাড়ের মান *<input className={`${input} mt-0.5 w-full`} inputMode="decimal" placeholder={dealForm.discountType === 'PERCENT' ? 'শতকরা ছাড় (%)' : 'ফ্ল্যাট ছাড় (৳ কমবে)'} value={dealForm.discountValue} onChange={(e) => setDealForm({ ...dealForm, discountValue: e.target.value })} /></label>
                <label className="text-xs font-semibold text-neutral-600">শুরু (ঐচ্ছিক)<input type="datetime-local" className={`${input} mt-0.5 w-full`} value={dealForm.startsAt} onChange={(e) => setDealForm({ ...dealForm, startsAt: e.target.value })} /></label>
                <label className="text-xs font-semibold text-neutral-600">শেষ (ঐচ্ছিক)<input type="datetime-local" className={`${input} mt-0.5 w-full`} value={dealForm.endsAt} onChange={(e) => setDealForm({ ...dealForm, endsAt: e.target.value })} /></label>
              </div>
              <div className="mt-2 flex flex-wrap gap-x-4 gap-y-2 text-xs font-semibold text-neutral-700">
                <label className="flex items-center gap-1.5"><input type="checkbox" checked={dealForm.freeDelivery} onChange={(e) => setDealForm((f) => ({ ...f, freeDelivery: e.target.checked }))} className="h-4 w-4 accent-teal-600" /> 🚚 ফ্রি ডেলিভারি (ডিলের পণ্যে)</label>
                <label className="flex items-center gap-1.5" title="নির্বাচিত পণ্যের টোকেন-ফর্ম টোকেন-দামে ডিল-এরিয়ায় চলবে; শুধু টোকেনে কেনা যাবে; অরিজিনাল টাকায়-দামে স্বাভাবিক লিস্টিংয়ে থাকবে; ডিল শেষ হলে টোকেন-ফর্ম গায়েব">
                  <input type="checkbox" checked={dealForm.tokenOnly} onChange={(e) => setDealForm((f) => ({ ...f, tokenOnly: e.target.checked }))} className="h-4 w-4 accent-amber-600" /> 🎟 টোকেন-ডিল — নির্বাচিত পণ্যের টোকেন-ফর্ম শুধু টোকেনে কেনা যাবে</label>
                <label className="flex items-center gap-1.5"><input type="checkbox" checked={dealForm.isActive} onChange={(e) => setDealForm((f) => ({ ...f, isActive: e.target.checked }))} className="h-4 w-4 accent-green-600" /> সাথে সাথে চালু</label>
              </div>

              {/* পণ্য নির্বাচন — সার্চ + ক্যাটাগরি + চেকবক্স লিস্ট */}
              <div className="mt-3 rounded-lg border border-amber-200 bg-amber-50/50 p-2.5">
                <p className="mb-2 text-xs font-bold text-amber-800">🛒 পণ্য নির্বাচন — কোন কোন পণ্যে এই ডিল চলবে (সর্বোচ্চ ১০০)</p>
                <div className="flex flex-wrap gap-2">
                  <input className={`${input} min-w-0 flex-1`} placeholder="পণ্যের নাম/ব্র্যান্ড সার্চ" value={dealSearch} onChange={(e) => setDealSearch(e.target.value)} />
                  <select className={input} value={dealCat} onChange={(e) => setDealCat(e.target.value)}>
                    <option value="">সব ক্যাটাগরি</option>
                    {cats.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                  </select>
                </div>
                <div className="mt-2 max-h-72 divide-y divide-neutral-100 overflow-y-auto rounded-xl border border-neutral-200 bg-white">
                  {dealPickerProducts.map((p) => {
                    const img = firstImg(p.imagesJson)
                    return (
                      <label key={p.id} className="flex cursor-pointer items-center gap-2 p-2 hover:bg-neutral-50">
                        <input type="checkbox" checked={dealForm.selectedIds.includes(p.id)} onChange={() => toggleDealProduct(p.id)} className="h-4 w-4 shrink-0 accent-teal-600" />
                        {img ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img src={img} alt={p.title} className="h-10 w-10 shrink-0 rounded object-cover" />
                        ) : (
                          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded bg-neutral-100 text-sm font-bold text-neutral-400">{(p.title || '?').slice(0, 1)}</span>
                        )}
                        <span className="min-w-0 flex-1 truncate text-sm">{p.title}</span>
                        {p.tokenOnly && <span className="rounded bg-amber-100 px-1 py-0.5 text-[10px] font-bold text-amber-700">🎟</span>}
                        <span className="shrink-0 text-xs font-bold text-teal-700">{taka(p.currentPrice)}</span>
                      </label>
                    )
                  })}
                  {dealPickerProducts.length === 0 && <p className="p-4 text-center text-xs text-neutral-400">কোনো পণ্য পাওয়া যায়নি</p>}
                </div>
                {dealForm.selectedIds.length > 0 && (
                  <div className="mt-2">
                    <p className="text-xs font-bold text-teal-700">নির্বাচিত: {bnNum(dealForm.selectedIds.length)}</p>
                    <div className="mt-1 flex flex-wrap gap-1.5">
                      {dealForm.selectedIds.map((id) => {
                        const p = products.find((x) => x.id === id)
                        return (
                          <span key={id} className="flex items-center gap-1 rounded-full bg-teal-100 px-2 py-0.5 text-xs text-teal-800">
                            {p?.title?.slice(0, 24) ?? id.slice(0, 10)}
                            <button onClick={() => toggleDealProduct(id)} className="text-teal-600 hover:text-teal-900" aria-label="নির্বাচন সরান">✕</button>
                          </span>
                        )
                      })}
                    </div>
                  </div>
                )}
              </div>

              {dealDisabledReasons.length > 0 && (
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {dealDisabledReasons.map((r) => (
                    <span key={r} className="rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-bold text-amber-800">⚠ {r}</span>
                  ))}
                </div>
              )}
              <button
                className={`${btn} mt-2 w-full sm:w-auto`}
                disabled={busy || dealDisabledReasons.length > 0}
                onClick={() => void saveDeal()}
              >{busy ? 'সেভ হচ্ছে…' : editingDealId ? 'ডিল আপডেট করুন' : 'ডিল তৈরি করুন'}</button>
            </div>
          )}

          {/* সফল সেভের পর ফর্ম বন্ধ হয় — সাফল্য-বার্তা লিস্টের উপরে দেখা যায় (ফর্মের ভিতরে থাকলে বন্ধ হয়ে যায়) */}
          {!showDealForm && dealMsg && (
            <p className={`rounded-lg px-3 py-2 text-sm font-semibold ${dealMsg.ok ? 'bg-green-100 text-green-800' : 'bg-red-100 text-red-700'}`} role="status">{dealMsg.ok ? '✔ ' : '⚠ '}{dealMsg.text}</p>
          )}

          {/* চালু ডিল লিস্ট */}
          <div className="space-y-3">
            <p className="text-sm font-semibold">চালু ডিল লিস্ট <span className="text-xs font-normal text-neutral-400">({bnNum(deals.length)})</span></p>
            {deals.map((d) => (
              <article key={d.id} className="rounded-xl border border-neutral-200 bg-white p-3 shadow-sm">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-bold">
                      ⚡ {d.title}
                      <span className={`ml-2 rounded-full px-2 py-0.5 text-[10px] font-bold ${d.isActive ? 'bg-green-100 text-green-700' : 'bg-neutral-100 text-neutral-500'}`}>{d.isActive ? 'চালু' : 'বন্ধ'}</span>
                    </p>
                    {d.subtitle && <p className="mt-0.5 text-xs text-neutral-500">{d.subtitle}</p>}
                    <div className="mt-1 flex flex-wrap items-center gap-1.5 text-xs">
                      <span className="rounded bg-red-100 px-1.5 py-0.5 font-bold text-red-600">{d.discountType === 'PERCENT' ? `-${Number(d.discountValue)}%` : `-৳${Number(d.discountValue)}`}</span>
                      {d.freeDelivery && <span className="rounded bg-teal-50 px-1.5 py-0.5 text-teal-700">🚚 ফ্রি ডেলিভারি</span>}
                      {d.tokenOnly && <span className="rounded bg-amber-100 px-1.5 py-0.5 text-amber-700">🎟 টোকেন-অনলি</span>}
                      <span className="text-neutral-600">পণ্য: {bnNum(d.items?.length ?? 0)}ট</span>
                      {d.endsAt && <span className="text-neutral-400">শেষ: {bnTime(d.endsAt)}</span>}
                    </div>
                    {(d.note || d.gift || d.message) && (
                      <p className="mt-0.5 text-xs text-neutral-400">{[d.gift ? `🎁 ${d.gift}` : '', d.note ?? '', d.message ?? ''].filter(Boolean).join(' · ')}</p>
                    )}
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    <button className={btn} disabled={busy} onClick={() => void toggleDeal(d)}>{d.isActive ? 'বন্ধ' : 'চালু'}</button>
                    <button className={btn2} onClick={() => editDeal(d)}>✎ সম্পাদনা</button>
                    <button className={`${btn2} text-red-600`} onClick={() => void deleteDeal(d)}>🗑 মুছুন</button>
                  </div>
                </div>
                {(d.items ?? []).length > 0 && (
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {(d.items ?? []).slice(0, 6).map((it) => {
                      const img = firstImg(it.product?.imagesJson)
                      return img ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img key={it.id} src={img} alt={it.product?.title ?? ''} className="h-10 w-10 rounded object-cover" />
                      ) : (
                        <span key={it.id} className="flex h-10 w-10 items-center justify-center rounded bg-neutral-100 text-xs text-neutral-400">📦</span>
                      )
                    })}
                    {(d.items?.length ?? 0) > 6 && <span className="flex h-10 items-center text-xs text-neutral-400">+{bnNum((d.items?.length ?? 0) - 6)}</span>}
                  </div>
                )}
              </article>
            ))}
            {deals.length === 0 && <p className="rounded-xl border border-dashed border-neutral-300 p-8 text-center text-sm text-neutral-500">কোনো ডিল নেই — উপরের &lsquo;+ নতুন ডিল&rsquo; থেকে তৈরি করুন</p>}
          </div>
        </div>
      )}

      {/* রিভিউ মডারেশন */}
      {tab === 'reviews' && (
        <div className="space-y-3">
          <p className="text-sm text-neutral-500">কাস্টমারদের রিভিউ — অনুপযুক্ত হলে লুকান (স্টোরে সাথে সাথে অদৃশ্য হবে)।</p>
          {adminReviews.length === 0 && (
            <div className="rounded-xl border border-dashed border-neutral-300 p-8 text-center text-sm text-neutral-500">এখনো কোনো রিভিউ নেই</div>
          )}
          {/* প্রশ্ন-উত্তর মডারেশন */}
          <div className="mt-2 flex items-center justify-between">
            <h3 className="text-sm font-bold">প্রশ্ন-উত্তর মডারেশন <span className="text-xs font-normal text-neutral-400">({adminQuestions.length.toLocaleString('bn-BD')})</span></h3>
            <button className={btn2} onClick={() => void loadQuestions()}>প্রশ্ন লোড</button>
          </div>
          <p className="text-xs text-neutral-500">কাস্টমারের প্রশ্নে সরাসরি পণ্য পেজেই উত্তর দেওয়া যায় (নিচের বক্সে লিখে Enter)। অনুপযুক্ত হলে &quot;লুকান&quot; চাপুন — প্রশ্নটি তখন শুধু প্রশ্নকর্তা নিজে দেখবে, অন্য কাস্টমার দেখবে না।</p>
          {adminQuestions.length === 0 && (
            <div className="rounded-xl border border-dashed border-neutral-300 p-6 text-center text-sm text-neutral-400">কোনো প্রশ্ন নেই — প্রশ্ন লোড চাপুন</div>
          )}
          {adminQuestions.map((qq) => (
            <article key={qq.id} className={`rounded-xl border bg-white p-4 shadow-sm ${qq.isActive ? 'border-neutral-200' : 'border-red-200 bg-red-50/40'}`}>
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-semibold">
                    {qq.product?.title ?? 'প্রোডাক্ট'}
                    {!qq.isActive && <span className="ml-2 rounded bg-red-100 px-1.5 py-0.5 text-[10px] font-bold text-red-600">লুকানো</span>}
                  </p>
                  <p className="mt-1 text-sm text-neutral-700"><b>প্রশ্ন:</b> {qq.question}</p>
                  <p className="mt-0.5 text-xs text-neutral-400">{qq.user?.name ?? '—'} ({qq.user?.phone}) · {new Date(qq.createdAt).toLocaleDateString('bn-BD')}</p>
                  {qq.answers.map((a) => (
                    <p key={a.id} className="mt-1.5 rounded-lg bg-teal-50 px-2.5 py-1.5 text-xs text-neutral-700">
                      <b className="text-teal-700">{a.user?.name}:</b> {a.answer}
                    </p>
                  ))}
                  {/* ইনলাইন উত্তর — প্যানেল থেকেই সরাসরি উত্তর (কাস্টমার দেখবে 'রিজকো স্টাফ') */}
                  <div className="mt-2 flex items-center gap-2">
                    <input
                      value={answerDrafts[qq.id] ?? ''}
                      onChange={(e) => setAnswerDrafts((d) => ({ ...d, [qq.id]: e.target.value }))}
                      onKeyDown={(e) => { if (e.key === 'Enter') void answerQuestion(qq.id) }}
                      placeholder="উত্তর লিখে Enter চাপুন…"
                      className="w-full rounded-lg border border-neutral-300 px-3 py-2 text-xs outline-none focus:border-teal-500"
                    />
                    <button className={btn} disabled={!(answerDrafts[qq.id] ?? '').trim()} onClick={() => void answerQuestion(qq.id)}>উত্তর দিন</button>
                  </div>
                </div>
                <div className="flex gap-1.5">
                  {qq.isActive ? (
                    <button className={`${btn2} text-red-600`} onClick={() => void toggleQuestion(qq.id, false)}>লুকান</button>
                  ) : (
                    <button className={btn2} onClick={() => void toggleQuestion(qq.id, true)}>চালু করুন</button>
                  )}
                  <a className={btn2} href={`/product/${qq.product?.slug ?? ''}`} target="_blank" rel="noreferrer">পেজে যান</a>
                </div>
              </div>
            </article>
          ))}
          {adminReviews.map((r) => (
            <article key={r.id} className={`rounded-xl border bg-white p-4 shadow-sm ${r.isActive ? 'border-neutral-200' : 'border-red-200 bg-red-50/40'}`}>
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-semibold">
                    {r.product?.title ?? 'প্রোডাক্ট'}
                    <span className="ml-2 text-amber-500">{'★'.repeat(r.rating)}{'☆'.repeat(5 - r.rating)}</span>
                    {!r.isActive && <span className="ml-2 rounded bg-red-100 px-1.5 py-0.5 text-[10px] font-bold text-red-600">লুকানো</span>}
                    {r.isVerifiedPurchase && <span className="ml-1 rounded bg-green-100 px-1.5 py-0.5 text-[10px] font-bold text-green-700">ভেরিফায়েড ক্রয়</span>}
                  </p>
                  <p className="mt-0.5 text-xs text-neutral-400">{r.user?.name ?? '—'} ({r.user?.phone}) · {new Date(r.createdAt).toLocaleDateString('bn-BD')}</p>
                  {r.comment && <p className="mt-1 text-sm text-neutral-600">{r.comment}</p>}
                  {/* ছবি-সহ রিভিউ — imagesJson আসলে JSON-স্ট্রিং (কাস্টমার POST-এ stringify করে);
                      আগে Array.isArray('[]') সবসময় false — মডারেশনে কোনো ছবিই দেখা যেত না */}
                  {reviewImages(r.imagesJson).length > 0 && (
                    <div className="mt-2 flex flex-wrap gap-2">
                      {reviewImages(r.imagesJson).map((u) => (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img key={u} src={u} alt="রিভিউ ছবি" className="h-16 w-16 rounded-lg border border-neutral-200 object-cover" onError={(e) => { e.currentTarget.style.display = 'none' }} />
                      ))}
                    </div>
                  )}
                </div>
                <div className="flex gap-1.5">
                  {r.isActive ? (
                    <button className={`${btn2} text-red-600`} onClick={() => void toggleReview(r.id, false)}>লুকান</button>
                  ) : (
                    <button className={btn2} onClick={() => void toggleReview(r.id, true)}>চালু করুন</button>
                  )}
                </div>
              </div>
            </article>
          ))}
        </div>
      )}

      {tab === 'demand' && (
        <div className="rounded-xl border border-neutral-200 bg-white p-4 shadow-sm">
          <p className="mb-2 text-sm font-semibold">কাস্টমাররা যা চেয়েছে — সোর্সিং প্রায়োরিটি (§৫.৭)</p>
          <ul className="divide-y divide-neutral-100">
            {demands.map((d, i) => (
              <li key={String(d.id ?? i)} className="flex items-center justify-between py-2 text-sm">
                <span>{String(d.keyword)} <span className="text-xs text-neutral-400">· {String(d.status)}</span></span>
                <span className="text-xs font-medium text-teal-700">{String(d.requestCount)} চাহিদা · স্কোর {Number(d.score).toFixed(0)}</span>
              </li>
            ))}
            {demands.length === 0 && <li className="py-6 text-center text-sm text-neutral-400">এখনো কোনো চাহিদা নেই</li>}
          </ul>
        </div>
      )}

      {tab === 'push' && (
        <div className="rounded-xl border border-neutral-200 bg-white p-4 shadow-sm">
          <p className="mb-2 text-sm font-semibold">পুশ কম্পোজার (§৫.১০)</p>
          <div className="space-y-2">
            <input className={`${input} w-full`} placeholder="শিরোনাম (যেমন: আজকের পাইকারি দাম)" value={pushForm.title} onChange={(e) => setPushForm({ ...pushForm, title: e.target.value })} />
            <textarea className={`${input} w-full`} rows={2} placeholder="বার্তা" value={pushForm.body} onChange={(e) => setPushForm({ ...pushForm, body: e.target.value })} />
            <div className="flex gap-2">
              <select className={input} value={pushForm.priority} onChange={(e) => setPushForm({ ...pushForm, priority: e.target.value })}>
                <option value="NORMAL">NORMAL</option><option value="HIGH">HIGH (নীরব-সময় ভাঙে)</option><option value="LOW">LOW</option>
              </select>
              <input className={`${input} flex-1`} placeholder="নির্দিষ্ট userId (কমা-আলাদা; খালি = সবাই)" value={pushForm.userIds} onChange={(e) => setPushForm({ ...pushForm, userIds: e.target.value })} />
            </div>
            <button className={btn} onClick={() => void sendPush()} disabled={busy || !pushForm.title || !pushForm.body}>পাঠান</button>
            <p className="text-xs text-neutral-400">দিনে ইউজারপ্রতি সর্বোচ্চ ২-৩টি মার্কেটিং পুশ; ২২:০০–৮:০০ (ঢাকা) এ HIGH ছাড়া পাঠানো হয় না — সকাল ৮টায় শিডিউল হবে।</p>
          </div>
        </div>
      )}

      {/* বাকি খাতা ট্যাব বাদ — পেমেন্ট এখন শুধু COD/ওয়ালেট */}

      {tab === 'audit' && (
        <div className="overflow-hidden rounded-xl border border-neutral-200 bg-white shadow-sm">
          <p className="border-b border-neutral-100 p-3 text-sm font-semibold">অডিট লগ (append-only — কে কী করেছে, কবে)</p>
          <div className="max-h-[65vh] overflow-auto">
            <table className="min-w-[480px] w-full text-sm">
              <thead className="bg-neutral-50 text-left text-xs text-neutral-500">
                <tr><th className="p-3">সময়</th><th className="p-3">কে</th><th className="p-3">কাজ</th><th className="p-3">টার্গেট</th></tr>
              </thead>
              <tbody>
                {auditLogs.map((l) => (
                  <tr key={l.id} className="border-t border-neutral-100">
                    <td className="p-3 text-xs text-neutral-500">{bnTime(l.createdAt)}</td>
                    <td className="p-3 text-xs">{l.actor?.name ?? '—'} <span className="text-neutral-400">({roleBn(l.actor?.role)})</span></td>
                    <td className="p-3"><span className="rounded bg-neutral-100 px-1.5 py-0.5 font-mono text-xs">{l.action}</span></td>
                    <td className="p-3 text-xs text-neutral-500">{l.entityType ? `${l.entityType} ${(l.entityId ?? '').slice(0, 10)}` : '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {auditLogs.length === 0 && <p className="p-8 text-center text-sm text-neutral-400">কোনো অডিট লগ নেই</p>}
          </div>
        </div>
      )}

      {tab === 'reports' && (
        <div className="space-y-3">
          {!report ? (
            <p className="rounded-xl border border-dashed border-neutral-300 p-8 text-center text-sm text-neutral-500">লোড হচ্ছে…</p>
          ) : (
            <>
              <div className="grid grid-cols-2 gap-2 md:grid-cols-4">
                {([['আজকের অর্ডার', report.ordersToday, ''], ['৭ দিনের অর্ডার', report.orders7d, ''], ['৩০ দিনের অর্ডার', report.orders30d, ''], ['৩০ দিনে রেভিনিউ (ডেলিভারি)', Number(report.revenue30d), '']] as const).map(([l, v]) => (
                  <div key={String(l)} className="rounded-xl border border-neutral-200 bg-white p-3 shadow-sm"><p className="text-xs text-neutral-500">{l}</p><p className="text-lg font-bold text-teal-700">{typeof v === 'number' && String(l).includes('রেভিনিউ') ? taka(v) : String(v)}</p></div>
                ))}
                <div className="rounded-xl border border-neutral-200 bg-white p-3 shadow-sm"><p className="text-xs text-neutral-500">অপেক্ষমাণ অর্ডার</p><p className="text-lg font-bold text-amber-600">{report.pendingOrders}</p></div>
                <div className="rounded-xl border border-neutral-200 bg-white p-3 shadow-sm"><p className="text-xs text-neutral-500">কাস্টমার</p><p className="text-lg font-bold">{report.customers}</p></div>
                <div className="rounded-xl border border-neutral-200 bg-white p-3 shadow-sm"><p className="text-xs text-neutral-500">সচল প্রোডাক্ট</p><p className="text-lg font-bold">{report.activeProducts}</p></div>
                <div className="rounded-xl border border-neutral-200 bg-white p-3 shadow-sm"><p className="text-xs text-neutral-500">কুপন ছাড় (৩০ দিন)</p><p className="text-lg font-bold text-neutral-700">{taka(Number(report.couponDiscount30d))}</p></div>
              </div>
              <div className="rounded-xl border border-neutral-200 bg-white p-4 shadow-sm">
                <p className="mb-2 text-sm font-semibold">টপ বিক্রি প্রোডাক্ট (৩০ দিন)</p>
                <ul className="divide-y divide-neutral-100">
                  {report.topProducts.map((t) => (
                    <li key={t.name} className="flex items-center justify-between py-2 text-sm"><span>{t.name}</span><span className="text-xs font-medium text-teal-700">{t.qty} ইউনিট · {taka(t.amount)}</span></li>
                  ))}
                  {report.topProducts.length === 0 && <li className="py-4 text-center text-sm text-neutral-400">এখনো বিক্রি নেই</li>}
                </ul>
              </div>
              {report.lowStock.length > 0 && (
                <div className="rounded-xl border border-red-200 bg-red-50 p-4 shadow-sm">
                  <p className="mb-2 text-sm font-semibold text-red-700">স্টক কম (রিঅর্ডার করুন)</p>
                  <ul className="text-sm text-red-800">
                    {report.lowStock.map((v) => <li key={v.sku} className="py-0.5">{v.product.title} — {v.unitName}: {v.stockQty} (সীমা {v.lowStockThreshold})</li>)}
                  </ul>
                </div>
              )}
              <div className="rounded-xl border border-neutral-200 bg-white p-4 shadow-sm">
                {/* সেলস চার্ট — রেভিনিউ (বার) + অর্ডার-সংখ্যা (লাইন), ৭/১৪/৩০ দিন */}
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                  <p className="text-sm font-semibold">দৈনিক বিক্রি-গ্রাফ — রেভিনিউ ও অর্ডার</p>
                  <div className="flex gap-1">
                    {[7, 14, 30].map((r) => (
                      <button
                        key={r}
                        onClick={() => { setReportRange(r); void loadReport(r) }}
                        className={`rounded-lg px-2.5 py-1 text-xs font-bold ${reportRange === r ? 'bg-teal-600 text-white' : 'border border-neutral-300 text-neutral-600 hover:bg-neutral-50'}`}
                      >{bnNum(r)} দিন</button>
                    ))}
                  </div>
                </div>
                <p className="mb-2 text-xs text-neutral-500">
                  মোট রেভিনিউ (ডেলিভারি): <b className="text-teal-700">{taka(Number(report.chartRevenue ?? 0))}</b> · মোট অর্ডার: <b className="text-orange-600">{bnNum(Number(report.chartOrders ?? 0))}</b>
                </p>
                <SalesChart data={report.dailySales} />
                <div className="mt-2 flex items-center gap-4 text-[11px] text-neutral-500">
                  <span className="flex items-center gap-1"><span className="h-2.5 w-3 rounded-sm bg-teal-500" /> রেভিনিউ (ডেলিভারি)</span>
                  <span className="flex items-center gap-1"><span className="h-0.5 w-4 bg-orange-500" /> অর্ডার-সংখ্যা</span>
                </div>
              </div>
            </>
          )}
        </div>
      )}

      {tab === 'categories' && (
        <div className="space-y-3">
          <div className="rounded-xl border border-teal-200 bg-teal-50/50 p-4">
            <p className="mb-2 text-sm font-semibold">নতুন ক্যাটাগরি</p>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 md:grid-cols-4">
              <input className={input} placeholder="নাম * (যেমন ইলেকট্রিক্যাল)" value={catForm.name} onChange={(e) => setCatForm({ ...catForm, name: e.target.value })} />
              <input className={input} placeholder="slug (খালি = অটো)" value={catForm.slug} onChange={(e) => setCatForm({ ...catForm, slug: e.target.value })} />
              <select className={input} value={catForm.deliveryGroup} onChange={(e) => setCatForm({ ...catForm, deliveryGroup: e.target.value })}>
                <option value="REGULAR">REGULAR (সাধারণ)</option><option value="HEAVY">HEAVY (ভারী)</option><option value="FRAGILE">FRAGILE (ভঙ্গুর)</option><option value="FOOD">FOOD (খাদ্য)</option>
              </select>
              <input className={input} placeholder="ক্রম" inputMode="numeric" value={catForm.sortOrder} onChange={(e) => setCatForm({ ...catForm, sortOrder: e.target.value })} />
            </div>
            <button className={`${btn} mt-2`} disabled={busy || !catForm.name} onClick={async () => {
              setBusy(true)
              try {
                await apiFetch('/api/admin/categories', { body: { name: catForm.name, ...(catForm.slug ? { slug: catForm.slug } : {}), deliveryGroup: catForm.deliveryGroup, sortOrder: Number(catForm.sortOrder) || 0 } })
                setMsg('ক্যাটাগরি তৈরি হয়েছে ✔'); setCatForm({ name: '', slug: '', deliveryGroup: 'REGULAR', sortOrder: '0' }); await loadCats()
              } catch (e) { setMsg(e instanceof ApiError ? e.message : 'ব্যর্থ') }
              setBusy(false); setTimeout(() => setMsg(null), 3000)
            }}>তৈরি করুন</button>
          </div>
          <div className="overflow-x-auto rounded-xl border border-neutral-200 bg-white shadow-sm">
            <table className="min-w-[480px] w-full text-sm">
              <thead className="bg-neutral-50 text-left text-xs text-neutral-500"><tr><th className="p-3">ক্যাটাগরি</th><th className="p-3">গ্রুপ</th><th className="p-3">প্রোডাক্ট</th><th className="p-3">অবস্থা</th><th className="p-3"></th></tr></thead>
              <tbody>
                {cats.map((c) => (
                  <tr key={c.id} className="border-t border-neutral-100">
                    <td className="p-3 font-medium">{c.name}<br /><span className="text-xs text-neutral-400">{c.slug} · ক্রম {c.sortOrder}</span></td>
                    <td className="p-3 text-xs">{deliveryGroupBn(c.deliveryGroup)}</td>
                    <td className="p-3 text-xs">{c.productCount ?? 0}</td>
                    <td className="p-3 text-xs">{c.isActive ? <span className="text-green-700">সচল</span> : <span className="text-neutral-400">বন্ধ</span>}</td>
                    <td className="p-3"><button className={btn2} onClick={async () => {
                      try { await apiFetch('/api/admin/categories', { method: 'PATCH', body: { id: c.id, isActive: !c.isActive } }); await loadCats() } catch (e) { setMsg(e instanceof ApiError ? e.message : 'ব্যর্থ'); setTimeout(() => setMsg(null), 2500) }
                    }}>{c.isActive ? 'বন্ধ করুন' : 'চালু করুন'}</button></td>
                  </tr>
                ))}
                {cats.length === 0 && <tr><td colSpan={5} className="p-6 text-center text-sm text-neutral-400">কোনো ক্যাটাগরি নেই</td></tr>}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === 'users' && (
        <div className="space-y-3">
          {/* নতুন ইউজার তৈরি — যেকোনো রোল (admin/super_admin) */}
          {canSeePass && (
            <div className="rounded-xl border border-teal-200 bg-teal-50/50 p-4">
              <button className="mb-1 text-sm font-semibold text-teal-800" onClick={() => setShowNewUser(!showNewUser)}>
                {showNewUser ? '▾ নতুন ইউজার ফর্ম বন্ধ করুন' : '▸ + নতুন ইউজার (customer/rider/staff/manager/admin)'}
              </button>
              {showNewUser && (
                <div className="mt-2 space-y-2">
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 md:grid-cols-2 lg:grid-cols-5">
                    <input className={input} placeholder="নাম *" value={newUser.name} onChange={(e) => setNewUser({ ...newUser, name: e.target.value })} />
                    <input className={input} placeholder="ফোন * (01712345678)" inputMode="numeric" value={newUser.phone} onChange={(e) => setNewUser({ ...newUser, phone: e.target.value })} />
                    <input className={input} placeholder="পাসওয়ার্ড * (≥ ৮ অক্ষর)" value={newUser.password} onChange={(e) => setNewUser({ ...newUser, password: e.target.value })} />
                    <select className={input} value={newUser.role} onChange={(e) => setNewUser({ ...newUser, role: e.target.value })}>
                      {['customer', 'rider', 'staff_sales', 'staff_warehouse', 'manager', 'admin', 'super_admin'].map((r) => <option key={r} value={r}>{roleBn(r)}</option>)}
                    </select>
                  </div>
                  <button className={btn} disabled={busy || !newUser.name || !newUser.phone || newUser.password.length < 8} onClick={async () => {
                    setBusy(true)
                    try {
                      await apiFetch('/api/admin/users', { body: { name: newUser.name, phone: newUser.phone, password: newUser.password, role: newUser.role } })
                      setMsg(`ইউজার তৈরি হয়েছে ✔ (${roleBn(newUser.role)}) — ফোন: ${newUser.phone}`)
                      setNewUser({ name: '', phone: '', password: '', role: 'rider' })
                      setShowNewUser(false)
                      await loadUsers(userSearch, userRole)
                    } catch (e) { setMsg(e instanceof ApiError ? e.message : 'ব্যর্থ') }
                    setBusy(false); setTimeout(() => setMsg(null), 4000)
                  }}>ইউজার তৈরি করুন</button>
                </div>
              )}
            </div>
          )}

          <div className="flex flex-wrap gap-2 rounded-xl border border-neutral-200 bg-white p-3 shadow-sm">
            <input className={input} placeholder="নাম/ফোন/রেফারেল কোড সার্চ" value={userSearch} onChange={(e) => setUserSearch(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') void loadUsers(userSearch, userRole) }} />
            <select className={input} value={userRole} onChange={(e) => { setUserRole(e.target.value); void loadUsers(userSearch, e.target.value) }}>
              <option value="">সব রোল</option>
              {['customer', 'rider', 'staff_sales', 'staff_warehouse', 'manager', 'admin', 'super_admin'].map((r) => <option key={r} value={r}>{roleBn(r)}</option>)}
            </select>
            <button className={btn2} onClick={() => void loadUsers(userSearch, userRole)}>সার্চ</button>
            <label className="flex items-center gap-1 text-xs text-neutral-500"><input type="checkbox" onChange={(e) => { const url = e.target.checked ? '?includeBlocked=1&take=100' : '?take=100'; apiFetch<{ users: UserRow[] }>('/api/admin/users' + url).then((r) => setUsers(r.users ?? [])).catch(() => {}) }} /> ব্লকড-ও দেখাও</label>
          </div>
          <div className="overflow-x-auto rounded-xl border border-neutral-200 bg-white shadow-sm">
            <table className="min-w-[760px] w-full text-sm">
              <thead className="bg-neutral-50 text-left text-xs text-neutral-500"><tr><th className="p-3">ইউজার</th>{canSeePass && <th className="p-3">পাসওয়ার্ড</th>}<th className="p-3">রোল</th><th className="p-3">টোকেন</th><th className="p-3">অবস্থা</th><th className="p-3">অ্যাকশন</th></tr></thead>
              <tbody>
                {users.map((u) => (
                  <tr key={u.id} className="border-t border-neutral-100">
                    <td className="p-3">
                      {editUser?.id === u.id ? (
                        <div className="space-y-1">
                          <input className={`${input} w-36 text-xs`} value={editUser.name} onChange={(e) => setEditUser({ ...editUser, name: e.target.value })} />
                          <input className={`${input} w-36 text-xs`} value={editUser.phone} onChange={(e) => setEditUser({ ...editUser, phone: e.target.value })} />
                          <div className="flex gap-1">
                            <button className={btn} onClick={async () => {
                              try { await apiFetch('/api/admin/users', { method: 'PATCH', body: { id: u.id, action: 'edit', name: editUser.name, phone: editUser.phone } }); setMsg('ইউজার এডিট হয়েছে ✔'); await loadUsers(userSearch, userRole) } catch (er) { setMsg(er instanceof ApiError ? er.message : 'ব্যর্থ') }
                              setEditUser(null); setTimeout(() => setMsg(null), 2500)
                            }}>সেভ</button>
                            <button className={btn2} onClick={() => setEditUser(null)}>বাতিল</button>
                          </div>
                        </div>
                      ) : (
                        <>
                          <span className="font-medium">{u.name}</span><br />
                          <span className="text-xs text-neutral-500">{u.phone} · {u.referralCode ?? ''}</span>
                        </>
                      )}
                    </td>
                    {canSeePass && (
                      <td className="p-3">
                        {passEdit?.id === u.id ? (
                          <div className="flex gap-1">
                            <input className={`${input} w-28 text-xs`} placeholder="নতুন পাসওয়ার্ড" value={passEdit.value} onChange={(e) => setPassEdit({ id: u.id, value: e.target.value })} />
                            <button className={btn} disabled={passEdit.value.length < 8} onClick={async () => {
                              try { await apiFetch('/api/admin/users', { method: 'PATCH', body: { id: u.id, action: 'setPassword', password: passEdit.value } }); setMsg('পাসওয়ার্ড বদল হয়েছে ✔ — ইউজারের সব সেশন লগআউট'); await loadUsers(userSearch, userRole) } catch (er) { setMsg(er instanceof ApiError ? er.message : 'ব্যর্থ') }
                              setPassEdit(null); setTimeout(() => setMsg(null), 4000)
                            }}>সেভ</button>
                            <button className={btn2} onClick={() => setPassEdit(null)}>×</button>
                          </div>
                        ) : (
                          <div className="flex items-center gap-1">
                            <span className="font-mono text-xs">{showPass[u.id] ? (revealedPw[u.id] ?? '—') : '••••••••'}</span>
                            <button
                              className="rounded border border-neutral-200 px-2.5 py-1.5 text-xs text-neutral-500 hover:bg-neutral-50"
                              title="দেখাও/গোপন (প্রতি রিভিল অডিট হয়)"
                              onClick={async () => {
                                if (showPass[u.id]) { setShowPass((s) => ({ ...s, [u.id]: false })); return }
                                try {
                                  const r = await apiFetch<{ password: string }>('/api/admin/users', { method: 'PATCH', body: { id: u.id, action: 'revealPassword' } })
                                  setRevealedPw((m) => ({ ...m, [u.id]: r.password }))
                                  setShowPass((s) => ({ ...s, [u.id]: true }))
                                } catch (er) { setMsg(er instanceof ApiError ? er.message : 'রিভিল ব্যর্থ'); setTimeout(() => setMsg(null), 3000) }
                              }}
                            >{showPass[u.id] ? '🙈' : '👁'}</button>
                            {revealedPw[u.id] && (
                              <button className="rounded border border-teal-200 px-2.5 py-1.5 text-xs text-teal-600 hover:bg-teal-50" title="কপি" onClick={() => { void navigator.clipboard?.writeText(revealedPw[u.id] ?? ''); setMsg('পাসওয়ার্ড কপি হয়েছে'); setTimeout(() => setMsg(null), 2000) }}>📋</button>
                            )}
                            <button className="rounded border border-teal-300 px-2.5 py-1.5 text-xs font-semibold text-teal-700 hover:bg-teal-50" onClick={() => setPassEdit({ id: u.id, value: '' })}>বদল</button>
                          </div>
                        )}
                      </td>
                    )}
                    <td className="p-3">
                      <select className={`${input} text-xs`} value={u.role} onChange={async (e) => {
                        try { await apiFetch('/api/admin/users', { method: 'PATCH', body: { id: u.id, action: 'changeRole', role: e.target.value } }); setMsg('রোল বদল হয়েছে ✔'); await loadUsers(userSearch, userRole) } catch (er) { setMsg(er instanceof ApiError ? er.message : 'ব্যর্থ') }
                        setTimeout(() => setMsg(null), 2500)
                      }}>
                        {['customer', 'rider', 'staff_sales', 'staff_warehouse', 'manager', 'admin', 'super_admin'].map((r) => <option key={r} value={r}>{roleBn(r)}</option>)}
                      </select>
                    </td>
                    <td className="p-3">
                      {pointsEdit?.id === u.id ? (
                        <div className="flex gap-1">
                          <input className={`${input} w-20 text-xs`} placeholder="± টোকেন" value={pointsEdit.value} onChange={(e) => setPointsEdit({ id: u.id, value: e.target.value.replace(/[^\d-]/g, '') })} />
                          <button className={btn} onClick={async () => {
                            try { await apiFetch('/api/admin/users', { method: 'PATCH', body: { id: u.id, action: 'adjustPoints', points: Number(pointsEdit.value), note: 'অ্যাডমিন সমন্বয়', idemKey: Math.random().toString(36).slice(2) + Date.now().toString(36) } }); setMsg('টোকেন সমন্বয় হয়েছে ✔'); await loadUsers(userSearch, userRole) } catch (er) { setMsg(er instanceof ApiError ? er.message : 'ব্যর্থ') }
                            setPointsEdit(null); setTimeout(() => setMsg(null), 2500)
                          }}>সেভ</button>
                          <button className={btn2} onClick={() => setPointsEdit(null)}>×</button>
                        </div>
                      ) : (
                        <div className="flex items-center gap-1">
                          <span className="font-semibold text-amber-700">{(u.pointsBalance ?? 0).toLocaleString('bn-BD')}</span>
                          <button className="text-xs text-teal-700 hover:underline" title="টোকেন বাড়ান/কমান (+50 / −50)" onClick={() => setPointsEdit({ id: u.id, value: '' })}>±</button>
                        </div>
                      )}
                    </td>
                    <td className="p-3 text-xs">
                      {u.isBlocked ? <span className="text-red-600">ব্লকড{u.blockedReason ? ` — ${u.blockedReason}` : ''}</span> : u.isVerified ? <span className="text-green-700">ভেরিফায়েড</span> : <span className="text-amber-600">অযাচাইকৃত</span>}
                    </td>
                    <td className="p-3">
                      <div className="flex flex-wrap gap-1">
                        <button className={`${btn2} ${u.isBlocked ? 'text-green-700' : 'text-red-600'}`} onClick={async () => {
                          try { await apiFetch('/api/admin/users', { method: 'PATCH', body: { id: u.id, action: u.isBlocked ? 'unblock' : 'block' } }); setMsg(u.isBlocked ? 'আনব্লক হয়েছে ✔' : 'ব্লক হয়েছে ✔'); await loadUsers(userSearch, userRole) } catch (er) { setMsg(er instanceof ApiError ? er.message : 'ব্যর্থ') }
                          setTimeout(() => setMsg(null), 2500)
                        }}>{u.isBlocked ? 'আনব্লক' : 'ব্লক'}</button>
                        {!u.isBlocked && <button className={btn2} onClick={() => setEditUser({ id: u.id, name: u.name, phone: u.phone })}>এডিট</button>}
                        {!u.isBlocked && <button className={btn2} onClick={() => setLocUser({ id: u.id, name: u.name, phone: u.phone })}>📍 লোকেশন</button>}
                        {canSeePass && u.role !== 'super_admin' && u.id !== user?.id && (
                          <button className={`${btn2} text-red-600`} onClick={async () => {
                            if (!window.confirm(`${u.name} (${u.phone}) ডিলিট করতে চান? অর্ডার/হিসাব থাকলে ডিলিট হবে না — ব্লক করুন।`)) return
                            try { await apiFetch('/api/admin/users', { method: 'PATCH', body: { id: u.id, action: 'delete' } }); setMsg('ইউজার ডিলিট হয়েছে ✔'); await loadUsers(userSearch, userRole) } catch (er) { setMsg(er instanceof ApiError ? er.message : 'ব্যর্থ') }
                            setTimeout(() => setMsg(null), 5000)
                          }}>ডিলিট</button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
                {users.length === 0 && <tr><td colSpan={canSeePass ? 7 : 6} className="p-6 text-center text-sm text-neutral-400">কোনো ইউজার পাওয়া যায়নি</td></tr>}
              </tbody>
            </table>
          </div>
          {locUser && (
            <div className="rounded-xl border border-teal-200 bg-teal-50/40 p-4">
              <div className="mb-2 flex items-center justify-between">
                <p className="text-sm font-semibold text-teal-800">📍 ঠিকানা বসান — {locUser.name} ({locUser.phone})</p>
                <button className={btn2} onClick={() => setLocUser(null)}>বন্ধ</button>
              </div>
              <div className="grid gap-2 md:grid-cols-2">
                <input className={input} placeholder="লেবেল (বাড়ি/দোকান)" value={locForm.label} onChange={(e) => setLocForm({ ...locForm, label: e.target.value })} />
                <input className={input} placeholder="ঠিকানা (ম্যাপ থেকে অটো-আসে)" value={locForm.address} onChange={(e) => setLocForm({ ...locForm, address: e.target.value })} />
              </div>
              <div className="mt-2">
                <MapPicker lat={locForm.lat} lng={locForm.lng} onChange={(la, ln, opts) => setLocForm((prev) => ({ ...prev, lat: la, lng: ln, ...(opts?.forceAddress ? { address: opts.forceAddress } : opts?.autoAddress && !prev.address.trim() ? { address: opts.autoAddress } : {}) }))} height={240} />
              </div>
              <button className={`${btn} mt-2 w-full`} disabled={busy} onClick={() => void saveUserLocation()}>ঠিকানা সেভ করুন (কাস্টমার প্যানেলে দেখাবে)</button>
            </div>
          )}
          <p className="text-xs text-neutral-400">মোট {users.length} জন দেখানো হচ্ছে{canSeePass ? '। পাসওয়ার্ড দেখা/কপি/বদল + এডিট/ডিলিট শুধু admin/super_admin-এর জন্য' : ''}। ব্লক = লগইন/অর্ডার বন্ধ; ডিলিট = হিসাব না থাকলেই সম্ভব।</p>
        </div>
      )}

      {tab === 'zones' && (
        <div className="space-y-3">
          <div className="rounded-xl border border-teal-200 bg-teal-50/50 p-4">
            <p className="mb-1 text-sm font-semibold">নতুন ডেলিভারি জোন</p>
            <p className="mb-2 text-[11px] text-neutral-500">কাস্টমারের ঠিকানা-পিন জোনের কেন্দ্র থেকে <b>ব্যাসার্ধ (কিমি)</b> এর ভেতরে পড়লেই এই জোনের চার্জ <b>অটো</b> লাগবে। সব জোনের বাইরের এলাকার চার্জ হরমোজি-ট্যাবের &lsquo;জোনের বাইরে&rsquo; সেটিং থেকে।</p>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 md:grid-cols-2 lg:grid-cols-6">
              <input className={input} placeholder="জোনের নাম * (যেমন উত্তরা)" value={zoneForm.name} onChange={(e) => setZoneForm({ ...zoneForm, name: e.target.value })} />
              <input className={input} placeholder="জেলা (ম্যাপে পিন বসালে অটো)" value={zoneForm.district} onChange={(e) => setZoneForm({ ...zoneForm, district: e.target.value })} />
              <input className={input} placeholder="উপজেলা/থানা (অটো)" value={zoneForm.upazila} onChange={(e) => setZoneForm({ ...zoneForm, upazila: e.target.value })} />
              <input className={input} placeholder="ডেলিভারি চার্জ ৳" inputMode="numeric" value={zoneForm.deliveryCharge} onChange={(e) => setZoneForm({ ...zoneForm, deliveryCharge: e.target.value })} />
              <input className={input} placeholder="মিনিমাম অর্ডার ৳" inputMode="numeric" value={zoneForm.minOrder} onChange={(e) => setZoneForm({ ...zoneForm, minOrder: e.target.value })} />
              <input className={input} placeholder="ব্যাসার্ধ কিমি (অটো-ম্যাচ এলাকা)" inputMode="decimal" value={zoneForm.radiusKm} onChange={(e) => setZoneForm({ ...zoneForm, radiusKm: e.target.value })} />
            </div>
            {/* ম্যাপ-পিকার — জোনের কেন্দ্র পিন বসান; জেলা/উপজেলা অটো-ফিল হয় */}
            <div className="mt-2">
              <MapPicker
                lat={zoneForm.lat ?? 23.7808}
                lng={zoneForm.lng ?? 90.2794}
                height={220}
                onChange={(la, ln, opts) => {
                  setZoneForm((prev) => ({
                    ...prev,
                    lat: la,
                    lng: ln,
                    ...(opts?.autoAddress && !prev.district ? { district: opts.autoAddress.split(',').map((s) => s.trim()).find((_, i, arr) => arr.length - 1 - i >= 3) ?? prev.district } : {}),
                  }))
                  void (async () => {
                    try {
                      // সার্ভার-প্রক্সি দিয়ে (সরাসরি Nominatim ডাকলে NAT IP-এ 403 আসত)
                      const res = await fetch(`/api/geo/reverse?lat=${la}&lng=${ln}`, { signal: AbortSignal.timeout(8000) })
                      const j = (await res.json()) as { ok?: boolean; address?: string | null }
                      const a = (j.ok ? (j.address ?? '') : '').split(',').map((s) => s.trim())
                      setZoneForm((prev) => ({
                        ...prev,
                        district: prev.district || a[a.length - 3] || a[a.length - 4] || prev.district || '',
                        upazila: prev.upazila || a[a.length - 4] || a[a.length - 5] || prev.upazila || '',
                      }))
                    } catch { /* ম্যাপের কাজ চলতে থাকবে */ }
                  })()
                }}
              />
            </div>
            <div className="mt-2 flex items-center gap-2">
              <input className={`${input} w-full max-w-48`} placeholder="ফ্রি ডেলিভারি সীমা ৳" inputMode="numeric" value={zoneForm.freeDeliveryThreshold} onChange={(e) => setZoneForm({ ...zoneForm, freeDeliveryThreshold: e.target.value })} />
              <button className={btn} disabled={busy || !zoneForm.name} onClick={async () => {
                setBusy(true)
                try {
                  await apiFetch('/api/admin/zones', { body: { name: zoneForm.name, district: zoneForm.district, upazila: zoneForm.upazila, deliveryCharge: Number(zoneForm.deliveryCharge) || 0, minOrder: Number(zoneForm.minOrder) || 0, freeDeliveryThreshold: Number(zoneForm.freeDeliveryThreshold) || 0, radiusKm: Number(zoneForm.radiusKm) || 0, ...(zoneForm.lat != null && zoneForm.lng != null ? { lat: zoneForm.lat, lng: zoneForm.lng } : {}) } })
                  setMsg('জোন তৈরি হয়েছে ✔'); setZoneForm({ name: '', district: '', upazila: '', deliveryCharge: '60', minOrder: '500', freeDeliveryThreshold: '2000', radiusKm: '5', lat: null, lng: null }); await loadZones()
                } catch (e) { setMsg(e instanceof ApiError ? e.message : 'ব্যর্থ') }
                setBusy(false); setTimeout(() => setMsg(null), 3000)
              }}>তৈরি করুন</button>
            </div>
          </div>
          <div className="overflow-x-auto rounded-xl border border-neutral-200 bg-white shadow-sm">
            <table className="min-w-[720px] w-full text-sm">
              <thead className="bg-neutral-50 text-left text-xs text-neutral-500"><tr><th className="p-3">জোন</th><th className="p-3">চার্জ</th><th className="p-3">মিনিমাম</th><th className="p-3">ফ্রি ডেলিভারি</th><th className="p-3">ব্যাসার্ধ</th><th className="p-3">কাস্টমার</th><th className="p-3"></th></tr></thead>
              <tbody>
                {zones.map((z) => (
                  zoneEdit?.id === z.id ? (
                    <tr key={z.id} className="border-t border-neutral-100 bg-amber-50/50">
                      <td className="p-3">
                        <input className={`${input} w-40 text-xs`} value={zoneEdit.name} onChange={(e) => setZoneEdit({ ...zoneEdit, name: e.target.value })} />
                      </td>
                      <td className="p-3"><input className={`${input} w-20 text-xs`} inputMode="numeric" value={zoneEdit.deliveryCharge} onChange={(e) => setZoneEdit({ ...zoneEdit, deliveryCharge: e.target.value })} /></td>
                      <td className="p-3"><input className={`${input} w-24 text-xs`} inputMode="numeric" value={zoneEdit.minOrder} onChange={(e) => setZoneEdit({ ...zoneEdit, minOrder: e.target.value })} /></td>
                      <td className="p-3"><input className={`${input} w-24 text-xs`} inputMode="numeric" value={zoneEdit.freeDeliveryThreshold} onChange={(e) => setZoneEdit({ ...zoneEdit, freeDeliveryThreshold: e.target.value })} /></td>
                      <td className="p-3"><input className={`${input} w-20 text-xs`} inputMode="decimal" value={zoneEdit.radiusKm} onChange={(e) => setZoneEdit({ ...zoneEdit, radiusKm: e.target.value })} /></td>
                      <td className="p-3 text-xs">{z.customerCount ?? 0}</td>
                      <td className="p-3">
                        <div className="flex gap-1">
                          <button className={btn} onClick={async () => {
                            try {
                              await apiFetch('/api/admin/zones', { method: 'PATCH', body: { id: z.id, name: zoneEdit.name, deliveryCharge: Number(zoneEdit.deliveryCharge) || 0, minOrder: Number(zoneEdit.minOrder) || 0, freeDeliveryThreshold: Number(zoneEdit.freeDeliveryThreshold) || 0, radiusKm: Number(zoneEdit.radiusKm) || 0 } })
                              setMsg('জোন আপডেট হয়েছে ✔'); setZoneEdit(null); await loadZones()
                            } catch (e) { setMsg(e instanceof ApiError ? e.message : 'ব্যর্থ') }
                            setTimeout(() => setMsg(null), 2500)
                          }}>সেভ</button>
                          <button className={btn2} onClick={() => setZoneEdit(null)}>বাতিল</button>
                        </div>
                      </td>
                    </tr>
                  ) : (
                  <tr key={z.id} className="border-t border-neutral-100">
                    <td className="p-3 font-medium">{z.name}<br /><span className="text-xs text-neutral-400">{z.upazila ? `${z.upazila}, ` : ''}{z.district ?? ''} {z.isActive ? '' : '· বন্ধ'}{z.lat != null && z.lng != null ? ` · 📍 ${Number(z.lat).toFixed(3)}, ${Number(z.lng).toFixed(3)}` : ''}</span></td>
                    <td className="p-3 text-xs">{taka(z.deliveryCharge)}</td>
                    <td className="p-3 text-xs">{taka(z.minOrder)}</td>
                    <td className="p-3 text-xs">{Number(z.freeDeliveryThreshold) > 0 ? `${taka(z.freeDeliveryThreshold)}+ এ ফ্রি` : '—'}</td>
                    <td className="p-3 text-xs">{Number(z.radiusKm ?? 0) > 0 ? `${Number(z.radiusKm).toLocaleString('bn-BD')} কিমি` : '— (অটো-ম্যাচ বন্ধ)'}</td>
                    <td className="p-3 text-xs">{z.customerCount ?? 0}</td>
                    <td className="p-3"><div className="flex flex-wrap gap-1">
                      <button className={btn2} onClick={() => setZoneEdit({ id: z.id, name: z.name, deliveryCharge: String(z.deliveryCharge ?? ''), minOrder: String(z.minOrder ?? ''), freeDeliveryThreshold: String(z.freeDeliveryThreshold ?? ''), radiusKm: String(z.radiusKm ?? 5) })}>এডিট</button>
                      <button className={btn2} onClick={async () => {
                        try { await apiFetch('/api/admin/zones', { method: 'PATCH', body: { id: z.id, isActive: !z.isActive } }); await loadZones() } catch (e) { setMsg(e instanceof ApiError ? e.message : 'ব্যর্থ'); setTimeout(() => setMsg(null), 2500) }
                      }}>{z.isActive ? 'বন্ধ করুন' : 'চালু করুন'}</button>
                    </div></td>
                  </tr>
                  )
                ))}
                {zones.length === 0 && <tr><td colSpan={7} className="p-6 text-center text-sm text-neutral-400">কোনো জোন নেই</td></tr>}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === 'coupons' && (
        <div className="space-y-3">
          <div className="rounded-xl border border-teal-200 bg-teal-50/50 p-4">
            <p className="mb-2 text-sm font-semibold">নতুন কুপন/প্রোমো</p>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 md:grid-cols-4">
              <input className={input} placeholder="কোড * (যেমন EID50)" value={couponForm.code} onChange={(e) => setCouponForm({ ...couponForm, code: e.target.value.toUpperCase() })} />
              <select className={input} value={couponForm.type} onChange={(e) => setCouponForm({ ...couponForm, type: e.target.value })}>
                <option value="PERCENT">PERCENT (% ছাড়)</option><option value="FLAT">FLAT (৳ ছাড়)</option><option value="FREE_DELIVERY">FREE_DELIVERY (ডেলিভারি ফ্রি)</option>
              </select>
              <input className={input} placeholder={couponForm.type === 'PERCENT' ? 'value: % (১-৯০)' : 'value: ৳'} inputMode="numeric" value={couponForm.value} onChange={(e) => setCouponForm({ ...couponForm, value: e.target.value })} />
              <input className={input} placeholder="সর্বনিম্ন অর্ডার ৳" inputMode="numeric" value={couponForm.minOrder} onChange={(e) => setCouponForm({ ...couponForm, minOrder: e.target.value })} />
              <input className={input} placeholder="সর্বোচ্চ ছাড় ৳ (% এর জন্য)" inputMode="numeric" value={couponForm.maxDiscount} onChange={(e) => setCouponForm({ ...couponForm, maxDiscount: e.target.value })} />
              <input className={input} placeholder="মোট ব্যবহার সীমা (খালি = আনলিমিটেড)" inputMode="numeric" value={couponForm.usageLimit} onChange={(e) => setCouponForm({ ...couponForm, usageLimit: e.target.value })} />
              <input className={input} placeholder="প্রতি কাস্টমার কতবার" inputMode="numeric" value={couponForm.perUserLimit} onChange={(e) => setCouponForm({ ...couponForm, perUserLimit: e.target.value })} />
              <input className={input} type="date" value={couponForm.endsAt} onChange={(e) => setCouponForm({ ...couponForm, endsAt: e.target.value })} />
            </div>
            <input className={`${input} mt-2 w-full`} placeholder="বিবরণ (যেমন: ঈদ অফার — ১০% ছাড়)" value={couponForm.description} onChange={(e) => setCouponForm({ ...couponForm, description: e.target.value })} />
            <button className={`${btn} mt-2`} disabled={busy || !couponForm.code} onClick={async () => {
              setBusy(true)
              try {
                await apiFetch('/api/admin/coupons', {
                  body: {
                    code: couponForm.code, type: couponForm.type, value: Number(couponForm.value) || 0, minOrder: Number(couponForm.minOrder) || 0,
                    ...(couponForm.maxDiscount ? { maxDiscount: Number(couponForm.maxDiscount) } : {}),
                    ...(couponForm.usageLimit ? { usageLimit: Number(couponForm.usageLimit) } : {}),
                    perUserLimit: Number(couponForm.perUserLimit) || 1,
                    ...(couponForm.endsAt ? { endsAt: new Date(couponForm.endsAt + 'T23:59:59+06:00').toISOString() } : {}),
                    ...(couponForm.description ? { description: couponForm.description } : {}),
                  },
                })
                setMsg('কুপন তৈরি হয়েছে ✔ — এখন চেকআউটে কোড কাজ করবে')
                setCouponForm({ code: '', type: 'PERCENT', value: '10', minOrder: '500', maxDiscount: '200', description: '', usageLimit: '', perUserLimit: '1', endsAt: '' })
                await loadCoupons()
              } catch (e) { setMsg(e instanceof ApiError ? e.message : 'ব্যর্থ') }
              setBusy(false); setTimeout(() => setMsg(null), 3000)
            }}>কুপন তৈরি করুন</button>
          </div>
          <div className="overflow-x-auto rounded-xl border border-neutral-200 bg-white shadow-sm">
            <table className="min-w-[560px] w-full text-sm">
              <thead className="bg-neutral-50 text-left text-xs text-neutral-500"><tr><th className="p-3">কোড</th><th className="p-3">ছাড়</th><th className="p-3">শর্ত</th><th className="p-3">ব্যবহার</th><th className="p-3">অবস্থা</th><th className="p-3"></th></tr></thead>
              <tbody>
                {coupons.map((c) => (
                  <tr key={c.id} className="border-t border-neutral-100">
                    <td className="p-3"><span className="rounded bg-teal-50 px-2 py-0.5 font-mono text-xs font-bold text-teal-800">{c.code}</span><br /><span className="text-xs text-neutral-400">{c.description ?? ''}</span></td>
                    <td className="p-3 text-xs">{c.type === 'PERCENT' ? `${Number(c.value)}%` : c.type === 'FLAT' ? taka(c.value) : 'ডেলিভারি ফ্রি'}{c.type === 'PERCENT' && c.maxDiscount ? ` (সর্বোচ্চ ${taka(c.maxDiscount)})` : ''}</td>
                    <td className="p-3 text-xs">মিনিমাম {taka(c.minOrder)}{c.endsAt ? ` · মেয়াদ ${new Date(c.endsAt).toLocaleDateString('bn-BD')}` : ''}</td>
                    <td className="p-3 text-xs">{c.usedCount}{c.usageLimit ? `/${c.usageLimit}` : ''} · জনপ্রতি {c.perUserLimit}</td>
                    <td className="p-3 text-xs">{c.isActive ? <span className="text-green-700">সচল</span> : <span className="text-neutral-400">বন্ধ</span>}</td>
                    <td className="p-3"><button className={btn2} onClick={async () => {
                      try { await apiFetch('/api/admin/coupons', { method: 'PATCH', body: { id: c.id, isActive: !c.isActive } }); await loadCoupons() } catch (e) { setMsg(e instanceof ApiError ? e.message : 'ব্যর্থ'); setTimeout(() => setMsg(null), 2500) }
                    }}>{c.isActive ? 'বন্ধ করুন' : 'চালু করুন'}</button></td>
                  </tr>
                ))}
                {coupons.length === 0 && <tr><td colSpan={6} className="p-6 text-center text-sm text-neutral-400">কোনো কুপন নেই</td></tr>}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === 'banners' && (
        <div className="space-y-3">
          <div className="rounded-xl border border-teal-200 bg-teal-50/50 p-4">
            <p className="mb-2 text-sm font-semibold">নতুন ব্যানার (হোম স্ক্রিনে দেখাবে)</p>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 md:grid-cols-3">
              <input className={input} placeholder="টাইটেল *" value={bannerForm.title} onChange={(e) => setBannerForm({ ...bannerForm, title: e.target.value })} />
              <input className={input} placeholder="ইমেজ URL * (imgbb আপলোড করে নিন)" value={bannerForm.image} onChange={(e) => setBannerForm({ ...bannerForm, image: e.target.value })} />
              <input className={input} placeholder="ডিপ-লিংক (ঐচ্ছিক)" value={bannerForm.deepLink} onChange={(e) => setBannerForm({ ...bannerForm, deepLink: e.target.value })} />
              <select className={input} value={bannerForm.position} onChange={(e) => setBannerForm({ ...bannerForm, position: e.target.value })}>
                <option value="HOME_TOP">HOME_TOP (উপরে)</option><option value="HOME_MID">HOME_MID (মাঝে)</option><option value="CATEGORY">CATEGORY</option>
              </select>
              <input className={input} placeholder="ক্রম" inputMode="numeric" value={bannerForm.sortOrder} onChange={(e) => setBannerForm({ ...bannerForm, sortOrder: e.target.value })} />
            </div>
            <button className={`${btn} mt-2`} disabled={busy || !bannerForm.title || !bannerForm.image} onClick={async () => {
              setBusy(true)
              try {
                await apiFetch('/api/admin/banners', { body: { title: bannerForm.title, image: bannerForm.image, ...(bannerForm.deepLink ? { deepLink: bannerForm.deepLink } : {}), position: bannerForm.position, sortOrder: Number(bannerForm.sortOrder) || 0 } })
                setMsg('ব্যানার তৈরি হয়েছে ✔'); setBannerForm({ title: '', image: '', deepLink: '', position: 'HOME_TOP', sortOrder: '0' }); await loadBanners()
              } catch (e) { setMsg(e instanceof ApiError ? e.message : 'ব্যর্থ') }
              setBusy(false); setTimeout(() => setMsg(null), 3000)
            }}>ব্যানার তৈরি করুন</button>
          </div>
          <div className="grid gap-3 md:grid-cols-2">
            {banners.map((b) => (
              <article key={b.id} className={`rounded-xl border bg-white p-3 shadow-sm ${b.isActive ? 'border-neutral-200' : 'border-neutral-100 opacity-60'}`}>
                {b.image && <img src={b.image} alt={b.title} className="mb-2 h-24 w-full rounded-lg object-cover" />}
                <p className="text-sm font-semibold">{b.title} <span className="ml-1 rounded bg-neutral-100 px-1.5 py-0.5 text-[10px]">{bannerPositionBn(b.position)}</span></p>
                {b.deepLink && <p className="text-xs text-neutral-400">{b.deepLink}</p>}
                <div className="mt-2 flex gap-1.5">
                  <button className={btn2} onClick={async () => { try { await apiFetch('/api/admin/banners', { method: 'PATCH', body: { id: b.id, isActive: !b.isActive } }); await loadBanners() } catch { /* নগণ্য */ } }}>{b.isActive ? 'বন্ধ করুন' : 'চালু করুন'}</button>
                </div>
              </article>
            ))}
            {banners.length === 0 && <p className="rounded-xl border border-dashed border-neutral-300 p-8 text-center text-sm text-neutral-500 md:col-span-2">কোনো ব্যানার নেই</p>}
          </div>
        </div>
      )}

      {histModal && (
        <div className="fixed inset-0 z-40 flex items-center justify-center bg-black/40 p-4" onClick={() => setHistModal(null)}>
          <div className="max-h-[80vh] w-full max-w-md overflow-y-auto rounded-xl bg-white p-5" onClick={(e) => e.stopPropagation()}>
            <div className="mb-3 flex items-center justify-between">
              <h2 className="font-bold">দামের ইতিহাস — {histModal.title}</h2>
              <button onClick={() => setHistModal(null)} className="text-neutral-400">✕</button>
            </div>
            {histModal.entries.length === 0 && <p className="py-6 text-center text-sm text-neutral-400">এখনো দাম বদল হয়নি</p>}
            <ul className="divide-y divide-neutral-100">
              {histModal.entries.map((h) => {
                const prev = Number(h.previousPrice ?? 0)
                const now = Number(h.price)
                const drop = prev > 0 && now < prev
                return (
                  <li key={h.id} className="flex items-center justify-between py-2 text-sm">
                    <div>
                      <b className={drop ? 'text-green-700' : prev > 0 && now > prev ? 'text-red-600' : 'text-neutral-800'}>
                        {prev > 0 ? `${taka(prev)} → ${taka(now)}` : taka(now)}
                      </b>
                      <span className="ml-2 text-xs text-neutral-400">{h.reason ?? ''}</span>
                    </div>
                    <span className="text-xs text-neutral-500">{bnTime(h.changedAt)}</span>
                  </li>
                )
              })}
            </ul>
            <p className="mt-3 text-[11px] text-neutral-400">AUTO = সকাল ৪টার রুল-ভিত্তিক অটো দাম (floor/ceiling clamp সহ), MANUAL = অ্যাডমিনের হাতে বদল। প্রতিটি বদল PriceHistory-তে স্থায়ী।</p>
          </div>
        </div>
      )}

      {/* ─── হোম বিল্ডার — সেকশন সাজানো + আনলিমিটেড কাস্টম সেকশন ─── */}
      {tab === 'sections' && (
        <div>
          {homeSecs ? (
            <SectionBuilder
              sections={homeSecs}
              setSections={setHomeSecs}
              deals={deals.map((d) => ({ id: d.id, title: d.title, isActive: !!d.isActive }))}
              cats={cats.map((c) => ({ id: c.id, name: c.name, slug: c.slug }))}
              products={products.map((p) => ({ id: p.id, title: p.title, imagesJson: p.imagesJson, currentPrice: p.currentPrice, tokenOnly: p.tokenOnly }))}
              input={input}
              btn={btn}
              btn2={btn2}
            />
          ) : (
            <p className="animate-pulse rounded-xl border border-dashed border-neutral-300 p-8 text-center text-sm text-neutral-500">হোম বিল্ডার লোড হচ্ছে…</p>
          )}
        </div>
      )}

      {/* ─── হরমোজি গ্রোথ — সব গ্রোথ/মার্কেটিং মডিউলের আলাদা নিয়ন্ত্রণ-কেন্দ্র ─── */}
      {tab === 'growth' && (
        <div className="space-y-4">
          <div className="rounded-xl border border-orange-200 bg-gradient-to-br from-orange-50 to-amber-50 p-4 shadow-sm">
            <h2 className="text-sm font-extrabold text-orange-700">🚀 Alex Hormozi গ্রোথ সিস্টেম — কন্ট্রোল সেন্টার</h2>
            <p className="mt-1 text-xs text-neutral-600">
              কাস্টমার গেইন ও বিক্রি বাড়ানোর সব মডিউল এখান থেকে চালু/বন্ধ + কাস্টমাইজ করুন।
              সেভ করলে সাইটে <b>সাথে সাথে</b> কার্যকর হয় — কোনো ডিপ্লয় লাগে না।
            </p>
          </div>

          {!growth ? (
            <p className="animate-pulse rounded-xl border border-dashed border-neutral-300 p-8 text-center text-sm text-neutral-500">কনফিগ লোড হচ্ছে…</p>
          ) : (
            <>
              {/* ০. সাইট সেটিংস — দোকানের নাম + লোগো (হেডার/ফুটার/মেটাডেটা/শেয়ার সব জায়গায়) */}
              <section className="space-y-2.5 rounded-xl border border-violet-200 bg-violet-50/40 p-4 shadow-sm">
                <p className="text-sm font-bold text-neutral-800">🏷️ সাইট সেটিংস — দোকানের নাম ও লোগো</p>
                <div className="grid gap-2 md:grid-cols-2">
                  <label className="text-xs font-semibold text-neutral-600">দোকানের নাম — হেডার/ফুটার/ব্রাউজার-টাইটেল/শেয়ার-টেক্সটে<input className={`${input} mt-0.5 w-full`} value={growth.site.name} onChange={(e) => setGrow('site', 'name', e.target.value.slice(0, 40))} /></label>
                  <label className="text-xs font-semibold text-neutral-600">লোগো URL (আপলোড-বাটনে দিলে অটো বসবে; খালি = 'র' অক্ষর-লোগো)<input className={`${input} mt-0.5 w-full`} value={growth.site.logoUrl} onChange={(e) => setGrow('site', 'logoUrl', e.target.value)} /></label>
                </div>
                <div className="flex flex-wrap items-center gap-3">
                  {growth.site.logoUrl && (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={growth.site.logoUrl} alt="লোগো প্রিভিউ" className="h-12 w-12 rounded-lg border border-neutral-200 bg-white object-contain p-1" />
                  )}
                  <label className="cursor-pointer rounded-lg border border-violet-300 bg-white px-3 py-2 text-xs font-bold text-violet-700 hover:bg-violet-50">
                    {logoUploading ? 'আপলোড হচ্ছে…' : '📤 লোগো আপলোড করুন'}
                    <input type="file" accept="image/*" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) void uploadLogo(f); e.target.value = '' }} />
                  </label>
                  {growth.site.logoUrl && (
                    <button type="button" className="rounded-lg border border-red-200 px-3 py-2 text-xs font-bold text-red-500 hover:bg-red-50" onClick={() => setGrow('site', 'logoUrl', '')}>লোগো মুছুন</button>
                  )}
                </div>
                <p className="text-[11px] text-neutral-500">সেভ চাপলে হেডার/ফুটার/ট্যাব-টাইটেল সব জায়গায় নতুন নাম-লোগো সাথে সাথে বসে যাবে।</p>
              </section>

              {/* ১. অফার স্ট্যাক (ভ্যালু-ইকুয়েশন) — প্রোডাক্ট পেজ */}
              <section className="space-y-2.5 rounded-xl border border-neutral-200 bg-white p-4 shadow-sm">
                <label className="flex items-center gap-2 text-sm font-bold text-neutral-800">
                  <input type="checkbox" checked={growth.offerStack.enabled} onChange={(e) => setGrow('offerStack', 'enabled', e.target.checked)} className="h-4 w-4 accent-teal-600" />
                  ১. অফার স্ট্যাক (প্রোডাক্ট পেজ) — গ্রাহক কী কী পাচ্ছে তার হিসাব
                </label>
                <div className="grid gap-2 md:grid-cols-2">
                  <label className="text-xs font-semibold text-neutral-600">হেডলাইন<input className={`${input} mt-0.5 w-full`} value={growth.offerStack.headline} onChange={(e) => setGrow('offerStack', 'headline', e.target.value)} /></label>
                  <label className="text-xs font-semibold text-neutral-600">গ্যারান্টি লাইন (&apos;রিটার্ন&apos; শব্দটি লিখলে সেটি কেটে ফেলা হয়)<input className={`${input} mt-0.5 w-full`} value={growth.offerStack.returnLine} onChange={(e) => setGrow('offerStack', 'returnLine', e.target.value)} /></label>
                  <label className="text-xs font-semibold text-neutral-600">ক্যাশ-অন-ডেলিভারি লাইন (ঝুঁকি শূন্য)<input className={`${input} mt-0.5 w-full`} value={growth.offerStack.codLine} onChange={(e) => setGrow('offerStack', 'codLine', e.target.value)} /></label>
                  <label className="text-xs font-semibold text-neutral-600">টোকেন রিওয়ার্ড লাইন (প্রোডাক্ট পেজের অফার-স্ট্যাকে)<input className={`${input} mt-0.5 w-full`} value={growth.offerStack.walletLine} onChange={(e) => setGrow('offerStack', 'walletLine', e.target.value)} /></label>
                </div>
                <div className="grid gap-2 md:grid-cols-[120px_1fr]">
                  <label className="text-xs font-semibold text-neutral-600">স্কারসিটি সীমা (পিস)<input type="number" min={0} className={`${input} mt-0.5 w-full`} value={growth.offerStack.stockThreshold} onChange={(e) => setGrow('offerStack', 'stockThreshold', Math.max(0, Math.trunc(Number(e.target.value) || 0)))} /></label>
                  <label className="text-xs font-semibold text-neutral-600">স্কারসিটি মেসেজ — {'{count}'} = বাকি স্টক<input className={`${input} mt-0.5 w-full`} value={growth.offerStack.stockMessage} onChange={(e) => setGrow('offerStack', 'stockMessage', e.target.value)} /></label>
                </div>
                <label className="flex items-center gap-2 text-xs font-semibold text-neutral-700">
                  <input type="checkbox" checked={growth.offerStack.socialProofEnabled} onChange={(e) => setGrow('offerStack', 'socialProofEnabled', e.target.checked)} className="h-3.5 w-3.5 accent-teal-600" />
                  সোশ্যাল প্রুফ লাইন দেখাও (কতজন কিনেছে)
                </label>
                <label className="block text-xs font-semibold text-neutral-600">সোশ্যাল প্রুফ টেক্সট — {'{sold}'} {'{reviewsPart}'} {'{rating}'} প্লেসহোল্ডার<input className={`${input} mt-0.5 w-full`} value={growth.offerStack.socialProofText} onChange={(e) => setGrow('offerStack', 'socialProofText', e.target.value)} /></label>
              </section>

              {/* ২. রেফারেল / ওয়ার্ড-অব-মাউথ */}
              <section className="space-y-2.5 rounded-xl border border-neutral-200 bg-white p-4 shadow-sm">
                <label className="flex items-center gap-2 text-sm font-bold text-neutral-800">
                  <input type="checkbox" checked={growth.referral.enabled} onChange={(e) => setGrow('referral', 'enabled', e.target.checked)} className="h-4 w-4 accent-teal-600" />
                  ২. রেফারেল/ওয়ার্ড-অব-মাউথ লুপ (হোম কার্ড + অর্ডার সাকসেস)
                </label>
                <div className="grid gap-2 md:grid-cols-2">
                  <label className="text-xs font-semibold text-neutral-600">হোম কার্ড টাইটেল<input className={`${input} mt-0.5 w-full`} value={growth.referral.homeTitle} onChange={(e) => setGrow('referral', 'homeTitle', e.target.value)} /></label>
                  <label className="text-xs font-semibold text-neutral-600">হোম কার্ড বর্ণনা<input className={`${input} mt-0.5 w-full`} value={growth.referral.homeDesc} onChange={(e) => setGrow('referral', 'homeDesc', e.target.value)} /></label>
                </div>
                <label className="block text-xs font-semibold text-neutral-600">অর্ডার-সাকসেস স্ক্রিনের রেফারেল লাইন<input className={`${input} mt-0.5 w-full`} value={growth.referral.successNote} onChange={(e) => setGrow('referral', 'successNote', e.target.value)} /></label>
                {/* সাইনআপ উপহার — রেফারেল ছাড়া জয়েন = ০, কোড দিয়ে জয়েন = টোকেন উপহার */}
                <div className="mt-1 rounded-lg border border-amber-200 bg-amber-50/50 p-2.5">
                  <p className="text-xs font-bold text-amber-800">🎁 সাইনআপ উপহার (রেফারেল-নির্ভর — টোকেনে)</p>
                  <p className="mt-0.5 text-[11px] text-neutral-600">রেফারেল কোড <b>ছাড়া</b> অ্যাকাউন্ট খুললে <b>০</b> — কোনো উপহার নয়। কোড দিয়ে জয়েন করলে সাথে সাথেই <b>টোকেন</b> উপহার (চেকআউটে টাকায় বদলানো যায়)।</p>
                  <div className="mt-2 grid gap-2 md:grid-cols-2">
                    <label className="text-xs font-semibold text-neutral-600">কোড দিয়ে জয়েন করলে নতুন গ্রাহকের উপহার (টোকেন)<input type="number" min={0} className={`${input} mt-0.5 w-full`} value={growth.signup.welcomeGiftPoints} onChange={(e) => setGrow('signup', 'welcomeGiftPoints', Math.max(0, Math.trunc(Number(e.target.value) || 0)))} /></label>
                    <label className="text-xs font-semibold text-neutral-600">রেফার করা ব্যক্তির প্রথম-ডেলিভারি বোনাস (টোকেন)<input type="number" min={0} className={`${input} mt-0.5 w-full`} value={growth.signup.referrerBonusPoints} onChange={(e) => setGrow('signup', 'referrerBonusPoints', Math.max(0, Math.trunc(Number(e.target.value) || 0)))} /></label>
                  </div>
                  <label className="mt-1.5 flex items-center gap-2 text-xs font-semibold text-neutral-700">
                    <input type="checkbox" checked={growth.signup.enabled} onChange={(e) => setGrow('signup', 'enabled', e.target.checked)} className="h-3.5 w-3.5 accent-amber-600" />
                    রেফারেল-উপহার সিস্টেম চালু (বন্ধ করলে কোড দিলেও উপহার হবে না)
                  </label>
                </div>
              </section>

              {/* (৩ সোশ্যাল-প্রুফ স্ট্রিপ বাদ — হোমে আর রেন্ডার হয় না; বদলে টোকেন ক্লাব সেকশন) */}
              {/* ৪. ট্রাস্ট ব্যাজ — হোম */}
              <section className="space-y-2.5 rounded-xl border border-neutral-200 bg-white p-4 shadow-sm">
                <label className="flex items-center gap-2 text-sm font-bold text-neutral-800">
                  <input type="checkbox" checked={growth.trustBadges.enabled} onChange={(e) => setGrow('trustBadges', 'enabled', e.target.checked)} className="h-4 w-4 accent-teal-600" />
                  ৪. ট্রাস্ট ব্যাজ (হোমের ৪-গ্রিড)
                </label>
                <div className="grid gap-2 md:grid-cols-2">
                  {growth.trustBadges.items.map((it, i) => (
                    <div key={i} className="grid grid-cols-1 gap-2 rounded-lg border border-neutral-100 bg-neutral-50 p-2 sm:grid-cols-[auto_1fr_1fr_auto] sm:items-center">
                      <input className={`${input} w-12 text-center`} value={it.icon} onChange={(e) => setGrowth((g) => { if (!g) return g; const items = [...g.trustBadges.items]; items[i] = { ...items[i], icon: e.target.value.slice(0, 8) }; return { ...g, trustBadges: { ...g.trustBadges, items } } })} aria-label="আইকন" />
                      <input className={`${input} flex-1`} value={it.title} onChange={(e) => setGrowth((g) => { if (!g) return g; const items = [...g.trustBadges.items]; items[i] = { ...items[i], title: e.target.value.slice(0, 60) }; return { ...g, trustBadges: { ...g.trustBadges, items } } })} aria-label="টাইটেল" />
                      <input className={`${input} flex-1`} value={it.desc} onChange={(e) => setGrowth((g) => { if (!g) return g; const items = [...g.trustBadges.items]; items[i] = { ...items[i], desc: e.target.value.slice(0, 80) }; return { ...g, trustBadges: { ...g.trustBadges, items } } })} aria-label="বর্ণনা" />
                      {/* প্রতি-আইটেম ডিলিট — আগে টেক্সট ফাঁকা করেই মুছতে হতো */}
                      <button
                        className="rounded px-2 py-1 text-xs font-bold text-red-500 hover:bg-red-50"
                        title="এই ব্যাজ মুছুন"
                        onClick={() => setGrowth((g) => { if (!g) return g; return { ...g, trustBadges: { ...g.trustBadges, items: g.trustBadges.items.filter((_, j) => j !== i) } } })}
                      >✕</button>
                    </div>
                  ))}
                  <button
                    className="justify-self-start rounded-lg border border-teal-300 px-3 py-1.5 text-xs font-bold text-teal-700 hover:bg-teal-50 md:col-span-2"
                    onClick={() => setGrowth((g) => { if (!g) return g; return { ...g, trustBadges: { ...g.trustBadges, items: [...g.trustBadges.items, { icon: '📦', title: '', desc: '' }] } } })}
                  >+ নতুন ব্যাজ</button>
                </div>
              </section>

              {/* ৪খ. ফুটার ব্যাজ — ফুটারের ট্রাস্ট-লাইনগুলো (আগে হার্ডকোড ছিল, এখন এখান থেকে বদলায়) */}
              <section className="space-y-2.5 rounded-xl border border-neutral-200 bg-white p-4 shadow-sm">
                <label className="flex items-center gap-2 text-sm font-bold text-neutral-800">
                  <input type="checkbox" checked={growth.footer.enabled} onChange={(e) => setGrow('footer', 'enabled', e.target.checked)} className="h-4 w-4 accent-teal-600" />
                  ফুটারের ট্রাস্ট-লাইনগুলো দেখাও (যেমন: অরিজিনাল নিশ্চয়তা, OTP যাচাই, দ্রুত ডেলিভারি)
                </label>
                <p className="text-[11px] text-neutral-500">প্রতিটি লাইন আলাদা করে বদলানো/মুছা যায় — ফাঁকা রেখে সেভ করলে সেই লাইন মুছে যাবে।</p>
                <div className="space-y-2">
                  {growth.footer.badges.map((b, i) => (
                    <div key={i} className="flex gap-1.5">
                      <input className={`${input} flex-1`} value={b} onChange={(e) => setGrowth((g) => { if (!g) return g; const badges = [...g.footer.badges]; badges[i] = e.target.value.slice(0, 80); return { ...g, footer: { ...g.footer, badges } } })} aria-label={`ফুটার লাইন ${i + 1}`} />
                      <button type="button" className="rounded-lg border border-red-200 px-2.5 text-xs font-bold text-red-500 hover:bg-red-50" onClick={() => setGrowth((g) => { if (!g) return g; return { ...g, footer: { ...g.footer, badges: g.footer.badges.filter((_, j) => j !== i) } } })} aria-label="মুছুন">✕</button>
                    </div>
                  ))}
                  {growth.footer.badges.length < 6 && (
                    <button type="button" className="rounded-lg border border-teal-600 px-3 py-1.5 text-xs font-bold text-teal-700 hover:bg-teal-50" onClick={() => setGrowth((g) => { if (!g) return g; return { ...g, footer: { ...g.footer, badges: [...g.footer.badges, '✔ নতুন লাইন'] } } })}>+ নতুন লাইন</button>
                  )}
                </div>
              </section>

              {/* ৪গ. ডেলিভারি — জোনের বাইরের কাস্টম চার্জ */}
              <section className="space-y-2.5 rounded-xl border border-teal-200 bg-teal-50/40 p-4 shadow-sm">
                <p className="text-sm font-bold text-neutral-800">🚚 ডেলিভারি — জোনের বাইরের এলাকা</p>
                <p className="text-[11px] text-neutral-600">কাস্টমারের ঠিকানা কোনো জোনের ব্যাসার্ধে না পড়লে (জোন-ট্যাবে ব্যাসার্ধ সেট করা হয়) নিচের কাস্টম চার্জ অটো লাগবে — অর্ডার আর আটকাবে না।</p>
                <div className="grid gap-2 md:grid-cols-3">
                  <label className="text-xs font-semibold text-neutral-600">জোনের বাইরে ডেলিভারি চার্জ (৳)<input type="number" min={0} className={`${input} mt-0.5 w-full`} value={growth.delivery.outsideCharge} onChange={(e) => setGrow('delivery', 'outsideCharge', Math.max(0, Math.trunc(Number(e.target.value) || 0)))} /></label>
                  <label className="text-xs font-semibold text-neutral-600">জোনের বাইরে সর্বনিম্ন অর্ডার (৳) — ০ = নেই<input type="number" min={0} className={`${input} mt-0.5 w-full`} value={growth.delivery.outsideMinOrder} onChange={(e) => setGrow('delivery', 'outsideMinOrder', Math.max(0, Math.trunc(Number(e.target.value) || 0)))} /></label>
                  <label className="text-xs font-semibold text-neutral-600">লেবেল (যেমন: ঢাকার বাইরে)<input className={`${input} mt-0.5 w-full`} value={growth.delivery.outsideLabel} onChange={(e) => setGrow('delivery', 'outsideLabel', e.target.value.slice(0, 60))} /></label>
                  <label className="text-xs font-semibold text-neutral-600">ফ্রি ডেলিভারি সর্বনিম্ন কেনাকাটা (৳) — ০ = বন্ধ<input type="number" min={0} className={`${input} mt-0.5 w-full`} value={growth.delivery.freeDeliveryMinTk} onChange={(e) => setGrow('delivery', 'freeDeliveryMinTk', Math.max(0, Math.trunc(Number(e.target.value) || 0)))} /></label>
                  <label className="text-xs font-semibold text-neutral-600">ফ্রি ডেলিভারি সর্বনিম্ন টোকেন (টোকেন সংখ্যা — টোকেন-পণ্যে কাটা টোকেন এত হলেই ফ্রি) — ০ = বন্ধ<input type="number" min={0} className={`${input} mt-0.5 w-full`} value={growth.delivery.freeDeliveryMinTokens} onChange={(e) => setGrow('delivery', 'freeDeliveryMinTokens', Math.max(0, Math.trunc(Number(e.target.value) || 0)))} /></label>
                </div>
              </section>

              {/* ৫. হোম সেকশন শিরোনাম */}
              <section className="space-y-2.5 rounded-xl border border-neutral-200 bg-white p-4 shadow-sm">
                <p className="text-sm font-bold text-neutral-800">৫. হোম সেকশন শিরোনাম</p>
                <div className="rounded-lg border border-amber-200 bg-amber-50/50 p-3">
                  <p className="mb-2 text-xs font-bold text-amber-800">স্লোগান — হোমের উপরের সবুজ-পটি + হেডার + ফুটারে দেখা যায়</p>
                  <div className="grid gap-2 md:grid-cols-2">
                    <label className="text-xs font-semibold text-neutral-600">স্লোগান ১ (মূল)<input className={`${input} mt-0.5 w-full`} value={growth.taglines.primary} onChange={(e) => setGrow('taglines', 'primary', e.target.value.slice(0, 120))} /></label>
                    <label className="text-xs font-semibold text-neutral-600">স্লোগান ২ (সাব)<input className={`${input} mt-0.5 w-full`} value={growth.taglines.secondary} onChange={(e) => setGrow('taglines', 'secondary', e.target.value.slice(0, 120))} /></label>
                  </div>
                </div>
                <div className="grid gap-2 md:grid-cols-2">
                  <label className="text-xs font-semibold text-neutral-600">ফ্ল্যাশ ডিল টাইটেল<input className={`${input} mt-0.5 w-full`} value={growth.headings.flashTitle} onChange={(e) => setGrow('headings', 'flashTitle', e.target.value)} /></label>
                  <label className="text-xs font-semibold text-neutral-600">বেস্ট সেলার টাইটেল<input className={`${input} mt-0.5 w-full`} value={growth.headings.bestTitle} onChange={(e) => setGrow('headings', 'bestTitle', e.target.value)} /></label>
                  <label className="text-xs font-semibold text-neutral-600">বেস্ট সেলার সাব-টাইটেল<input className={`${input} mt-0.5 w-full`} value={growth.headings.bestSubtitle} onChange={(e) => setGrow('headings', 'bestSubtitle', e.target.value)} /></label>
                  <label className="text-xs font-semibold text-neutral-600">নতুন এসেছে টাইটেল<input className={`${input} mt-0.5 w-full`} value={growth.headings.newTitle} onChange={(e) => setGrow('headings', 'newTitle', e.target.value)} /></label>
                  <label className="text-xs font-semibold text-neutral-600">নতুন এসেছে সাব-টাইটেল<input className={`${input} mt-0.5 w-full`} value={growth.headings.newSubtitle} onChange={(e) => setGrow('headings', 'newSubtitle', e.target.value)} /></label>
                </div>
              </section>

              {/* ৬. রিজকো পয়েন্ট (Hormozi loyalty) — অর্ডারে জমে, চেকআউটে টাকায় বদলায় */}
              <section className="space-y-2.5 rounded-xl border border-amber-200 bg-amber-50/40 p-4 shadow-sm">
                <div className="flex items-center justify-between">
                  <p className="text-sm font-bold text-neutral-800">৬. রিজকো টোকেন (লয়ালটি রিওয়ার্ড)</p>
                  <label className="flex items-center gap-1.5 text-xs font-semibold text-neutral-600">
                    <input type="checkbox" checked={growth.points.enabled} onChange={(e) => setGrow('points', 'enabled', e.target.checked)} className="h-4 w-4 accent-amber-600" />
                    চালু
                  </label>
                </div>
                <p className="text-[11px] text-neutral-500">প্রতিটি অর্ডারে কাস্টমার টোকেন পায় — পরের চেকআউটে টোকেন বদলে টাকায় ছাড় নেয় (Hormozi retention লুপ)। রেট বদলালে সাথে সাথে সাইটে কার্যকর হয়।</p>
                <div className="grid gap-2 md:grid-cols-3">
                  <label className="text-xs font-semibold text-neutral-600">প্রতি অর্ডারে ফ্ল্যাট টোকেন<input type="number" min={0} className={`${input} mt-0.5 w-full`} value={growth.points.perOrderPoints} onChange={(e) => setGrow('points', 'perOrderPoints', Math.max(0, Math.trunc(Number(e.target.value) || 0)))} /></label>
                  <label className="text-xs font-semibold text-neutral-600">প্রতি ১০০ টাকায় বোনাস টোকেন<input type="number" min={0} className={`${input} mt-0.5 w-full`} value={growth.points.per100TkPoints} onChange={(e) => setGrow('points', 'per100TkPoints', Math.max(0, Math.trunc(Number(e.target.value) || 0)))} /></label>
                  <label className="text-xs font-semibold text-neutral-600">কত টোকেন = ১ টাকা (কনভার্সন)<input type="number" min={1} className={`${input} mt-0.5 w-full`} value={growth.points.pointsPerTaka} onChange={(e) => setGrow('points', 'pointsPerTaka', Math.max(1, Math.trunc(Number(e.target.value) || 1)))} /></label>
                  <label className="text-xs font-semibold text-neutral-600">টাকায় বদলানোর ন্যূনতম টোকেন<input type="number" min={1} className={`${input} mt-0.5 w-full`} value={growth.points.minRedeemPoints} onChange={(e) => setGrow('points', 'minRedeemPoints', Math.max(1, Math.trunc(Number(e.target.value) || 1)))} /></label>
                  <label className="text-xs font-semibold text-neutral-600">এক অর্ডারে সর্বোচ্চ ছাড় (সাবটোটালের %)<input type="number" min={1} max={100} className={`${input} mt-0.5 w-full`} value={growth.points.maxRedeemPct} onChange={(e) => setGrow('points', 'maxRedeemPct', Math.max(1, Math.min(100, Math.trunc(Number(e.target.value) || 1))))} /></label>
                  <label className="text-xs font-semibold text-neutral-600">অর্ডার-সাকসেস নোট — {'{points}'} = অর্জিত টোকেন<input className={`${input} mt-0.5 w-full`} value={growth.points.earnedNote} onChange={(e) => setGrow('points', 'earnedNote', e.target.value)} /></label>
                </div>
                <p className="rounded-lg bg-white px-2.5 py-1.5 text-[11px] text-neutral-500">উদাহরণ: প্রতি অর্ডারে <b>২০</b> + প্রতি ১০০ টাকায় <b>১০</b> টোকেন — ৫০০ টাকার অর্ডারে ৭০ টোকেন। <b>১০</b> টোকেন = ১ টাকা হলে ৭০ টোকেন = ৭ টাকা ছাড়।</p>
              </section>

              {/* ফ্ল্যাশ সেল — /flash-sale ক্যাম্পেইন পেজ + হোমের কাউন্টডাউন */}
              <section className="space-y-2.5 rounded-xl border border-orange-200 bg-white p-4 shadow-sm">
                <label className="flex items-center gap-2 text-sm font-bold text-neutral-800">
                  <input type="checkbox" checked={growth.flash.enabled} onChange={(e) => setGrow('flash', 'enabled', e.target.checked)} className="h-4 w-4 accent-orange-600" />
                  ⚡ ফ্ল্যাশ সেল ক্যাম্পেইন — /flash-sale পেজ + হোমের কাউন্টডাউন
                </label>
                <div className="grid gap-2 md:grid-cols-2">
                  <label className="text-xs font-semibold text-neutral-600">ক্যাম্পেইন টাইটেল<input className={`${input} mt-0.5 w-full`} value={growth.flash.title} onChange={(e) => setGrow('flash', 'title', e.target.value)} /></label>
                  <label className="text-xs font-semibold text-neutral-600">সাবটাইটেল<input className={`${input} mt-0.5 w-full`} value={growth.flash.subtitle} onChange={(e) => setGrow('flash', 'subtitle', e.target.value)} /></label>
                </div>
                <label className="block text-xs font-semibold text-neutral-600">
                  কাউন্টডাউন শেষ-সময় (দিন/সময় বাছলে হোম ও ফ্ল্যাশ-পেজে বড় কাউন্টডাউন চলবে; খালি রাখলে সক্রিয় অফারের সময় ধরা হবে)
                  <input
                    type="datetime-local"
                    className={`${input} mt-0.5 w-full`}
                    value={growth.flash.endsAt ? toLocalInput(growth.flash.endsAt) : ''}
                    onChange={(e) => {
                      const v = e.target.value
                      setGrow('flash', 'endsAt', v ? new Date(v).toISOString() : null)
                    }}
                  />
                </label>
                <p className="rounded-lg bg-orange-50 px-2.5 py-1.5 text-[11px] text-neutral-600">
                  টিপ: ক্যাম্পেইন শেষ-সময় পার হলে কাউন্টডাউন &quot;অফার শেষ&quot; দেখাবে — নতুন সময় দিলেই আবার চলবে।
                </p>
              </section>

              <div className="sticky bottom-4 z-10">
                <button className={`${btn} w-full py-3 text-sm shadow-lg`} disabled={growthSaving} onClick={() => void saveGrowth()}>
                  {growthSaving ? 'সেভ হচ্ছে…' : '💾 সেভ করুন — সাইটে সাথে সাথে কার্যকর'}
                </button>
              </div>
            </>
          )}
        </div>
      )}

      <p className="mt-6 text-center text-xs text-neutral-400">
        <Link href="/admin/cron" className="underline">ক্রন প্যানেল</Link> · <Link href="/" className="underline">কাস্টমার অ্যাপ</Link> · <Link href="/rider" className="underline">রাইডার</Link> · <Link href="/warehouse" className="underline">ওয়্যারহাউজ</Link>
      </p>
    </main>
  )
}
