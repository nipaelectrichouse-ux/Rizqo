/**
 * রিজকো — GrowthSetting ডাটা-মাইগ্রেশন (একবার চালানো হয়):
 *  1. সংরক্ষিত বাংলা টেক্সটে 'পয়েন্ট' → 'টোকেন' (points.earnedNote ইত্যাদি)
 *  2. signup সেকশনের পুরনো welcomeGiftTk/referrerBonusTk → welcomeGiftPoints/referrerBonusPoints
 *  3. delivery/footer সেকশন ডিফল্ট বসানো (না থাকলে)
 * চালানো: npx tsx scripts/migrate-growth-token.mts
 */
import { config as dotenvConfig } from 'dotenv'
import { resolve } from 'node:path'
dotenvConfig({ override: true, path: resolve(process.cwd(), '.env') })

import { PrismaMariaDb } from '@prisma/adapter-mariadb'
import { PrismaClient } from '../src/generated/prisma/client'
import { mariadbConfigFromUrl } from '../src/lib/db-config'

const adapter = new PrismaMariaDb(mariadbConfigFromUrl(process.env.DATABASE_URL ?? ''))
const prisma = new PrismaClient({ adapter })

function bnReplace(s: unknown): string {
  return String(s ?? '').split('পয়েন্ট').join('টোকেন')
}

async function main() {
  const rows = await prisma.growthSetting.findMany()
  for (const row of rows) {
    const v = row.value
    if (v == null || typeof v !== 'object' || Array.isArray(v)) continue
    const o = { ...(v as Record<string, unknown>) }
    let changed = false

    // সব স্ট্রিং-ফিল্ডে পয়েন্ট→টোকেন (earnedNote, নোট-জাতীয় লেবেল)
    for (const [k, val] of Object.entries(o)) {
      if (typeof val === 'string' && val.includes('পয়েন্ট')) {
        o[k] = bnReplace(val)
        changed = true
      }
    }

    // signup — Tk→Points ফিল্ড-রিনেম
    if (row.key === 'signup') {
      if (o.welcomeGiftPoints == null && o.welcomeGiftTk != null) { o.welcomeGiftPoints = Math.max(0, Math.trunc(Number(o.welcomeGiftTk) || 0)); changed = true }
      if (o.referrerBonusPoints == null && o.referrerBonusTk != null) { o.referrerBonusPoints = Math.max(0, Math.trunc(Number(o.referrerBonusTk) || 0)); changed = true }
      delete o.welcomeGiftTk
      delete o.referrerBonusTk
    }

    // offerStack.walletLine — ওয়ালেট-টেক্সট টোকেন-টেক্সটে
    if (row.key === 'offerStack' && typeof o.walletLine === 'string' && o.walletLine.includes('ওয়ালেট')) {
      o.walletLine = 'প্রতিটি অর্ডারে রিজকো টোকেন জমে — পরের চেকআউটে টাকায় বদলান'
      changed = true
    }

    if (changed) {
      await prisma.growthSetting.update({ where: { key: row.key }, data: { value: o as never, updatedAt: new Date() } })
      console.log(`updated: ${row.key}`)
    }
  }

  // footer/delivery সেকশন নেই থাকলে ডিফল্ট বসাও (স্টোরফ্রন্ট ডিফল্ট ব্যবহার করবে, তবু স্পষ্ট রাখি)
  const have = new Set((await prisma.growthSetting.findMany({ select: { key: true } })).map((r) => r.key))
  if (!have.has('footer')) {
    await prisma.growthSetting.create({ data: { key: 'footer', value: { enabled: true, badges: ['✔ ১০০% অরিজিনাল পণ্যের নিশ্চয়তা', '✔ ডেলিভারিতে OTP যাচাই — নিরাপদ হ্যান্ডওভার', '✔ সারা ঢাকায় দ্রুত ডেলিভারি'] }, updatedAt: new Date() } })
    console.log('created: footer (৭ দিনে রিটার্ন বাদ)')
  }
  if (!have.has('delivery')) {
    await prisma.growthSetting.create({ data: { key: 'delivery', value: { outsideCharge: 80, outsideMinOrder: 0, outsideLabel: 'জোনের বাইরে' }, updatedAt: new Date() } })
    console.log('created: delivery (outsideCharge 80)')
  }
  // লেগাসি PointTxn-নোটে পয়েন্ট→টোকেন (অ্যাকাউন্ট-হিস্টোরিতে দেখায়)
  const oldNotes = await prisma.pointTxn.findMany({ where: { note: { contains: 'পয়েন্ট' } }, select: { id: true, note: true } })
  for (const t of oldNotes) {
    await prisma.pointTxn.update({ where: { id: t.id }, data: { note: bnReplace(t.note) } })
  }
  if (oldNotes.length) console.log(`pointTxn notes rewritten: ${oldNotes.length}`)

  console.log('done')
}

main().catch((e) => { console.error(e); process.exit(1) }).finally(() => prisma.$disconnect())
