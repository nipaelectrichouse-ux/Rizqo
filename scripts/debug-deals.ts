import dotenv from 'dotenv'; dotenv.config({ override: true })
/**
 * রিজকো ডিবাগ — FlashDeal অবস্থা দেখা + টানা ২টি ডিল তৈরির টেস্ট
 * (শেষে টেস্ট-ডিলগুলো মুছে ফেলা হয়)
 */
import { PrismaClient } from '../src/generated/prisma/client'
import { PrismaMariaDb } from '@prisma/adapter-mariadb'
import { mariadbConfigFromUrl } from '../src/lib/db-config'

const url = process.env.DATABASE_URL!
const adapter = new PrismaMariaDb(mariadbConfigFromUrl(url))
const prisma = new PrismaClient({ adapter })

async function main(): Promise<void> {
  const now = new Date()
  const deals = await prisma.flashDeal.findMany({
    include: { items: { select: { productId: true } } },
    orderBy: { createdAt: 'desc' },
  })
  console.log('=== বর্তমান FlashDeal সংখ্যা:', deals.length)
  for (const d of deals) {
    const live = d.isActive && (!d.startsAt || d.startsAt <= now) && (!d.endsAt || d.endsAt >= now)
    console.log(`- [${d.id}] "${d.title}" active=${d.isActive} live=${live} tokenOnly=${d.tokenOnly} items=${d.items.length} starts=${d.startsAt?.toISOString() ?? '-'} ends=${d.endsAt?.toISOString() ?? '-'} created=${d.createdAt.toISOString()}`)
  }

  // টেস্ট — টানা ৩টি ডিল তৈরি (মিনি-রিপ্রোডাকশন)
  const products = await prisma.product.findMany({ select: { id: true }, take: 2 })
  console.log('\n=== টেস্ট: টানা ৩টি ডিল তৈরি ===')
  for (let i = 1; i <= 3; i++) {
    try {
      const created = await prisma.flashDeal.create({
        data: {
          id: `test-deal-${Date.now()}-${i}`,
          title: `টেস্ট ডিল ${i}`,
          discountType: 'PERCENT',
          discountValue: 5,
          isActive: false,
          createdAt: new Date(),
          updatedAt: new Date(),
          ...(products.length && i === 1 ? { items: { create: products.map((p) => ({ productId: p.id })) } } : {}),
        },
      })
      console.log(`✔ ডিল ${i} তৈরি হয়েছে: ${created.id}`)
    } catch (e) {
      console.log(`✘ ডিল ${i} ব্যর্থ:`, e instanceof Error ? e.message.slice(0, 300) : e)
    }
  }

  // ক্লিনআপ
  const del = await prisma.flashDeal.deleteMany({ where: { title: { startsWith: 'টেস্ট ডিল' } } })
  console.log('\nক্লিনআপ — টেস্ট ডিল মুছে গেছে:', del.count)

  // প্রোডাক্ট-লেভেল tokenOnly কত পণ্য?
  const tokenProducts = await prisma.product.count({ where: { tokenOnly: true } })
  console.log('\ntokenOnly=true প্রোডাক্ট সংখ্যা:', tokenProducts)
  const totalProducts = await prisma.product.count()
  console.log('মোট প্রোডাক্ট:', totalProducts)
}

main()
  .then(() => prisma.$disconnect())
  .catch((e) => { console.error('FATAL', e); process.exit(1) })
