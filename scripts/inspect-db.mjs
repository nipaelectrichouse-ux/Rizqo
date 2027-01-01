// ডিবি অবস্থা যাচাই — কী কী আছে
import { config as dotenvConfig } from 'dotenv'
import { resolve } from 'node:path'
dotenvConfig({ override: true, path: resolve('/home/z/my-project/workspace/Rizqo', '.env') })

const { PrismaClient } = await import('@prisma/client')
const { PrismaMariaDb } = await import('@prisma/adapter-mariadb')

const adapter = new PrismaMariaDb({
  host: 'gateway01.ap-southeast-1.prod.aws.tidbcloud.com',
  port: 4000,
  user: '3wQLiLss46N8m36.root',
  password: 'rGBlGhH8N3iERjnN',
  database: 'rizqo',
  ssl: { rejectUnauthorized: false },
  connectionLimit: 5,
})
const prisma = new PrismaClient({ adapter })

const counts = {}
for (const m of ['user', 'category', 'product', 'productVariant', 'order', 'banner', 'offer', 'coupon', 'zone', 'review']) {
  try {
    counts[m] = await prisma[m].count()
  } catch (e) {
    counts[m] = `ERR: ${String(e.message).slice(0, 60)}`
  }
}
console.log('COUNTS:', JSON.stringify(counts, null, 2))

const products = await prisma.product.findMany({
  select: { id: true, title: true, slug: true, currentPrice: true, retailPrice: true, imagesJson: true, isActive: true },
  take: 20,
}).catch((e) => { console.log('product query err:', e.message); return [] })
console.log('PRODUCTS:', JSON.stringify(products, null, 1).slice(0, 3000))

const cats = await prisma.category.findMany({ select: { id: true, name: true, slug: true, parentId: true } }).catch(() => [])
console.log('CATEGORIES:', JSON.stringify(cats))

const banners = await prisma.banner.findMany({ select: { title: true, image: true, isActive: true } }).catch(() => [])
console.log('BANNERS:', JSON.stringify(banners))

const zones = await prisma.zone.findMany({ select: { name: true, deliveryCharge: true, freeDeliveryThreshold: true, isActive: true } }).catch(() => [])
console.log('ZONES:', JSON.stringify(zones))

const admins = await prisma.user.findMany({ where: { role: { in: ['super_admin', 'admin'] } }, select: { phone: true, name: true, role: true }, take: 5 }).catch(() => [])
console.log('ADMINS:', JSON.stringify(admins))
process.exit(0)
