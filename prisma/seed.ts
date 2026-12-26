/**
 * রিজকো — Phase 1.3 Seed
 *
 * স্পেক অনুযায়ী বেস সিড:
 *   • ১টি Zone (ডেমো — প্রোডাকশনে নিজের জোন বানাবেন)
 *   • ১টি super_admin (ফোন + পাসওয়ার্ড — OTP নেই) + AuthIdentity + Wallet
 *   • ৩টি Category (attributeSchemaJson সহ — ডায়নামিক ভ্যারিয়েন্ট ফর্মের ভিত)
 *
 * SEED_DEMO=true হলে ডেমো প্রোডাক্ট/ভ্যারিয়েন্ট/রেট-বুক/প্রাইস হিস্ট্রিও বসে —
 * "বাজারে ৳X — আমাদের ৳Y → আপনি ৳Z সাশ্রয়" হিসাবটা পরীক্ষা করার জন্য।
 *
 * চালানো: npm run db:seed
 * সব সিড idempotent — বারবার চালানো নিরাপদ (upsert/find-or-create)।
 */
import { config as dotenvConfig } from 'dotenv'
import { resolve } from 'node:path'
// sandbox/host-এ অন্য DATABASE_URL প্রিসেট থাকলেও আমাদের .env-ই সত্য
dotenvConfig({ override: true, path: resolve(__dirname, '..', '.env') })

import { PrismaMariaDb } from '@prisma/adapter-mariadb'
import bcrypt from 'bcryptjs'
import {
  PrismaClient,
  Role,
  StockMode,
  DeliveryGroup,
  LedgerType,
} from '../src/generated/prisma/client'
import { mariadbConfigFromUrl } from '../src/lib/db-config'

// ─── কানেকশন (Prisma 7: driver adapter) ───────────────────────────────────
// নোট: mariadb ড্রাইভার raw URL পার্স করতে পারে না (sslaccept প্যারাম) —
// তাই config object বানায় (src/lib/db-config.ts)
if (!process.env.DATABASE_URL) {
  console.error('✖ DATABASE_URL সেট নেই — .env ফাইল চেক করুন')
  process.exit(1)
}
const adapter = new PrismaMariaDb(mariadbConfigFromUrl(process.env.DATABASE_URL))
const prisma = new PrismaClient({ adapter })

const now = () => new Date()

function envOr(name: string, fallback: string): string {
  return process.env[name] && process.env[name]!.length > 0 ? process.env[name]! : fallback
}

async function main() {
  const seedDemo = envOr('SEED_DEMO', 'true') === 'true'
  console.log('সিড শুরু… (SEED_DEMO=' + seedDemo + ')')

  // ─── ১. Zone ──────────────────────────────────────────────────────────────
  const zone =
    (await prisma.zone.findFirst({
      where: { name: 'উত্তরা', district: 'ঢাকা' },
    })) ??
    (await prisma.zone.create({
      data: {
        name: 'উত্তরা',
        upazila: 'উত্তরা',
        district: 'ঢাকা',
        deliveryCharge: 60,
        minOrder: 500,
        freeDeliveryThreshold: 2000,
        createdAt: now(),
        updatedAt: now(),
      },
    }))
  console.log('✔ Zone:', zone.name)

  // ─── ২. super_admin (OTP নেই — ফোন + পাসওয়ার্ড) ──────────────────────────
  const adminPhone = envOr('ADMIN_PHONE', '01700000001')
  const adminPassword = envOr('ADMIN_PASSWORD', 'rizqo-dev-only')
  if (process.env.ADMIN_PASSWORD) {
    console.log('✔ ADMIN_PASSWORD env থেকে নেওয়া হয়েছে')
  } else {
    console.log('⚠ ADMIN_PASSWORD env নেই — ডেভ ডিফল্ট ব্যবহার হচ্ছে। প্রোডাকশনে অবশ্যই বদলাবেন!')
  }

  const adminHash = await bcrypt.hash(adminPassword, 10)

  const admin =
    (await prisma.user.findUnique({ where: { phone: adminPhone } })) ??
    (await prisma.user.create({
      data: {
        name: 'রিজকো সুপার অ্যাডমিন',
        phone: adminPhone,
        role: Role.super_admin,
        isVerified: true,
        verifiedAt: now(),
        referralCode: 'RIZQO-ADMIN',
        zoneId: zone.id,
        createdAt: now(),
        updatedAt: now(),
      },
    }))

  // AuthIdentity — ভবিষ্যতে FB/Google এই টেবিলেই যোগ হবে
  await prisma.authIdentity.upsert({
    where: { provider_identifier: { provider: 'phone_password', identifier: adminPhone } },
    update: { secretHash: adminHash, isVerified: true },
    create: {
      userId: admin.id,
      provider: 'phone_password',
      identifier: adminPhone,
      secretHash: adminHash,
      isVerified: true,
      verifiedAt: now(),
      createdAt: now(),
      updatedAt: now(),
    },
  })

  // ওয়ালেট অ্যাকাউন্ট (unified wallet)
  await prisma.walletAccount.upsert({
    where: { userId: admin.id },
    update: {},
    create: { userId: admin.id, createdAt: now(), updatedAt: now() },
  })
  console.log('✔ super_admin:', adminPhone, '(role: super_admin)')

  // ─── ৩. ৩টি Category (attributeSchemaJson — ডায়নামিক ভ্যারিয়েন্ট স্কিমা) ───
  const categories = [
    {
      slug: 'electrical',
      name: 'ইলেকট্রিক্যাল',
      deliveryGroup: DeliveryGroup.REGULAR,
      attributeSchemaJson: {
        variantAttributes: [
          { key: 'wattage', labelBn: 'ওয়াট', type: 'number', unitBn: 'W', filterable: true },
          { key: 'color', labelBn: 'রং', type: 'select', options: ['সাদা', 'হলুদ', 'লাল', 'নীল'], filterable: true },
          { key: 'brand', labelBn: 'ব্র্যান্ড', type: 'select', filterable: true },
        ],
        searchAliases: ['তার', 'বাল্ব', 'সুইচ', 'socket', 'cable', 'wire', 'led'],
      },
      sortOrder: 1,
    },
    {
      slug: 'hardware-tools',
      name: 'হার্ডওয়্যার ও টুলস',
      deliveryGroup: DeliveryGroup.HEAVY,
      attributeSchemaJson: {
        variantAttributes: [
          { key: 'size', labelBn: 'সাইজ', type: 'select', filterable: true },
          { key: 'material', labelBn: 'উপাদান', type: 'select', filterable: true },
        ],
        searchAliases: ['হাতুড়ি', 'স্ক্রু', 'pliers', 'hammer', 'tool'],
      },
      sortOrder: 2,
    },
    {
      slug: 'household',
      name: 'গৃহস্থালি',
      deliveryGroup: DeliveryGroup.REGULAR,
      attributeSchemaJson: {
        variantAttributes: [
          { key: 'packSize', labelBn: 'প্যাক সাইজ', type: 'number', unitBn: 'পিস', filterable: true },
        ],
        searchAliases: ['বাসন', 'কল', 'broom', 'jharu', 'মগ'],
      },
      sortOrder: 3,
    },
  ]

  const catIds: Record<string, string> = {}
  for (const c of categories) {
    const row = await prisma.category.upsert({
      where: { slug: c.slug },
      update: { name: c.name, attributeSchemaJson: c.attributeSchemaJson, updatedAt: now() },
      create: {
        slug: c.slug,
        name: c.name,
        deliveryGroup: c.deliveryGroup,
        attributeSchemaJson: c.attributeSchemaJson,
        sortOrder: c.sortOrder,
        createdAt: now(),
        updatedAt: now(),
      },
    })
    catIds[c.slug] = row.id
    console.log('✔ Category:', c.name)
  }

  // ─── ৪. ডেমো প্রোডাক্ট (সাশ্রয় হিসাব যাচাইয়ের জন্য) ──────────────────────
  if (seedDemo) {
    const products = [
      {
        slug: 'led-bulb-12w',
        title: 'LED বাল্ব ১২ ওয়াট',
        categorySlug: 'electrical',
        stockMode: StockMode.TRACKED,
        basePrice: 210,
        floorPrice: 190,
        ceilingPrice: 260,
        retailPrice: 260,
        currentPrice: 210,
        trustBadges: ['১০০% অরিজিনাল', '৭ দিনে রিটার্ন'],
        variants: [
          { sku: 'LED12W-WHITE', unitName: 'পিস', unitCapacity: 1, price: 210, stockQty: 120, attrs: { wattage: 12, color: 'সাদা' } },
          { sku: 'LED12W-PACK10', unitName: 'প্যাক (১০ পিস)', unitCapacity: 10, price: 2050, stockQty: 15, attrs: { wattage: 12, packSize: 10 } },
        ],
      },
      {
        slug: 'electric-cable-15mm',
        title: 'ইলেকট্রিক তার ১.৫ মিমি (৯১ মিটার রোল)',
        categorySlug: 'electrical',
        stockMode: StockMode.TRACKED,
        basePrice: 1450,
        floorPrice: 1380,
        ceilingPrice: 1650,
        retailPrice: 1650,
        currentPrice: 1450,
        trustBadges: ['১০০% অরিজিনাল', '৭ দিনে রিটার্ন'],
        variants: [
          { sku: 'CBL15M-ROL', unitName: 'রোল (৯১ মিটার)', unitCapacity: 91, price: 1450, stockQty: 40, attrs: { material: 'কপার' } },
        ],
      },
    ]

    for (const p of products) {
      const savings = p.retailPrice - p.currentPrice
      const product = await prisma.product.upsert({
        where: { slug: p.slug },
        update: { currentPrice: p.currentPrice, retailPrice: p.retailPrice, updatedAt: now() },
        create: {
          slug: p.slug,
          title: p.title,
          categoryId: catIds[p.categorySlug],
          stockMode: p.stockMode,
          basePrice: p.basePrice,
          floorPrice: p.floorPrice,
          ceilingPrice: p.ceilingPrice,
          retailPrice: p.retailPrice,
          currentPrice: p.currentPrice,
          trustBadges: p.trustBadges,
          createdAt: now(),
          updatedAt: now(),
        },
      })

      for (const v of p.variants) {
        await prisma.productVariant.upsert({
          where: { sku: v.sku },
          update: { price: v.price, updatedAt: now() },
          create: {
            productId: product.id,
            sku: v.sku,
            unitName: v.unitName,
            unitCapacity: v.unitCapacity,
            attributesJson: v.attrs,
            price: v.price,
            stockQty: v.stockQty,
            createdAt: now(),
            updatedAt: now(),
          },
        })
      }

      // রেট-বুক (UNLIMITED মোড/রেট কপির ভিত) — কারেন্ট রেট
      await prisma.rateBookEntry.upsert({
        where: { id: `rb-${p.slug}` },
        update: {},
        create: {
          id: `rb-${p.slug}`,
          productId: product.id,
          unit: 'পিস',
          rate: p.basePrice,
          isCurrent: true,
          createdAt: now(),
          updatedAt: now(),
        },
      })

      // প্রাইস হিস্ট্রি — "কমেছে" হাইলাইটের ভিত্তি
      const histCount = await prisma.priceHistory.count({ where: { productId: product.id } })
      if (histCount === 0) {
        await prisma.priceHistory.create({
          data: {
            productId: product.id,
            previousPrice: null,
            price: p.currentPrice,
            reason: 'SEED_INITIAL',
          },
        })
      }

      // স্টক লেজার — opening stock (append-only)
      const ledCount = await prisma.ledgerMovement.count({
        where: { referenceType: 'SEED', referenceId: product.id },
      })
      if (ledCount === 0) {
        for (const v of p.variants) {
          await prisma.ledgerMovement.create({
            data: {
              type: LedgerType.STOCK_IN,
              productId: product.id,
              variantId: (await prisma.productVariant.findUniqueOrThrow({ where: { sku: v.sku } })).id,
              quantity: v.stockQty,
              unitName: v.unitName,
              referenceType: 'SEED',
              referenceId: product.id,
              note: 'ওপেনিং স্টক (সিড)',
              actorId: admin.id,
            },
          })
        }
      }

      console.log(
        `✔ Product: ${p.title} — বাজারে ৳${p.retailPrice} · আমাদের ৳${p.currentPrice} → আপনি ৳${savings} সাশ্রয়`,
      )
    }
  }

  console.log('\nসিড সম্পন্ন ✔')
}

main()
  .then(async () => {
    await prisma.$disconnect()
    process.exit(0)
  })
  .catch(async (e) => {
    console.error('✖ সিড ব্যর্থ:', e)
    await prisma.$disconnect()
    process.exit(1)
  })
