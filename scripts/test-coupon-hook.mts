/**
 * টেম্প ডিবাগ স্ক্রিপ্ট — লোকালে createOrderHook চালিয়ে আসল error দেখা
 * (কমিট করা হবে না)
 */
import { config as dotenvConfig } from 'dotenv'
import { resolve } from 'node:path'
dotenvConfig({ override: true, path: resolve(__dirname, '..', '.env') })

import { prisma } from '../src/lib/prisma'
import { createOrderHook } from '../src/lib/sync/hooks/order'

async function main() {
  const customer = await prisma.user.findUnique({ where: { phone: '01321779001' } })
  if (!customer) throw new Error('customer not found')
  const loc = await prisma.customerLocation.findFirst({ where: { customerId: customer.id } })
  const zone = await prisma.zone.findFirst()
  const variant = await prisma.productVariant.findUnique({ where: { sku: 'LED12W-PACK10' } })
  const product = await prisma.product.findUnique({ where: { slug: 'led-bulb-12w' } })
  if (!loc || !zone || !variant || !product) throw new Error('missing test data')

  const mutation = {
    id: 'debug-1',
    table: 'orders',
    op: 'insert' as const,
    rowId: 'debug-' + Date.now(),
    row: {
      id: 'debug-' + Date.now(),
      customerId: customer.id,
      idempotencyKey: 'debug-' + Date.now(),
      paymentMethod: 'COD',
      locationId: loc.id,
      zoneId: zone.id,
      status: 'PENDING',
      orderNo: 'local-pending',
      notes: 'debug coupon',
      couponCode: 'PAIKARI10',
      items: [{ productId: product.id, variantId: variant.id, quantity: 1 }],
    },
    updatedAt: new Date().toISOString(),
  }

  const ctx = { userId: customer.id, deviceId: 'debug', sessionId: 'debug', now: new Date(), futureSkewMs: 120_000 }
  try {
    const res = await createOrderHook(mutation, ctx as never)
    console.log('RESULT:', JSON.stringify({ status: res.status, message: res.message, orderNo: (res.serverRow as { orderNo?: string })?.orderNo }))
  } catch (e) {
    console.error('THREW OUTSIDE:', e)
  }
  await prisma.$disconnect()
}

void main()
