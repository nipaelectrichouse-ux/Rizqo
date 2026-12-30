/**
 * রিজকো — প্রোডাকশন API এন্ড-টু-এন্ড টেস্ট
 * super_admin হয়ে লাইভ Vercel সাইটে টানা কয়েকটা ডিল তৈরির চেষ্টা —
 * ব্যবহারকারীর "r kono deal create kora jacce nh" বাগ রি-প্রোডিউস করতে।
 * টেস্ট-ডিল পরে মুছে ফেলা হয়।
 */
import dotenv from 'dotenv'
dotenv.config({ override: true })
import { createHash, randomBytes } from 'node:crypto'
import { PrismaMariaDb } from '@prisma/adapter-mariadb'
import { mariadbConfigFromUrl } from '../src/lib/db-config'
import { PrismaClient } from '../src/generated/prisma/client'

const prisma = new PrismaClient({ adapter: new PrismaMariaDb(mariadbConfigFromUrl(process.env.DATABASE_URL!)) })
const BASE = process.env.RIZQO_BASE ?? 'https://rizqo-five.vercel.app'

async function main(): Promise<void> {
  const admin = await prisma.user.findFirst({ where: { role: 'super_admin', isActive: true }, select: { id: true, name: true } })
  if (!admin) throw new Error('super_admin নেই')
  console.log('admin:', admin.name, admin.id)

  // টেস্ট সেশন মিন্ট
  const token = `rzq1_${randomBytes(32).toString('base64url')}`
  const hash = createHash('sha256').update(token).digest('hex')
  const deviceId = `debug-test-${Date.now()}`
  await prisma.deviceSession.upsert({
    where: { userId_deviceId: { userId: admin.id, deviceId } },
    update: { token: hash, isRevoked: false, expiresAt: new Date(Date.now() + 3600_000) },
    create: { userId: admin.id, deviceId, token: hash, platform: 'WEB', expiresAt: new Date(Date.now() + 3600_000), isRevoked: false, lastActiveAt: new Date() },
  })
  console.log('session minted')

  // প্রোডাক্ট আইডি
  const products = await prisma.product.findMany({ select: { id: true, title: true }, take: 2 })
  console.log('products:', products.map((p) => p.title).join(', '))

  const post = async (body: unknown): Promise<void> => {
    const res = await fetch(`${BASE}/api/admin/deals`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
      body: JSON.stringify(body),
    })
    const text = await res.text()
    console.log(`POST ${res.status}:`, text.slice(0, 400))
  }

  // টেস্ট ১ — সাধারণ ডিল
  await post({ title: 'ZZ-টেস্ট-ডিল-A', discountType: 'PERCENT', discountValue: 5, isActive: false, productIds: products.map((p) => p.id) })
  // টেস্ট ২ — টাইটেল বাংলা + সময়সহ (ইউজারের মতো)
  await post({ title: 'ZZ-টেস্ট-ডিল-B', subtitle: 'পরীক্ষা', discountType: 'PERCENT', discountValue: 10, startsAt: '2026-12-30T15:10:00.000Z', endsAt: '2026-12-31T11:10:00.000Z', isActive: true, tokenOnly: true, productIds: [products[0]?.id ?? ''] })

  // PATCH টেস্ট — তৈরি হওয়া ডিল এডিট
  const getRes = await fetch(`${BASE}/api/admin/deals`, { headers: { authorization: `Bearer ${token}` } })
  const gj = await getRes.json() as { deals?: { id: string; title: string }[] }
  const first = gj.deals?.[0]
  console.log('GET deals:', getRes.status, 'count=', gj.deals?.length, 'first=', first?.title)
  if (first) {
    const pres = await fetch(`${BASE}/api/admin/deals`, { method: 'PATCH', headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` }, body: JSON.stringify({ id: first.id, title: first.title + '-X', productIds: products.map((p) => p.id) }) })
    console.log('PATCH:', pres.status, (await pres.text()).slice(0, 200))
  }

  // ক্লিনআপ
  const del = await prisma.flashDeal.deleteMany({ where: { title: { startsWith: 'ZZ-টেস্ট-ডিল' } } })
  console.log('cleanup:', del.count)
  await prisma.deviceSession.deleteMany({ where: { deviceId: { startsWith: 'debug-test-' } } })
  console.log('session deleted')
  await prisma.$disconnect()
}

main().catch((e) => { console.error('FATAL', e); process.exit(1) })
