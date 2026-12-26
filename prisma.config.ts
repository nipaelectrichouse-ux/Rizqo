// ============================================================================
// রিজকো — Prisma 7 কনফিগ
// Prisma 7 থেকে connection URL schema.prisma-তে থাকে না — এখানে থাকে।
// এই URL শুধু Prisma CLI (db push / migrate / studio) ব্যবহার করে।
// রানটাইম ক্লায়েন্ট (Next.js) driver adapter ব্যবহার করে — src/lib/prisma.ts
// (Phase 2-তে আসছে)।
//
// নোট: sandbox/হোস্ট এনভায়রনমেন্টে অন্য DATABASE_URL প্রিসেট থাকতে পারে —
// তাই আমাদের .env-কে override:true দিয়ে লোড করা হয়।
// ============================================================================
import { config as dotenvConfig } from 'dotenv'
import { resolve } from 'node:path'
import { defineConfig } from 'prisma/config'

dotenvConfig({ override: true, path: resolve(__dirname, '.env') })

export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: {
    path: 'prisma/migrations',
    seed: 'tsx prisma/seed.ts',
  },
  datasource: {
    url: process.env.DATABASE_URL!,
  },
})
