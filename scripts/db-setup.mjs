#!/usr/bin/env node
/**
 * রিজকো — TiDB setup: ডাটাবেস `rizqo` তৈরি (না থাকলে) + কানেকশন যাচাই।
 * চালানো: node scripts/db-setup.mjs
 */
import { config as dotenvConfig } from 'dotenv'
import { resolve, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

dotenvConfig({ override: true, path: resolve(dirname(fileURLToPath(import.meta.url)), '..', '.env') })

const url = process.env.DATABASE_URL
if (!url) {
  console.error('✖ DATABASE_URL নেই')
  process.exit(1)
}

// URL parse: mysql://user:pass@host:port/db?params
const m = url.match(/^mysql:\/\/([^:]+):([^@]+)@([^:/]+):(\d+)\/([^?]*)/)
if (!m) {
  console.error('✖ DATABASE_URL পার্স করা যায়নি')
  process.exit(1)
}
const [, user, password, host, port, dbName] = m

console.log(`→ TiDB ${host}:${port} (user: ${user.slice(0, 12)}…) যাচাই হচ্ছে`)

const mariadb = await import('mariadb').catch(() => null)
if (!mariadb) {
  console.error('✖ mariadb প্যাকেজ নেই — npm install চালান')
  process.exit(1)
}

const conn = await mariadb.default.createConnection({
  host,
  port: Number(port),
  user,
  password,
  ssl: { rejectUnauthorized: false }, // TiDB Serverless TLS
  connectTimeout: 15000,
})

const version = await conn.query('SELECT VERSION() v')
console.log('✔ কানেক্ট হয়েছে — TiDB version:', version[0].v)

// ডাটাবেস তৈরি
await conn.query(`CREATE DATABASE IF NOT EXISTS \`${dbName}\` COLLATE utf8mb4_unicode_ci`)
await conn.query(`USE \`${dbName}\``)
const tables = await conn.query('SHOW TABLES')
console.log(`✔ ডাটাবেস "${dbName}" প্রস্তুত — এখন ${tables.length}টি টেবিল আছে`)

await conn.end()
console.log('সম্পন্ন ✔ — এখন `npm run db:push` চালান')
