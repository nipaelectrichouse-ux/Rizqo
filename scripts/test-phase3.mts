/**
 * রিজকো — Phase 3 ইন্টিগ্রেশন টেস্ট (অর্ডার পাইপলাইন)
 * চালানো: npx tsx scripts/test-phase3.mts   (dev server চালু থাকতে হবে)
 */
import { config as dotenvConfig } from 'dotenv'
import { resolve, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
dotenvConfig({ override: true, path: resolve(dirname(fileURLToPath(import.meta.url)), '..', '.env') })

import { PrismaMariaDb } from '@prisma/adapter-mariadb'
import { PrismaClient } from '../src/generated/prisma/client'
import bcrypt from 'bcryptjs'
import { mariadbConfigFromUrl } from '../src/lib/db-config'

const prisma = new PrismaClient({ adapter: new PrismaMariaDb(mariadbConfigFromUrl(process.env.DATABASE_URL!)) })
const BASE = process.argv[2] ?? 'http://localhost:3000'

let pass = 0, fail = 0
function t(name: string, cond: unknown, extra = ''): void {
  if (cond) { pass++; console.log(`  ✔ ${name}`) } else { fail++; console.log(`  ✖ ${name} ${extra}`) }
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
  console.log('━━ রিজকো Phase 3 টেস্ট ━━')

  // ─── রাইডার সরাসরি DB-তে (seed-বহির্ভূত টেস্ট ইউজার) ────────────────────────
  const riderPhone = '01700000011'
  const riderHash = await bcrypt.hash('rider12345', 10)
  const rider = (await prisma.user.findUnique({ where: { phone: riderPhone } }))
    ?? await prisma.user.create({
      data: {
        id: `rider-test-${Date.now()}`, name: 'টেস্ট রাইডার', phone: riderPhone, role: 'rider',
        isVerified: true, referralCode: 'RZQ-RIDER1', createdAt: new Date(), updatedAt: new Date(),
      },
    })
  await prisma.authIdentity.upsert({
    where: { provider_identifier: { provider: 'phone_password', identifier: riderPhone } },
    update: { secretHash: riderHash },
    create: { userId: rider.id, provider: 'phone_password', identifier: riderPhone, secretHash: riderHash, isVerified: true, updatedAt: new Date() },
  })
  await prisma.walletAccount.upsert({ where: { userId: rider.id }, update: {}, create: { userId: rider.id, updatedAt: new Date() } })
  console.log('  • রাইডার প্রস্তুত:', riderPhone)

  // ─── ১. দুই কাস্টমার: রেফারার + রেফারড ─────────────────────────────────────
  const c1Phone = `018${Math.floor(10000000 + Math.random() * 89999999)}`
  const c1 = await api('/api/auth/register', { body: { name: 'রেফারার', phone: c1Phone, password: 'test12345', deviceId: 'p3-1' } })
  t('রেফারার রেজিস্টার', c1.status === 201)
  const c1Token = (c1.json as { token?: string }).token!

  const c2Phone = `018${Math.floor(10000000 + Math.random() * 89999999)}`
  const c1User = (c1.json as { user?: { referralCode?: string } }).user!
  const c2 = await api('/api/auth/register', { body: { name: 'রেফারড', phone: c2Phone, password: 'test12345', deviceId: 'p3-2', referralCode: c1User.referralCode } })
  t('রেফারড রেজিস্টার (কোডসহ)', c2.status === 201)
  const c2Token = (c2.json as { token?: string }).token!

  // প্রথম-অর্ডার ভেরিফিকেশনের জন্য সিকিউরিটি প্রশ্ন সেট (OTP-নেই ফ্লো)
  const sqc1 = await api('/api/auth/security-questions', { token: c1Token, body: { questions: [{ question: 'আপনার প্রথম স্কুলের নাম?', answer: 'পিঃ৩ স্কুল' }] } })
  const sqc2 = await api('/api/auth/security-questions', { token: c2Token, body: { questions: [{ question: 'আপনার প্রথম স্কুলের নাম?', answer: 'পিঃ৩ স্কুল' }] } })
  t('সিকিউরিটি প্রশ্ন সেট', sqc1.status < 300 && sqc2.status < 300)

  // রেফারেল রেকর্ড PENDING আছে কি না
  const ref = await prisma.referral.findFirst({ where: { referredId: (c2.json as { user?: { id?: string } }).user!.id } })
  t('রেফারেল PENDING', ref?.status === 'PENDING')

  // ─── ২. পুল → ভ্যারিয়েন্ট/জোন আইডি ────────────────────────────────────────
  const pull = await api('/api/sync/pull', { token: c2Token, body: {} })
  const tables = (pull.json as { tables?: Record<string, { rows: Record<string, unknown>[] }> }).tables!
  // নির্দিষ্ট SKU — pull-এর রো-অর্ডার অনির্দিষ্ট, তাই ডিটারমিনিস্টিক নির্বাচন
  const variant = tables.product_variants.rows.find((v) => v.sku === 'LED12W-WHITE') as unknown as { id: string; price: string; productId: string }
  const product = tables.products.rows.find((p) => p.id === variant.productId) as unknown as { id: string; title: string; retailPrice: string; currentPrice: string }
  // চালু জোন নির্বাচন — pull-এ বন্ধ জোনও আসে (আগে rows[0] বন্ধ জোন হলে অর্ডার
  // 'জোনের বাইরে' চার্জে যেত — টেস্টের ভুল, অ্যাপের নয়)
  const zone = tables.zones.rows.find((z) => z.isActive === true) as { id: string; deliveryCharge: string; minOrder: string; freeDeliveryThreshold: string }
  t('ক্যাটালগ পুল', !!variant && !!product && !!zone)
  // স্টক পুলে নেই (সার্ভার-অথরিটেটিভ) — DB থেকে প্রাথমিক মান
  const stockBefore = (await prisma.productVariant.findUnique({ where: { id: variant.id } }))!.stockQty

  // ─── ৩. লোকেশন (আউটবক্স প্যাটার্নে পুশ) ────────────────────────────────────
  const locId = `loc-${Date.now().toString(36)}`
  const locPush = await api('/api/sync/push', {
    token: c2Token,
    body: { deviceId: 'p3-2', mutations: [{ id: `m-${Math.random()}`, table: 'customer_locations', op: 'insert', rowId: locId, row: { label: 'বাড়ি', address: 'সেক্টর ৭ উত্তরা', lat: 23.87, lng: 90.4 }, updatedAt: new Date().toISOString() }] },
  })
  t('লোকেশন পুশ', (locPush.json as { results?: { status: string }[] }).results?.[0]?.status === 'applied')

  // ─── ৪. অর্ডার পুশ (COD) — সার্ভার-ট্রাস্টেড হিসাব ───────────────────────────
  const orderId = `ord-${Date.now().toString(36)}`
  const idemKey = `idem-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
  const qty = 3 // জোনের minOrder ৳500 — ৳210×৩ = ৳৬৩০
  const orderPush = await api('/api/sync/push', {
    token: c2Token,
    body: {
      deviceId: 'p3-2',
      mutations: [{
        id: `m-${Math.random()}`, table: 'orders', op: 'insert', rowId: orderId,
        row: {
          idempotencyKey: idemKey,
          paymentMethod: 'COD',
          locationId: locId,
          zoneId: zone.id,
          securityAnswer: 'পিঃ৩ স্কুল', // প্রথম অর্ডার ভেরিফিকেশন
          items: [{ productId: product.id, variantId: variant.id, quantity: qty }],
          notes: 'টেস্ট অর্ডার',
        },
        updatedAt: new Date().toISOString(),
      }],
    },
  })
  const oRes = (orderPush.json as { results?: { status: string; message?: string; serverRow?: Record<string, unknown> }[] }).results?.[0]
  t('অর্ডার applied', oRes?.status === 'applied', JSON.stringify(oRes?.message))
  const order = oRes?.serverRow as Record<string, unknown> & { items?: Record<string, unknown>[] }
  const expectedSub = Number(variant.price) * qty
  const expectedSave = Math.max(0, (Number(product.retailPrice) - Number(variant.price)) * qty)
  const freeDelivery = expectedSub >= Number(zone.freeDeliveryThreshold)
  const expectedCharge = freeDelivery ? 0 : Number(zone.deliveryCharge)
  t('সাবটোটাল সার্ভার-হিসাব', Number(order?.subtotal) === expectedSub, `got ${order?.subtotal} want ${expectedSub}`)
  t('সাশ্রয় হিসাব (বাজার-পাইকারি)', Number(order?.savingsAmount) === expectedSave, `got ${order?.savingsAmount}`)
  t('ডেলিভারি চার্জ/ফ্রি-থ্রেশহোল্ড', Number(order?.deliveryCharge) === expectedCharge)
  t('items snapshot', Array.isArray(order?.items) && order.items.length === 1)
  t('OTP জেনারেট হয়েছে', typeof order?.deliveryOtp === 'string' && (order.deliveryOtp as string).length === 6)
  const otp = order?.deliveryOtp as string

  // ─── ৫. অফলাইন রিট্রাই — একই idempotencyKey → duplicate (নতুন অর্ডার নয়) ──
  const retry = await api('/api/sync/push', {
    token: c2Token,
    body: { deviceId: 'p3-2', mutations: [{ id: `m-${Math.random()}`, table: 'orders', op: 'insert', rowId: `ord-else-${Date.now()}`, row: { idempotencyKey: idemKey, paymentMethod: 'COD', items: [{ productId: product.id, variantId: variant.id, quantity: 1 }] }, updatedAt: new Date().toISOString() }] },
  })
  const retryRes = (retry.json as { results?: { status: string }[] }).results?.[0]
  t('রিট্রাই duplicate (ডুপ্লিকেট অর্ডার নয়)', retryRes?.status === 'duplicate')

  // ─── ৬. স্টক ডিক্রিমেন্ট ────────────────────────────────────────────────────
  const vAfter = await prisma.productVariant.findUnique({ where: { id: variant.id } })
  t('স্টক কমেছে', vAfter!.stockQty === stockBefore - qty, `got ${vAfter!.stockQty} want ${stockBefore - qty}`)

  // ─── ৭. WALLET ইনসাফিসিয়েন্ট → rejected ────────────────────────────────────
  const walletFail = await api('/api/sync/push', {
    token: c2Token,
    body: { deviceId: 'p3-2', mutations: [{ id: `m-${Math.random()}`, table: 'orders', op: 'insert', rowId: `ord-w-${Date.now()}`, row: { idempotencyKey: `idem-w-${Date.now()}`, paymentMethod: 'WALLET', items: [{ productId: product.id, variantId: variant.id, quantity: 999 }] }, updatedAt: new Date().toISOString() }] },
  })
  const wRes = (walletFail.json as { results?: { status: string; message?: string }[] }).results?.[0]
  t('ওয়ালেট ইনসাফিসিয়েন্ট rejected', wRes?.status === 'rejected', wRes?.message)

  // ─── ৮. স্টাফ ফ্লো: confirm → assign → pickup → on the way ─────────────────
  const riderLogin = await api('/api/auth/login', { body: { phone: riderPhone, password: 'rider12345', deviceId: 'rider-dev' } })
  const riderToken = (riderLogin.json as { token?: string }).token!

  // সাধারণ কাস্টমার স্ট্যাটাস বদলাতে পারবে না
  const custTry = await api(`/api/orders/${orderId}/status`, { token: c2Token, body: { status: 'CONFIRMED' } })
  t('কাস্টমার স্ট্যাটাস বদলাতে পারে না (CONFIRMED)', custTry.status === 403)

  // অ্যাডমিন লগইন — টেস্ট-নিজস্ব সাময়িক অ্যাডমিন (production অ্যাডমিনের পাসওয়ার্ড
  // টেস্টে হার্ডকোড করা ছিল — বদলালেই পুরো স্যুট ফেল করত)
  const adminPhone = `019${Math.floor(10000000 + Math.random() * 89999999)}`
  const adminHash2 = await bcrypt.hash('TempAdmin-Test-2026!', 10)
  const tempAdmin = await prisma.user.create({ data: { id: `admin-test-${Date.now()}`, name: 'টেস্ট অ্যাডমিন', phone: adminPhone, role: 'admin', isVerified: true, verifiedAt: new Date(), referralCode: `TA${Date.now() % 100000}`, createdAt: new Date(), updatedAt: new Date() } })
  await prisma.authIdentity.create({ data: { userId: tempAdmin.id, provider: 'phone_password', identifier: adminPhone, secretHash: adminHash2, isVerified: true, updatedAt: new Date() } })
  const adminLogin = await api('/api/auth/login', { body: { phone: adminPhone, password: 'TempAdmin-Test-2026!', deviceId: 'admin-dev' } })
  const adminToken = (adminLogin.json as { token?: string }).token
  t('অ্যাডমিন লগইন (টেস্ট-অ্যাডমিন)', !!adminToken)

  const st1 = await api(`/api/orders/${orderId}/status`, { token: adminToken, body: { status: 'CONFIRMED' } })
  t('CONFIRMED', st1.status === 200)
  const st2 = await api(`/api/orders/${orderId}/status`, { token: adminToken, body: { status: 'PACKING' } })
  t('PACKING', st2.status === 200)
  const st3 = await api(`/api/orders/${orderId}/status`, { token: adminToken, body: { status: 'READY' } })
  t('READY', st3.status === 200)
  const st4 = await api(`/api/orders/${orderId}/status`, { token: adminToken, body: { status: 'ASSIGNED', riderId: rider.id } })
  t('ASSIGNED (রাইডার)', st4.status === 200)

  // ভুল সিকোয়েন্স ব্লক
  const badSeq = await api(`/api/orders/${orderId}/status`, { token: adminToken, body: { status: 'PENDING' } })
  t('অবৈধ ট্রানজিশন ব্লক', badSeq.status === 403)

  const st5 = await api(`/api/orders/${orderId}/status`, { token: riderToken, body: { status: 'PICKED_UP' } })
  t('রাইডার PICKED_UP', st5.status === 200)
  const st6 = await api(`/api/orders/${orderId}/status`, { token: riderToken, body: { status: 'ON_THE_WAY' } })
  t('রাইডার ON_THE_WAY', st6.status === 200)

  // রাইডার deliveryOtp দেখবে না (pull hidden)
  const riderPull = await api('/api/sync/pull', { token: riderToken, body: { tables: ['orders'] } })
  const riderOrders = ((riderPull.json as { tables?: Record<string, { rows: Record<string, unknown>[] }> }).tables?.orders?.rows ?? []) as Record<string, unknown>[]
  const rOrder = riderOrders.find((o) => o.id === orderId)
  t('রাইডারের পুলে OTP নেই', rOrder !== undefined && rOrder.deliveryOtp === undefined)

  // ─── ৯. ভুল OTP → ব্যর্থ ────────────────────────────────────────────────────
  const badOtp = await api(`/api/orders/${orderId}/status`, { token: riderToken, body: { status: 'DELIVERED', otp: '000000' } })
  t('ভুল OTP ব্লক', badOtp.status === 400)

  // ─── ১০. সঠিক OTP → DELIVERED → রেফারেল আনলক (দ্বিতীয়ার্থ ৳৫০+৳৫০) ────────
  const goodOtp = await api(`/api/orders/${orderId}/status`, { token: riderToken, body: { status: 'DELIVERED', otp } })
  t('DELIVERED (OTP প্রুফ)', goodOtp.status === 200)

  const refAfter = await prisma.referral.findUnique({ where: { id: ref!.id } })
  t('রেফারেল UNLOCKED', refAfter?.status === 'UNLOCKED')

  const c1Id = (c1.json as { user?: { id?: string } }).user!.id
  const c2Id = (c2.json as { user?: { id?: string } }).user!.id
  // ওয়ালেট সিস্টেম বাদ — বোনাস এখন টোকেনে (PointTxn EARN, refbonus কী) — লেগাসি wallet-চেক বদলে
  const refBonusTxns = await prisma.pointTxn.count({ where: { orderId, type: 'EARN', idempotencyKey: { contains: 'refbonus' } } })
  t('রেফারেল বোনাস টোকেন (রেফারার+রেফারড EARN)', refBonusTxns === 2, `got ${refBonusTxns}`)
  const w1 = await prisma.user.findUnique({ where: { id: c1Id }, select: { pointsBalance: true } })
  const w2 = await prisma.user.findUnique({ where: { id: c2Id }, select: { pointsBalance: true } })
  t('রেফারার টোকেন-ব্যালেন্স বেড়েছে', Number(w1?.pointsBalance) > 0, `got ${w1?.pointsBalance}`)
  t('রেফারড টোকেন-ব্যালেন্স বেড়েছে', Number(w2?.pointsBalance) > 0, `got ${w2?.pointsBalance}`)

  // সেভিংস লগ + totalSaved
  const savings = await prisma.savingsLog.count({ where: { orderId } })
  t('SavingsLog তৈরি', savings === 1)
  const c2User = await prisma.user.findUnique({ where: { id: c2Id } })
  t('totalSaved বেড়েছে', Number(c2User?.totalSaved) === expectedSave, `got ${c2User?.totalSaved}`)

  // টাইমলাইন
  const timeline = await prisma.orderTimeline.count({ where: { orderId } })
  t('টাইমলাইন ৮ এন্ট্রি', timeline === 8, `got ${timeline}`)

  // ─── ১১. ট্র্যাকিং: রাইডার পুশ + কাস্টমার রিড ──────────────────────────────
  const trk = await api('/api/sync/push', {
    token: riderToken,
    body: { deviceId: 'rider-dev', mutations: [{ id: `m-${Math.random()}`, table: 'tracking_logs', op: 'insert', rowId: `trk-${Date.now()}`, row: { orderId, lat: 23.9, lng: 90.41, accuracy: 12, speed: 5.5, source: 'RIDER_APP', recordedAt: new Date().toISOString() }, updatedAt: new Date().toISOString() }] },
  })
  t('রাইডার GPS পুশ applied', (trk.json as { results?: { status: string }[] }).results?.[0]?.status === 'applied')

  const trackRead = await api(`/api/orders/${orderId}/tracking`, { token: c2Token })
  t('কাস্টমার ট্র্যাকিং পড়তে পারে', trackRead.status === 200 && ((trackRead.json as { points?: unknown[] }).points?.length ?? 0) >= 1)

  // অন্য ইউজার পড়তে পারবে না
  const trackDenied = await api(`/api/orders/${orderId}/tracking`, { token: c1Token })
  t('অন্য কাস্টমার ট্র্যাকিং পায় না', trackDenied.status === 403)

  // ─── ১২. ডিমান্ড সিগন্যাল ──────────────────────────────────────────────────
  const kw = 'রড-' + Math.random().toString(36).slice(2, 6)
  const d1 = await api('/api/demand', { token: c2Token, body: { keyword: kw, categoryId: product.id } })
  const d2 = await api('/api/demand', { token: c1Token, body: { keyword: kw, categoryId: product.id } })
  t('ডিমান্ড তৈরি + একত্রীকরণ', d1.status === 201 && d2.status === 200 && (d2.json as { aggregated?: boolean }).aggregated === true)

  console.log(`\nফলাফল: ${pass} পাস, ${fail} ফেল`)
  await prisma.$disconnect()
  process.exit(fail > 0 ? 1 : 0)
}

main().catch(async (e) => {
  console.error('✖ টেস্ট ব্যর্থ:', e)
  await prisma.$disconnect()
  process.exit(1)
})
