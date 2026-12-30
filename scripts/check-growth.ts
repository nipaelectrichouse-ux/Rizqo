import dotenv from 'dotenv'
dotenv.config({ override: true })
import { PrismaMariaDb } from '@prisma/adapter-mariadb'
import { mariadbConfigFromUrl } from '../src/lib/db-config'
import { PrismaClient } from '../src/generated/prisma/client'

const prisma = new PrismaClient({ adapter: new PrismaMariaDb(mariadbConfigFromUrl(process.env.DATABASE_URL!)) })

async function main(): Promise<void> {
  const rows = await prisma.growthSetting.findMany({ where: { key: 'points' } })
  console.log('points section in DB:', JSON.stringify(rows[0]?.value ?? null))
  await prisma.$disconnect()
}

main().catch((e) => { console.error('FATAL', e); process.exit(1) })
