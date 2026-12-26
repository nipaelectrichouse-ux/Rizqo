#!/usr/bin/env node
/** ডায়াগ: সর্বশেষ customer-এর bcrypt হ্যাশ যাচাই */
import { config as dotenvConfig } from 'dotenv'
import { resolve, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
dotenvConfig({ override: true, path: resolve(dirname(fileURLToPath(import.meta.url)), '..', '.env') })

const mariadb = (await import('mariadb')).default
const bcrypt = (await import('bcryptjs')).default

const url = process.env.DATABASE_URL
const m = url.match(/^mysql:\/\/([^:]+):([^@]+)@([^:/]+):(\d+)\/([^?]*)/)
const conn = await mariadb.createConnection({
  host: m[3], port: Number(m[4]), user: m[1], password: m[2], database: 'rizqo', ssl: { rejectUnauthorized: false },
})
const rows = await conn.query(
  "SELECT ai.secretHash AS h, u.phone AS p, u.failedLoginCount AS f, u.lockedUntil AS l FROM `AuthIdentity` ai JOIN `User` u ON u.id = ai.userId ORDER BY u.createdAt DESC LIMIT 3",
)
console.log(JSON.stringify(rows.map((r) => ({ phone: r.p, hashPrefix: r.h?.slice(0, 10), hashLen: r.h?.length, fails: r.f, locked: r.l })), null, 1))
const last = rows.find((r) => r.p?.startsWith('019'))
if (last) {
  console.log('verify test12345:', await bcrypt.compare('test12345', last.h))
  console.log('verify newpass123:', await bcrypt.compare('newpass123', last.h))
}
await conn.end()
process.exit(0)
