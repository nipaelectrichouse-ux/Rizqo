/**
 * রিজকো — নতুন ফিচার Smoke Test (Phase 8):
 *   ১. Masked phone view (admin orders) + reveal-phone API + audit
 *   ২. Audit log viewer API
 *   ৩. প্রথম অর্ডার ভেরিফিকেশন (সিকিউরিটি প্রশ্ন, OTP নেই)
 *   ৪. In-App Notification Center pull (customer scope via NotificationLog)
 *   ৫. Due-ledger API
 * চালাতে: server :3000 চালু রেখে  npx tsx scripts/test-phase8-missing.mts
 */
import { config } from 'dotenv'
config({ override: true })

const BASE = process.env.BASE_URL ?? 'http://localhost:3000'
let pass = 0
let failCount = 0

function check(name: string, cond: boolean, extra?: string): void {
  if (cond) {
    pass++
    console.log(`  ✔ ${name}`)
  } else {
    failCount++
    console.log(`  ✘ ${name}${extra ? ` — ${extra}` : ''}`)
  }
}

interface Json { [k: string]: unknown }

async function api(path: string, opts: { method?: string; token?: string; body?: Json } = {}): Promise<{ status: number; json: Json }> {
  const res = await fetch(`${BASE}${path}`, {
    method: opts.method ?? 'GET',
    headers: {
      'content-type': 'application/json',
      ...(opts.token ? { authorization: `Bearer ${opts.token}` } : {}),
    },
    ...(opts.body ? { body: JSON.stringify(opts.body) } : {}),
  })
  let json: Json = {}
  try { json = (await res.json()) as Json } catch { /* খালি */ }
  return { status: res.status, json }
}

async function main(): Promise<void> {
  console.log('╔════════════════════════════════════════╗')
  console.log('║  রিজকো — নতুন ফিচার Smoke Test        ║')
  console.log('╚════════════════════════════════════════╝')

  // ─── অ্যাডমিন লগইন ───
  // টেস্ট-নিজস্ব সাময়িক অ্যাডমিন — production অ্যাডমিনের পাসওয়ার্ড টেস্টে হার্ডকোড ছিল
  const { prisma } = await import('../src/lib/prisma')
  const { hashPassword } = await import('../src/lib/auth/password')
  const tempPhone = `019${Math.floor(10000000 + Math.random() * 89999999)}`
  const tempAdmin = await prisma.user.create({ data: { id: `ph8admin-${Date.now()}`, name: 'ফেজ৮ টেস্ট অ্যাডমিন', phone: tempPhone, role: 'admin', isVerified: true, verifiedAt: new Date(), referralCode: `P8${Date.now() % 100000}`, createdAt: new Date(), updatedAt: new Date() } })
  await prisma.authIdentity.create({ data: { userId: tempAdmin.id, provider: 'phone_password', identifier: tempPhone, secretHash: await hashPassword('Phase8-Admin-Test-2026!'), isVerified: true, updatedAt: new Date() } })
  const admin = await api('/api/auth/login', { method: 'POST', body: { phone: tempPhone, password: 'Phase8-Admin-Test-2026!', deviceId: 'test-phase8', platform: 'WEB' } })
  const adminToken = String(admin.json.token ?? '')
  check('অ্যাডমিন লগইন', admin.status === 200 && adminToken.length > 10)

  // ─── ১. মাস্কড ফোন ভিউ ───
  const ordersRes = await api('/api/admin/orders?take=5', { token: adminToken })
  const orders = (ordersRes.json.orders ?? []) as Array<{ id: string; customer?: { phone?: string } }>
  const firstWithPhone = orders.find((o) => o.customer?.phone)
  check('অর্ডার লিস্ট 200', ordersRes.status === 200)
  check('ফোন মাস্কড (017***678 ফরম্যাট)', Boolean(firstWithPhone && /^\d{3}\*\*\*\d{3}$/.test(firstWithPhone.customer!.phone!)), JSON.stringify(firstWithPhone?.customer?.phone))

  // ─── রিভিল + অডিট ───
  if (firstWithPhone) {
    const reveal = await api('/api/admin/reveal-phone', { method: 'POST', token: adminToken, body: { orderId: firstWithPhone.id } })
    check('রিভিল API 200 + পুরো নম্বর', reveal.status === 200 && /^\d{11}$/.test(String(reveal.json.customerPhone ?? '')), JSON.stringify(reveal.json.customerPhone))

    const audit = await api('/api/admin/audit?action=PHONE_REVEAL&take=5', { token: adminToken })
    const logs = (audit.json.logs ?? []) as unknown[]
    check('অডিট লগে PHONE_REVEAL আছে', audit.status === 200 && logs.length > 0)
    if (logs.length === 0) {
      // audit() ফায়ার-অ্যান্ড-ফরগেট — এক সেকেন্ড অপেক্ষা করে আরেকবার
      await new Promise((r) => setTimeout(r, 1500))
      const audit2 = await api('/api/admin/audit?action=PHONE_REVEAL&take=5', { token: adminToken })
      const logs2 = (audit2.json.logs ?? []) as unknown[]
      check('অডিট লগে PHONE_REVEAL আছে (রিট্রাই)', logs2.length > 0)
    }

    const auditAll = await api('/api/admin/audit?take=20', { token: adminToken })
    check('অডিট ভিউয়ার লিস্ট 200', auditAll.status === 200)
  }

  // ─── ৩. প্রথম অর্ডার ভেরিফিকেশন (OTP নেই) ───
  const newPhone = `019${String(Date.now()).slice(-8)}`
  const reg = await api('/api/auth/register', {
    method: 'POST',
    body: { name: 'ফেজ৮ কাস্টমার', phone: newPhone, password: 'Test-Phase8-pass!', deviceId: 'test-phase8-cust', platform: 'WEB' },
  })
  const custToken = String(reg.json.token ?? '')
  check('নতুন কাস্টমার রেজিস্টার', reg.status === 201 && custToken.length > 10)

  // সিকিউরিটি প্রশ্ন সেট
  const sq = await api('/api/auth/security-questions', { method: 'POST', token: custToken, body: { questions: [{ question: 'আপনার প্রথম স্কুলের নাম?', answer: 'রিজকো মডেল স্কুল' }] } })
  check('সিকিউরিটি প্রশ্ন সেট', sq.status === 200 || sq.status === 201)

  // প্রোডাক্ট/ভ্যারিয়েন্ট আনা
  const pull = await api('/api/sync/pull', { method: 'POST', token: custToken, body: { tables: ['products', 'product_variants'] } })
  const prods = (((pull.json.tables ?? {}) as Json).products as Json | undefined)?.rows as Array<Json> | undefined
  const vars = (((pull.json.tables ?? {}) as Json).product_variants as Json | undefined)?.rows as Array<Json> | undefined
  const prod = prods?.[0]
  const variant = prod && vars?.find((v) => v.productId === prod.id)
  check('পুলে প্রোডাক্ট আছে', Boolean(prod))

  // উত্তর ছাড়া অর্ডার → প্রত্যাখ্যাত
  if (prod && custToken) {
    const noAns = await api('/api/sync/push', {
      method: 'POST',
      token: custToken,
      body: { deviceId: 'test-phase8-cust', mutations: [{ id: 'ph8-noans-1', table: 'orders', op: 'insert', rowId: 'ph8order-noans', updatedAt: new Date().toISOString(), row: { customerId: reg.json.user ? (reg.json.user as Json).id : '', idempotencyKey: 'ph8-idem-noans-001', paymentMethod: 'COD', items: [{ productId: prod.id, variantId: variant?.id ?? undefined, quantity: 1 }] } }] },
    })
    const results = (noAns.json.results ?? []) as Array<Json>
    check('উত্তর ছাড়া অর্ডার প্রত্যাখ্যাত (ভেরিফিকেশন দাবি)', results[0]?.status === 'rejected' && String(results[0]?.message ?? '').includes('সিকিউরিটি প্রশ্নের উত্তর'), JSON.stringify(results[0]?.message ?? ''))

    // ভুল উত্তর → প্রত্যাখ্যাত
    const wrong = await api('/api/sync/push', {
      method: 'POST',
      token: custToken,
      body: { deviceId: 'test-phase8-cust', mutations: [{ id: 'ph8-wrong-1', table: 'orders', op: 'insert', rowId: 'ph8order-wrong', updatedAt: new Date().toISOString(), row: { customerId: reg.json.user ? (reg.json.user as Json).id : '', idempotencyKey: 'ph8-idem-wrong-001', paymentMethod: 'COD', securityAnswer: 'ভুল উত্তর', items: [{ productId: prod.id, variantId: variant?.id ?? undefined, quantity: 1 }] } }] },
    })
    const wres = (wrong.json.results ?? []) as Array<Json>
    check('ভুল উত্তর প্রত্যাখ্যাত', wres[0]?.status === 'rejected' && String(wres[0]?.message ?? '').includes('মিলেনি'), JSON.stringify(wres[0]?.message ?? ''))

    // সঠিক উত্তর → applied + isVerified
    const right = await api('/api/sync/push', {
      method: 'POST',
      token: custToken,
      body: { deviceId: 'test-phase8-cust', mutations: [{ id: `ph8-right-${Date.now()}`, table: 'orders', op: 'insert', rowId: `ph8order-right-${Date.now()}`, updatedAt: new Date().toISOString(), row: { customerId: reg.json.user ? (reg.json.user as Json).id : '', idempotencyKey: `ph8-idem-right-${Date.now()}`, paymentMethod: 'COD', securityAnswer: 'রিজকো মডেল স্কুল', items: [{ productId: prod.id, variantId: variant?.id ?? undefined, quantity: 1 }] } }] },
    })
    const rres = (right.json.results ?? []) as Array<Json>
    check('সঠিক উত্তরে অর্ডার applied', rres[0]?.status === 'applied' || rres[0]?.status === 'duplicate', JSON.stringify(rres[0]?.status ?? right.json))

    const me = await api('/api/auth/me', { token: custToken })
    check('কাস্টমার isVerified=true', Boolean((me.json.user as Json | undefined)?.isVerified))
  }

  // ─── ৪. In-App Notification Center pull ───
  const myId = reg.json.user ? String((reg.json.user as Json).id ?? '') : ''
  if (myId && adminToken) {
    const notif = await api('/api/admin/notifications', {
      method: 'POST',
      token: adminToken,
      body: { title: 'ফেজ৮ টেস্ট পুশ', body: 'নোটিফিকেশন সেন্টার যাচাই', priority: 'NORMAL', targetType: 'USER', targetFilterJson: { userIds: [myId] } },
    })
    check('অ্যাডমিন টার্গেটেড পুশ 201', notif.status === 201 || notif.status === 200, JSON.stringify(notif.json))

    const pullN = await api('/api/sync/pull', { method: 'POST', token: custToken, body: { tables: ['notifications'] } })
    const rows = (((pullN.json.tables ?? {}) as Json).notifications as Json | undefined)?.rows as Array<Json> | undefined
    const got = rows?.some((r) => String(r.title ?? '') === 'ফেজ৮ টেস্ট পুশ')
    check('কাস্টমার নোটিফিকেশন সেন্টারে পেয়েছে (owner scope)', Boolean(got), JSON.stringify(rows?.map((r) => r.title)))
  }

  // ─── ৫. Due-ledger API ───
  // বাকি-খাতা (DueLedger) সিস্টেম বাদ দেওয়া হয়েছে (মালিকের নির্দেশে) — 404-ই সঠিক
  const due = await api('/api/admin/due-ledger', { token: adminToken })
  check('Due-ledger সরানো (404)', due.status === 404)
  const hist = firstWithPhone
    ? await api(`/api/admin/price-history?productId=${'x'.repeat(20)}`, { token: adminToken })
    : null
  if (hist) check('Price-history অজানা প্রোডাক্টে 404', hist.status === 404)

  console.log(`\nফলাফল: ${pass} পাস, ${failCount} ফেল`)
  if (failCount > 0) process.exit(1)
}

void main()
