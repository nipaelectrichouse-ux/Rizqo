// Check deliveryOtp + timeline actorRole on live orders (mariadb connector works with TiDB)
import mariadb from 'mariadb'

const conn = await mariadb.createConnection({
  host: 'gateway01.ap-southeast-1.prod.aws.tidbcloud.com',
  port: 4000,
  user: '3wQLiLss46N8m36.root',
  password: 'rGBlGhH8N3iERjnN',
  database: 'rizqo',
  ssl: { rejectUnauthorized: false },
})

console.log('── Recent orders ──')
let rows = await conn.query("SELECT id, orderNo, status, deliveryOtp, otpVerifiedAt, createdAt FROM `Order` ORDER BY createdAt DESC LIMIT 8")
console.table(rows)

console.log('── Recent timeline (actorRole) ──')
rows = await conn.query(
  "SELECT o.orderNo, t.fromStatus, t.toStatus, t.actorRole, t.note, t.createdAt FROM `OrderTimeline` t LEFT JOIN `Order` o ON o.id = t.orderId ORDER BY t.createdAt DESC LIMIT 12",
)
console.table(rows)

console.log('── DELIVERED orders OTP state ──')
rows = await conn.query(
  "SELECT orderNo, status, deliveryOtp IS NOT NULL AS hasOtp, otpVerifiedAt, deliveredAt, createdAt FROM `Order` WHERE status='DELIVERED' ORDER BY createdAt DESC LIMIT 6",
)
console.table(rows)

await conn.end()
