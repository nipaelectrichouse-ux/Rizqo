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
  // URL-পার্সার — পাসওয়ার্ডে @/:/স্পেশাল-ক্যারেক্টার থাকলে পুরনো রেজেক্স চুপচাপ ভেঙে পড়ত
  if (!url.startsWith('mysql://')) {
    throw new Error('DATABASE_URL ফরম্যাট ভুল — mysql://user:pass@host:port/db হওয়া উচিত (রানটাইম শুধু TiDB/MySQL-ই সাপোর্ট করে)')
  }
  try {
    const u = new URL(url)
    return {
      host: u.hostname,
      port: Number(u.port || '3306'),
      user: decodeURIComponent(u.username),
      password: decodeURIComponent(u.password),
      database: u.pathname.replace(/^\//, '') || 'rizqo',
      params: u.searchParams,
    }
  } catch {
    throw new Error('DATABASE_URL ফরম্যাট ভুল — mysql://user:pass@host:port/db হওয়া উচিত')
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
    // ULTRA-FAST: প্রস্তুত-স্টেটমেন্ট ক্যাশ — আগে ০ ছিল (প্রতি কুয়েরি re-prepare = বাড়তি RTT-কাজ);
    // TiDB সার্ভার-সাইড prepared statement সাপোর্ট করে
    prepareCacheLength: 64,
  }
}
