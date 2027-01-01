/**
 * স্কিমা ভেরিফিকেশন — PointTxn/Zone.lat-lng/User.pointsBalance লাইভ কি না
 */
import 'dotenv/config'
import { PrismaMariaDb } from '@prisma/adapter-mariadb'
import { PrismaClient } from '../Rizqo/src/generated/prisma/client.js'

async function main(): Promise<void> {
  const adapter = new PrismaMariaDb({ url: process.env.DATABASE_URL! })
  const p = new PrismaClient({ adapter })
  const zones = await p.zone.findMany({ select: { name: true, lat: true, lng: true } })
  console.log('zones:', zones.length, '| with lat/lng:', zones.filter((z) => z.lat != null && z.lng != null).length)
  console.log('pointTxn rows:', await p.pointTxn.count())
  const u = await p.user.findFirst({ where: { role: 'customer' }, select: { name: true, pointsBalance: true } })
  console.log('customer sample:', u)
  await p.$disconnect()
}
void main()
