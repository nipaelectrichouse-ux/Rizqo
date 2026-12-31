#!/usr/bin/env node
/**
 * রিজকো — Phase 2 ইন্টিগ্রেশন টেস্ট (Auth + Sync)
 * চালানো: node scripts/test-phase2.mjs [baseUrl]
 * শর্ত: dev server চালু থাকতে হবে।
 */
const BASE = process.argv[2] ?? 'http://localhost:3000'

let pass = 0
let fail = 0
function t(name, cond, extra = '') {
  if (cond) {
    pass++
    console.log(`  ✔ ${name}`)
  } else {
    fail++
    console.log(`  ✖ ${name} ${extra}`)
  }
}

async function api(path, opts = {}) {
  const res = await fetch(BASE + path, {
    method: opts.method ?? (opts.body ? 'POST' : 'GET'),
    headers: { 'Content-Type': 'application/json', ...(opts.token ? { Authorization: `Bearer ${opts.token}` } : {}) },
    body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
  })
  const json = await res.json().catch(() => null)
  return { status: res.status, json }
}

const phone = `019${Math.floor(10000000 + Math.random() * 89999999)}`

console.log('━━ রিজকো Phase 2 টেস্ট ━━')

// ─── ১. রেজিস্টার ───
const reg = await api('/api/auth/register', {
  body: { name: 'ইন্টিগ্রেশন টেস্ট', phone, password: 'test12345', deviceId: 'itest-1' },
})
t('রেজিস্টার 201', reg.status === 201 && reg.json.ok)
// ওয়ালেট-সিস্টেম বাদ (টোকেন-সিস্টেম); উপহার এখন শুধু রেফারেল-কোড দিয়ে জয়েনে —
// কোড ছাড়া জয়েন = ০ টোকেন (register-route নিয়ম)
t('ওয়ালেট-সিস্টেম বাদ (wallet ফিল্ড নেই)', reg.json?.wallet === undefined)
t('কোড-ছাড়া জয়েনে কোনো টোকেন নেই (নিয়ম অনুযায়ী)', Number(reg.json?.user?.pointsBalance ?? 0) === 0)
const REG_TOKEN = reg.json?.token
t('টোকেন এসেছে', typeof REG_TOKEN === 'string' && REG_TOKEN.startsWith('rzq1_'))

// ─── ২. ডুপ্লিকেট রেজিস্টার ব্লক ───
const dup = await api('/api/auth/register', { body: { name: 'ডুপ', phone, password: 'test12345' } })
t('ডুপ্লিকেট ফোন 409', dup.status === 409)

// ─── ৩. ভুল পাসওয়ার্ড জেনেরিক ───
const wrong = await api('/api/auth/login', { body: { phone, password: 'wrongwrong' } })
t('ভুল পাসওয়ার্ড 401 জেনেরিক', wrong.status === 401 && wrong.json.error.code === 'INVALID_CREDENTIALS')

// ─── ৪. লগইন ───
const login = await api('/api/auth/login', { body: { phone, password: 'test12345', deviceId: 'itest-1' } })
t('লগইন 200', login.status === 200 && login.json.ok)
t('রেফারেল কোড ফরম্যাট', /^RZQ-[A-Z2-9]{6}$/.test(login.json?.user?.referralCode ?? ''))
// একই ডিভাইসে পুনর্লগইনে টোকেন রোটেট হয় — রেজিস্টার-টোকেন মৃত হওয়া উচিত
const regTokenDead = await api('/api/auth/me', { token: REG_TOKEN })
t('রোটেশনে পুরনো টোকেন মৃত', regTokenDead.status === 401)
const TOKEN = login.json.token

// ─── ৫. /me ───
const me = await api('/api/auth/me', { token: TOKEN })
t('/me 200', me.status === 200 && me.json.user.phone === phone)
t('সেশন লিস্টে বর্তমান ডিভাইস', Array.isArray(me.json.sessions) && me.json.sessions.some((s) => s.current))

// ─── ৬. টোকেন ছাড়া /me → 401 ───
const anon = await api('/api/auth/me')
t('অথেন্টিকেটেড 401', anon.status === 401)

// ─── ৭. পুল (ক্যাটালগ) ───
const pull = await api('/api/sync/pull', { token: TOKEN, body: {} })
t('পুল 200', pull.status === 200 && pull.json.ok)
t('ক্যাটালগ টেবিল এসেছে', ['zones', 'categories', 'products', 'product_variants', 'banners', 'offers', 'price_history'].every((k) => Array.isArray(pull.json.tables[k]?.rows)))
t('পুলে পার্সোনাল টেবিলও', ['orders', 'customer_locations', 'referrals'].every((k) => Array.isArray(pull.json.tables[k]?.rows)))
t('intent_events পুল নয় (push-only)', pull.json.tables.intent_events === undefined)
t('সিড করা প্রোডাক্ট এসেছে', (pull.json.tables.products?.rows?.length ?? 0) >= 2)
const CURSOR = pull.json.cursor

// ─── ৮. কাস্টমার স্টাফ-টেবিল পুল পারবে না ───
const pullStaff = await api('/api/sync/pull', { token: TOKEN, body: { tables: ['ledger_movements', 'audit_logs', 'demand_signals'] } })
t('কাস্টমার স্টাফ-টেবিল পায় না', Object.keys(pullStaff.json.tables ?? {}).length === 0)

// ─── ৯. পুশ: লোকেশন insert ───
const locId = 'loc-' + Math.random().toString(36).slice(2, 12)
const push1 = await api('/api/sync/push', {
  token: TOKEN,
  body: {
    deviceId: 'itest-1',
    mutations: [
      {
        id: 'm1-' + Math.random().toString(36).slice(2, 8),
        table: 'customer_locations',
        op: 'insert',
        rowId: locId,
        row: { label: 'বাড়ি', address: 'উত্তরা সেক্টর ৭', lat: 23.87, lng: 90.4, isDefault: true, isVerified: false },
        updatedAt: new Date().toISOString(),
      },
    ],
  },
})
t('লোকেশন পুশ applied', push1.json?.results?.[0]?.status === 'applied')
t('customerId সার্ভার-ফোর্সড', push1.json.results[0].serverRow?.customerId === reg.json.user.id)
t('updatedAt সার্ভার-নিয়ন্ত্রিত', typeof push1.json.results[0].serverRow?.updatedAt === 'string')

// ─── ১০. অজানা ফিল্ড স্ট্রিপ + সার্ভার-ফিল্ড জোর ───
const loc2 = 'loc-' + Math.random().toString(36).slice(2, 12)
const push2 = await api('/api/sync/push', {
  token: TOKEN,
  body: {
    deviceId: 'itest-1',
    mutations: [
      {
        id: 'm2-' + Math.random().toString(36).slice(2, 8),
        table: 'customer_locations',
        op: 'insert',
        rowId: loc2,
        row: { label: 'দোকান', lat: 23.8, lng: 90.35, customerId: 'HACKED-USER', isVerified: true, evilField: 'x' },
        updatedAt: new Date().toISOString(),
      },
    ],
  },
})
const row2 = push2.json?.results?.[0]?.serverRow
t('sanitizer: customerId জোর করা যায় না', row2?.customerId === reg.json.user.id)
t('sanitizer: isVerified ক্লায়েন্ট-সেট যায় না', row2?.isVerified === false)
t('sanitizer: evilField বাদ', row2?.evilField === undefined)

// ─── ১১. LWW: পুরনো টাইমস্ট্যাম্প আপডেট → conflict ───
const conflict = await api('/api/sync/push', {
  token: TOKEN,
  body: {
    deviceId: 'itest-1',
    mutations: [
      {
        id: 'm3-' + Math.random().toString(36).slice(2, 8),
        table: 'customer_locations',
        op: 'update',
        rowId: locId,
        row: { label: 'পুরনো লেবেল', lat: 1, lng: 1 },
        updatedAt: new Date(Date.now() - 60_000).toISOString(), // ১ মিনিট আগে — পুরনো
      },
    ],
  },
})
t('LWW conflict', conflict.json?.results?.[0]?.status === 'conflict')
t('conflict-এ serverRow', conflict.json.results[0].serverRow?.id === locId)

// ─── ১২. LWW: নতুন টাইমস্ট্যাম্প → applied ───
const update = await api('/api/sync/push', {
  token: TOKEN,
  body: {
    deviceId: 'itest-1',
    mutations: [
      {
        id: 'm4-' + Math.random().toString(36).slice(2, 8),
        table: 'customer_locations',
        op: 'update',
        rowId: locId,
        row: { label: 'বাড়ি (নতুন)', lat: 23.88, lng: 90.41 },
        updatedAt: new Date(Date.now() + 5000).toISOString(),
      },
    ],
  },
})
t('LWW applied', update.json?.results?.[0]?.status === 'applied')

// ─── ১৩. অন্য ইউজারের রো আপডেট চেষ্টা → rejected ───
const reg2 = await api('/api/auth/register', { body: { name: 'দ্বিতীয়', phone: `016${Math.floor(10000000 + Math.random() * 89999999)}`, password: 'test12345', deviceId: 'itest-2' } })
const att = await api('/api/sync/push', {
  token: reg2.json.token,
  body: {
    deviceId: 'itest-2',
    mutations: [
      { id: 'm5-' + Math.random().toString(36).slice(2, 8), table: 'customer_locations', op: 'update', rowId: locId, row: { label: 'হ্যাক' }, updatedAt: new Date(Date.now() + 60000).toISOString() },
    ],
  },
})
t('ownership রোধ (rejected)', att.json?.results?.[0]?.status === 'rejected')

// ─── ১৪. append-only টেবিলে update ব্লক ───
const ieId = 'ie-' + Math.random().toString(36).slice(2, 12)
const ie1 = await api('/api/sync/push', {
  token: TOKEN,
  body: {
    deviceId: 'itest-1',
    mutations: [
      { id: 'm6-' + Math.random().toString(36).slice(2, 8), table: 'intent_events', op: 'insert', rowId: ieId, row: { type: 'SEARCH', query: 'তার' }, updatedAt: new Date().toISOString() },
    ],
  },
})
t('intent_event applied', ie1.json?.results?.[0]?.status === 'applied')
const ie2 = await api('/api/sync/push', {
  token: TOKEN,
  body: {
    deviceId: 'itest-1',
    mutations: [
      { id: 'm7-' + Math.random().toString(36).slice(2, 8), table: 'intent_events', op: 'update', rowId: ieId, row: { type: 'PURCHASE' }, updatedAt: new Date(Date.now() + 60000).toISOString() },
    ],
  },
})
t('append-only update rejected', ie2.json?.results?.[0]?.status === 'rejected')

// ─── ১৫. অর্ডার পুশ এখনো নয় (Phase 3) ───
const ordPush = await api('/api/sync/push', {
  token: TOKEN,
  body: {
    deviceId: 'itest-1',
    mutations: [
      { id: 'm8-' + Math.random().toString(36).slice(2, 8), table: 'orders', op: 'insert', rowId: 'ord-1', row: { orderNo: 'X' }, updatedAt: new Date().toISOString() },
    ],
  },
})
t('orders পুশ-নিষিদ্ধ (Phase 3 পর্যন্ত)', ordPush.json?.results?.[0]?.status === 'rejected')

// ─── ১৬. ভবিষ্যতের টাইমস্ট্যাম্প clamp ───
const future = await api('/api/sync/push', {
  token: TOKEN,
  body: {
    deviceId: 'itest-1',
    mutations: [
      { id: 'm9-' + Math.random().toString(36).slice(2, 8), table: 'customer_locations', op: 'insert', rowId: 'loc-f-' + Math.random().toString(36).slice(2, 8), row: { label: 'ভবিষ্যৎ', lat: 2, lng: 2 }, updatedAt: new Date(Date.now() + 86_400_000).toISOString() },
    ],
  },
})
const fRow = future.json?.results?.[0]?.serverRow
t('ভবিষ্যৎ clamp → সার্ভার টাইম', Math.abs(Date.parse(fRow?.updatedAt) - Date.now()) < 60_000)

// ─── ১৭. সিকিউরিটি প্রশ্ন সেট + রিসেট ───
const sec = await api('/api/auth/security-questions', { token: TOKEN, body: { questions: [{ question: 'মায়ের নাম?', answer: 'আয়েশা' }] } })
t('সিকিউরিটি প্রশ্ন সেট', sec.status === 200)
const qlist = await api(`/api/auth/security-questions?phone=${phone}`)
t('প্রশ্ন টেক্সট আসে, উত্তর নয়', qlist.json?.questions?.[0]?.question === 'মায়ের নাম?' && qlist.json.questions[0].answer === undefined)
const reset = await api('/api/auth/password-reset', { body: { phone, answers: [{ id: qlist.json.questions[0].id, answer: '  আয়েশা  ' }], newPassword: 'newpass123' } })
t('উত্তর দিয়ে রিসেট (ফাঁক-নিরপেক্ষ)', reset.status === 200)
const rel = await api('/api/auth/login', { body: { phone, password: 'test12345' } })
t('পুরনো পাসওয়ার্ড মৃত', rel.status === 401)
const rel2 = await api('/api/auth/login', { body: { phone, password: 'newpass123' } })
t('নতুন পাসওয়ার্ড চলে', rel2.status === 200)
const meAfter = await api('/api/auth/me', { token: TOKEN })
t('রিসেটে পুরনো সেশন revoke', meAfter.status === 401)

// ─── ১৮. রেট লিমিট (লগইন ৮/৫মিনিট ফোন-ভিত্তিক — একই ফোনে হাতুড়ে) ───
const rlPhone = `015${Math.floor(10000000 + Math.random() * 89999999)}`
let lastStatus = 0
for (let i = 0; i < 12; i++) {
  const r = await api('/api/auth/login', { body: { phone: rlPhone, password: 'nope12345' } })
  lastStatus = r.status
  if (r.status === 429) break
}
t('লগইন রেট-লিমিট 429 (ফোন-ভিত্তিক)', lastStatus === 429)

// ─── ১৯. লগআউট ───
const login3 = await api('/api/auth/login', { body: { phone, password: 'newpass123', deviceId: 'itest-1' } })
const out = await api('/api/auth/logout', { token: login3.json.token, method: 'POST' })
t('লগআউট', out.status === 200, `status=${out.status} body=${JSON.stringify(out.json).slice(0, 120)}`)
const meAfterOut = await api('/api/auth/me', { token: login3.json.token })
t('লগআউটে টোকেন মৃত', meAfterOut.status === 401)

console.log(`\nফলাফল: ${pass} পাস, ${fail} ফেল`)
process.exit(fail > 0 ? 1 : 0)
