/* TiDB-তে সব টেবিল তালিকা */
import { PrismaMariaDb } from '@prisma/adapter-mariadb'
import { PrismaClient } from '../src/generated/prisma/client'

const url = process.env.DATABASE_URL!
const m = url.match(/^mysql:\/\/([^:]+):([^@]+)@([^:/]+):(\d+)\/([^?]*)/)!
const adapter = new PrismaMariaDb({
  host: m[3], port: Number(m[4]), user: m[1], password: m[2], database: 'rizqo',
  ssl: { rejectUnauthorized: false }, connectionLimit: 2,
})
const prisma = new PrismaClient({ adapter })
const tables = await prisma.$queryRawUnsafe<Array<Record<string, string>>>('SHOW TABLES')
console.log(tables.map((t) => Object.values(t)[0]).join('\n'))
await prisma.$disconnect()
