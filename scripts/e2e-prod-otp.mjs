// E2E smoke: pull refreshIds (cursor-bypass) rescues stale order rows with deliveryOtp
import bcrypt from '/home/z/my-project/Rizqo/node_modules/bcryptjs/index.js'
import mariadb from 'mariadb'
import { spawn } from 'node:child_process'

const BASE = "https://rizqo-five.vercel.app"
const PW = 'RizqoTest2026'
const CUST_PHONE = '01999777666'
const RIDER_PHONE = '01999777677'
const now = new Date().toISOString().slice(0, 19).replace('T', ' ')

const conn = await mariadb.createConnection({
  host: 'gateway01.ap-southeast-1.prod.aws.tidbcloud.com', port: 4000,
  user: '3wQLiLss46N8m36.root', password: 'rGBlGhH8N3iERjnN', database: 'rizqo',
  ssl: { rejectUnauthorized: false },
})

// ── cleanup leftovers (rerun-safe) ──
await conn.query("DELETE FROM `Order` WHERE orderNo LIKE 'RZQ-TEST-%'")
await conn.query("DELETE FROM AuthIdentity WHERE identifier IN (?, ?)", [CUST_PHONE, RIDER_PHONE])
await conn.query("DELETE FROM `User` WHERE phone IN (?, ?)", [CUST_PHONE, RIDER_PHONE])

// ── seed test users + order ──
const hash = await bcrypt.hash(PW, 10)
const custId = 'e2e-cust-' + Date.now()
const riderId = 'e2e-rider-' + Date.now()
const orderId = 'e2e-ord-' + Date.now()
await conn.query(
  `INSERT INTO \`User\` (id, name, phone, role, isVerified, isActive, referralCode, createdAt, updatedAt)
   VALUES (?, 'E2E কাস্টমার', ?, 'customer', 1, 1, ?, ?, ?)`,
  [custId, CUST_PHONE, 'E2E' + Date.now() % 100000, now, now],
)
await conn.query(
  `INSERT INTO AuthIdentity (id, userId, provider, identifier, secretHash, createdAt, updatedAt)
   VALUES (?, ?, 'phone_password', ?, ?, ?, ?)`,
  ['e2e-id-' + Date.now(), custId, CUST_PHONE, hash, now, now],
)
await conn.query(
  `INSERT INTO \`User\` (id, name, phone, role, isVerified, isActive, referralCode, createdAt, updatedAt)
   VALUES (?, 'E2E রাইডার', ?, 'rider', 1, 1, ?, ?, ?)`,
  [riderId, RIDER_PHONE, 'E2R' + Date.now() % 100000, now, now],
)
await conn.query(
  `INSERT INTO AuthIdentity (id, userId, provider, identifier, secretHash, createdAt, updatedAt)
   VALUES (?, ?, 'phone_password', ?, ?, ?, ?)`,
  ['e2e-idr-' + Date.now(), riderId, RIDER_PHONE, hash, now, now],
)
await conn.query(
  `INSERT INTO \`Order\` (id, orderNo, customerId, riderId, status, deliveryGroup, subtotal, deliveryCharge, total,
     savingsAmount, discountAmount, pointsEarned, pointsRedeemed, paymentMethod, idempotencyKey, deliveryOtp,
     createdAt, updatedAt)
   VALUES (?, 'RZQ-TEST-0001', ?, ?, 'ON_THE_WAY', 'REGULAR', 500, 40, 540, 60, 0, 0, 0, 'COD', ?, '654321', ?, ?)`,
  [orderId, custId, riderId, 'e2e-idem-' + Date.now(), now, now],
)
console.log('seeded:', { custId, orderId })

// ── start built server ──
const server = spawn('npm', ['run', 'start', '--', '-p', '3111'], { cwd: '/home/z/my-project/Rizqo', stdio: 'pipe' })
const waitFor = async (ms) => new Promise((r) => setTimeout(r, ms))
let up = false
for (let i = 0; i < 60 && !up; i++) {
  await waitFor(1000)
  try { const r = await fetch(BASE + '/api/growth'); up = r.status < 500 } catch { /* retry */ }
}
if (!up) { console.error('SERVER DID NOT START'); server.kill(); process.exit(1) }
console.log('server up')

const login = async (phone) => {
  const r = await fetch(BASE + '/api/auth/login', {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ phone, password: PW }),
  })
  const j = await r.json()
  if (!r.ok) throw new Error('login failed: ' + JSON.stringify(j))
  return j.token ?? j.data?.token ?? j.data?.accessToken ?? j.accessToken
}
const pull = async (token, body) => {
  const r = await fetch(BASE + '/api/sync/pull', {
    method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
    body: JSON.stringify(body),
  })
  return r.json()
}

const custToken = await login(CUST_PHONE)
const riderToken = await login(RIDER_PHONE)
console.log('logged in both')

let pass = 0, failCount = 0
const check = (name, cond, detail = '') => {
  console.log((cond ? '✔ PASS' : '✘ FAIL') + ' — ' + name + (detail ? ` (${detail})` : ''))
  cond ? pass++ : failCount++
}

// future cursor — cursor-based pull must NOT return the test order
const futureCursor = new Date(Date.now() + 60_000).toISOString()

// 1. cursor-past + refreshIds → order row WITH deliveryOtp comes back (the fix)
const j1 = await pull(custToken, { since: futureCursor, refreshIds: { orders: [orderId] } })
const rows1 = j1.tables?.orders?.rows ?? []
const row1 = rows1.find((r) => r.id === orderId)
check('refreshIds bypasses cursor and returns stale order', Boolean(row1), `${rows1.length} rows`)
check('row carries deliveryOtp', row1?.deliveryOtp === '654321', String(row1?.deliveryOtp))
check('row carries orderNo', row1?.orderNo === 'RZQ-TEST-0001', String(row1?.orderNo))

// 2. cursor-past without refreshIds → nothing (control)
const j2 = await pull(custToken, { since: futureCursor })
const rows2 = j2.tables?.orders?.rows ?? []
check('control: cursor-only pull does not return old order', !rows2.some((r) => r.id === orderId), `${rows2.length} rows`)

// 3. security: foreign order id must NOT come back
const j3 = await pull(custToken, { since: futureCursor, refreshIds: { orders: ['1127d76c-6034-49bf-b6f1-f4c2edc2f540'] } })
const rows3 = j3.tables?.orders?.rows ?? []
check('security: foreign order blocked by scope', !rows3.some((r) => r.orderNo === 'RZQ-261228-3868'), `${rows3.length} rows`)

// 4. rider: OTP stripped even with refreshIds
const j4 = await pull(riderToken, { since: futureCursor, refreshIds: { orders: [orderId] } })
const r4 = (j4.tables?.orders?.rows ?? []).find((r) => r.id === orderId)
check('rider pull still hides deliveryOtp', Boolean(r4) && r4.deliveryOtp === undefined, String(r4?.deliveryOtp))

// ── cleanup ──
await conn.query("DELETE FROM `Order` WHERE orderNo LIKE 'RZQ-TEST-%'")
await conn.query("DELETE FROM AuthIdentity WHERE identifier IN (?, ?)", [CUST_PHONE, RIDER_PHONE])
await conn.query("DELETE FROM `User` WHERE phone IN (?, ?)", [CUST_PHONE, RIDER_PHONE])
await conn.end()
server.kill('SIGTERM')
console.log(`\n${pass} passed, ${failCount} failed`)
process.exit(failCount ? 1 : 0)
