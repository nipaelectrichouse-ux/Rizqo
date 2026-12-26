/**
 * রিজকো — Prisma 7 রানটাইম ক্লায়েন্ট (driver adapter)
 *
 * Prisma 7-এ connection URL schema-তে থাকে না; রানটাইমে driver adapter
 * বাধ্যতামূলক। আমরা @prisma/adapter-mariadb ব্যবহার করি (TiDB = MySQL প্রোটোকল)।
 *
 * Next.js dev hot-reload-এ বারবার কানেকশন না খুলতে globalThis-এ সিঙ্গেলটন।
 */
import { PrismaMariaDb } from '@prisma/adapter-mariadb'
import { PrismaClient } from '@/generated/prisma/client'
import { mariadbConfigFromUrl } from './db-config'

const globalForPrisma = globalThis as unknown as { rizqoPrisma?: PrismaClient }

export function getPrisma(): PrismaClient {
  if (!globalForPrisma.rizqoPrisma) {
    const url = process.env.DATABASE_URL
    if (!url) throw new Error('DATABASE_URL সেট নেই — .env চেক করুন')
    const adapter = new PrismaMariaDb(mariadbConfigFromUrl(url))
    globalForPrisma.rizqoPrisma = new PrismaClient({ adapter })
  }
  return globalForPrisma.rizqoPrisma
}

/** সুবিধার জন্য ডিফল্ট এক্সপোর্ট — API route-গুলোতে `import { prisma } from '@/lib/prisma'` */
export const prisma = /* @__PURE__ */ getPrisma()
