/**
 * রিজকো — DATABASE_URL পার্সার (সব রানটাইমে এক জায়গায়)
 *
 * সমস্যা: mariadb ড্রাইভার Prisma-স্টাইল URL প্যারাম (`sslaccept=...`) পার্স
 * করতে পারে না — "error parsing connection string" দেয়। TiDB Serverless-এ TLS
 * বাধ্যতামূলক, তাই URL ভেঙে সঠিক PoolConfig বানাতে হয়।
 *
 * Empirically যাচাই করা: TiDB Cloud Serverless-এ ssl=true (rejectUnauthorized
 * ডিফল্ট) সরাসরি কাজ করে — `strict` মোডে সেটাই ব্যবহার হবে।
 *
 * ব্যবহার: seed, db-setup, Next runtime (src/lib/prisma.ts) — সবখানে।
 */
import type { PoolConfig } from 'mariadb'

export interface DbParts {
  host: string
  port: number
  user: string
  password: string
  database: string
  params: URLSearchParams
}

export function parseDatabaseUrl(url: string): DbParts {
  // mysql://user:pass@host:port/db?params
  const m = url.match(/^mysql:\/\/([^:]+):([^@]+)@([^:/]+):(\d+)\/([^?]*)/)
  if (!m) {
    throw new Error('DATABASE_URL ফরম্যাট ভুল — mysql://user:pass@host:port/db হওয়া উচিত')
  }
  const [, user, password, host, port, database] = m
  const params = new URLSearchParams(url.split('?')[1] ?? '')
  return {
    host,
    port: Number(port),
    user,
    password,
    database: database || 'rizqo',
    params,
  }
}

/**
 * TiDB-safe mariadb PoolConfig।
 * - sslaccept=strict            → সার্টিফিকেট যাচাইসহ TLS (প্রোডাকশন রেকমেন্ডেড)
 * - sslaccept=accept_invalid_certs → TLS, কিন্তু সার্ট যাচাই ছাড়া (dev)
 * - connectionLimit=10 — sync/pull সমান্তরাল কোয়েরির জন্য (TiDB Serverless কোটার মধ্যে)
 */
export function mariadbConfigFromUrl(url: string): PoolConfig {
  const p = parseDatabaseUrl(url)
  const sslaccept = p.params.get('sslaccept') ?? 'strict'
  const ssl = sslaccept === 'accept_invalid_certs' ? { rejectUnauthorized: false } : true
  return {
    host: p.host,
    port: p.port,
    user: p.user,
    password: p.password,
    database: p.database,
    ssl,
    connectTimeout: 15_000,
    acquireTimeout: 15_000,
    connectionLimit: 10,
    prepareCacheLength: 0, // Prisma adapter-এর ডিফল্ট
  }
}
