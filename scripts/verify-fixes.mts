/**
 * রিজকো — ফিক্স-ভেরিফিকেশন স্মোক টেস্ট (লাইভ/ডেভ API-র বিরুদ্ধে)
 * চালান: npx tsx scripts/verify-fixes.mts https://rizqo-five.vercel.app
 *
 * যাচাই করে:
 *  ১. রেফারেল ছাড়া জয়েন = ওয়ালেটে ০ টাকা (উপহার নেই)
 *  ২. রেফারেল কোড দিয়ে জয়েন = সাথে সাথে টাকা উপহার (growth signup.welcomeGiftTk)
 *  ৩. সিঙ্ক-পুশে অর্ডার = আসল orderNo + সার্ভার-ট্রাস্টেড হিসাব + স্টক কমা + পয়েন্ট
 */
import { config as dotenvConfig } from 'dotenv'
import { resolve, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
dotenvConfig({ override: true, path: resolve(dirname(fileURLToPath(import.meta.url)), '..', '.env') })

import { PrismaMariaDb } from '@prisma/adapter-mariadb'
import { PrismaClient } from '../src/generated/prisma/client'
import { mariadbConfigFromUrl } from '../src/lib/db-config'

const prisma = new PrismaClient({ adapter: new PrismaMariaDb(mariadbConfigFromUrl(process.env.DATABASE_URL!)) })
const BASE = process.argv[2] ?? 'http://localhost:3000'

let pass = 0, fail = 0
function t(name: string, cond: unknown, extra = ''): void {
  if (cond) { pass++; console.log(`  ✔ ${name} ${extra}`) } else { fail++; console.log(`  ✖ ${name} ${extra}`) }
}

async function api(path: string, opts: { method?: string; body?: unknown; token?: string } = {}) {
  const res = await fetch(BASE + path, {
    method: opts.method ?? (opts.body !== undefined ? 'POST' : 'GET'),
    headers: { 'Content-Type': 'application/json', ...(opts.token ? { Authorization: `Bearer ${opts.token}` } : {}) },
    body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
  })
  return { status: res.status, json: await res.json().catch(() => null) as Record<string, unknown> & { ok?: boolean } }
}

async function main() {
  console.log(`━━ রিজকো ফিক্স-ভেরিফিকেশন — ${BASE} ━━`)

  /** টোকেন-ভিত্তিক — রেজিস্টার সাড়ের pointsBalance (ওয়ালেট-সিস্টেম বাদ) */
const tokensOf = (j: Record<string, unknown>): number => Math.trunc(Number((j as { user?: { pointsBalance?: unknown } }).user?.pointsBalance ?? 0))

  // ─── ১. রেফারেল ছাড়া জয়েন = ০ টাকা ─────────────────────────────────────────
  const aPhone = `019${Math.floor(10000000 + Math.random() * 89999999)}`
  const a = await api('/api/auth/register', { body: { name: 'সাধারণ গ্রাহক', phone: aPhone, password: 'test12345', deviceId: 'vf-a' } })
  t('রেফারেল ছাড়া রেজিস্টার', a.status === 201)
  const aTokens = tokensOf(a.json)
  t('রেফারেল ছাড়া জয়েনে টোকেন = ০', aTokens === 0, `(আসলে ${aTokens})`)
  const aToken = (a.json as { token?: string }).token
  const aRefCode = (a.json as { user?: { referralCode?: string } }).user?.referralCode ?? ''
  if (!aToken || !aRefCode) { console.log('  ✖ রেজিস্টার সাড়ে টোকেন/কোড নেই'); process.exit(1) }

  // ─── ২. রেফারেল কোড দিয়ে জয়েন = টাকা উপহার ─────────────────────────────────
  const growth = await api('/api/growth')
  const welcomeGiftPoints = Math.trunc(Number(((growth.json as { growth?: { signup?: { welcomeGiftPoints?: number } } }).growth?.signup?.welcomeGiftPoints) ?? 50))
  const bPhone = `019${Math.floor(10000000 + Math.random() * 89999999)}`
  const b = await api('/api/auth/register', { body: { name: 'রেফারেল গ্রাহক', phone: bPhone, password: 'test12345', deviceId: 'vf-b', referralCode: aRefCode } })
  t('রেফারেল কোডসহ রেজিস্টার', b.status === 201)
  const bTokens = tokensOf(b.json)
  t('কোড দিয়ে জয়েনে টোকেন উপহার', bTokens === welcomeGiftPoints, `(আসলে ${bTokens}, কনফিগ ${welcomeGiftPoints})`)
  const bToken = (b.json as { token?: string }).token
  const bId = (b.json as { user?: { id?: string } }).user?.id ?? ''
  if (!bToken) { console.log('  ✖ রেফারেল রেজিস্টার সাড়ে টোকেন নেই'); process.exit(1) }
  const refRow = await prisma.referral.findFirst({ where: { referredId: bId } })
  t('রেফারেল রেকর্ড PENDING', refRow?.status === 'PENDING')

  // ─── ৩. সিকিউরিটি প্রশ্ন + ক্যাটালগ পুল ─────────────────────────────────────
  const sq = await api('/api/auth/security-questions', { token: bToken, body: { questions: [{ question: 'আপনার প্রথম স্কুলের নাম?', answer: 'ভেরিফাই স্কুল' }] } })
  t('সিকিউরিটি প্রশ্ন সেট', sq.status < 300)

  const pull = await api('/api/sync/pull', { token: bToken, body: {} })
  const tables = (pull.json as { tables?: Record<string, { rows: Record<string, unknown>[] }> }).tables!
  const variants = (tables.product_variants?.rows ?? []) as unknown as { id: string; price: string; productId: string; sku: string }[]
  const products = (tables.products?.rows ?? []) as unknown as { id: string; retailPrice: string; currentPrice: string }[]
  const zones = (tables.zones?.rows ?? []) as unknown as { id: string; deliveryCharge: string }[]
  const variant = variants.find((v) => v.sku === 'LED12W-WHITE') ?? variants[0]
  t('ক্যাটালগ পুল (ভ্যারিয়েন্ট+জোন)', !!variant && !!zones[0])
  if (!variant) { console.log('  (কোনো ভ্যারিয়েন্ট নেই — স্মোক এখানেই শেষ)'); process.exit(fail > 0 ? 1 : 0) }
  const stockBefore = (await prisma.productVariant.findUnique({ where: { id: variant.id } }))?.stockQty ?? 0

  // ─── ৪. লোকেশন পুশ → অর্ডার পুশ (সিঙ্ক পাইপলাইন) ───────────────────────────
  const locId = `loc-${Date.now().toString(36)}`
  const locPush = await api('/api/sync/push', {
    token: bToken,
    body: { deviceId: 'vf-b', mutations: [{ id: `m-${Math.random()}`, table: 'customer_locations', op: 'insert', rowId: locId, row: { label: 'বাড়ি', address: 'উত্তরা সেক্টর ৭', lat: 23.87, lng: 90.4 }, updatedAt: new Date().toISOString() }] },
  })
  t('লোকেশন পুশ applied', (locPush.json as { results?: { status: string }[] }).results?.[0]?.status === 'applied')

  const qty = 2
  const expectedSub = Number(variant.price) * qty
  const orderId = `ord-${Date.now().toString(36)}`
  const orderPush = await api('/api/sync/push', {
    token: bToken,
    body: {
      deviceId: 'vf-b',
      mutations: [{
        id: `m-${Math.random()}`, table: 'orders', op: 'insert', rowId: orderId,
        row: {
          customerId: bId, idempotencyKey: `vf-${Date.now()}`, paymentMethod: 'COD',
          locationId: locId, zoneId: zones[0]?.id, status: 'PENDING', orderNo: 'local-pending',
          items: [{ productId: variant.productId, variantId: variant.id, quantity: qty }],
          securityAnswer: 'ভেরিফাই স্কুল',
        },
        updatedAt: new Date().toISOString(),
      }],
    },
  })
  const oRes = (orderPush.json as { results?: { status?: string; message?: string; serverRow?: Record<string, unknown> }[] }).results?.[0]
  t('অর্ডার পুশ applied', oRes?.status === 'applied', oRes?.status === 'applied' ? '' : `→ ${oRes?.status} ${oRes?.message ?? ''}`)
  const sr = oRes?.serverRow as { orderNo?: string; subtotal?: string; total?: string; pointsEarned?: number } | undefined
  const realNo = String(sr?.orderNo ?? '')
  t('আসল orderNo বসেছে (local-pending নয়)', /^RZQ-\d{6}-[A-Z0-9]{6}$/.test(realNo), `→ ${realNo}`)
  t('সার্ভার-ট্রাস্টেড সাবটোটাল', Math.trunc(Number(sr?.subtotal ?? -1)) === expectedSub, `(আসলে ${sr?.subtotal}, প্রত্যাশা ${expectedSub})`)
  t('পয়েন্ট অর্জিত (প্রতি-অর্ডার বোনাস)', Math.trunc(Number(sr?.pointsEarned ?? 0)) > 0, `→ ${sr?.pointsEarned}`)

  // ─── ৫. স্টক কমা + লেজার ───────────────────────────────────────────────────
  const stockAfter = (await prisma.productVariant.findUnique({ where: { id: variant.id } }))?.stockQty ?? 0
  t('বিক্রিতে ওয়্যারহাউজ স্টক কমেছে', stockAfter === stockBefore - qty, `(${stockBefore} → ${stockAfter})`)
  const sale = await prisma.ledgerMovement.findFirst({ where: { referenceId: orderId, type: 'SALE' } })
  t('SALE লেজার এন্ট্রি', !!sale)
  const earn = await prisma.pointTxn.findFirst({ where: { orderId, type: 'EARN' } })
  t('পয়েন্ট-লেজার EARN', !!earn)

  console.log(`\nফলাফল: ${pass} পাস, ${fail} ফেল`)
  await prisma.$disconnect()
  process.exit(fail > 0 ? 1 : 0)
}

void main().catch(async (e) => { console.error(e); await prisma.$disconnect(); process.exit(1) })
