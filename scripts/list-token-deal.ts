import dotenv from 'dotenv'
dotenv.config({ override: true })
import { PrismaMariaDb } from '@prisma/adapter-mariadb'
import { mariadbConfigFromUrl } from '../src/lib/db-config'
import { PrismaClient } from '../src/generated/prisma/client'

const prisma = new PrismaClient({ adapter: new PrismaMariaDb(mariadbConfigFromUrl(process.env.DATABASE_URL!)) })

async function main(): Promise<void> {
  const deal = await prisma.flashDeal.findFirst({
    where: { isActive: true, tokenOnly: true },
    include: { items: { include: { product: { select: { slug: true, title: true, currentPrice: true } } } } },
  })
  for (const it of deal?.items ?? []) console.log(it.product.slug, '|', it.product.title, '|', it.product.currentPrice)
  await prisma.$disconnect()
}

main().catch((e) => { console.error('FATAL', e); process.exit(1) })
