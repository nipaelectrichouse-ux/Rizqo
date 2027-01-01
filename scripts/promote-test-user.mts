// Smoke-test helper — test user promote/cleanup (one-off)
import { PrismaMariaDb } from '@prisma/adapter-mariadb'
import { PrismaClient } from '../src/generated/prisma/client'
import { mariadbConfigFromUrl } from '../src/lib/db-config'

const url = 'mysql://3wQLiLss46N8m36.root:rGBlGhH8N3iERjnN@gateway01.ap-southeast-1.prod.aws.tidbcloud.com:4000/rizqo?sslaccept=accept_invalid_certs'
const prisma = new PrismaClient({ adapter: new PrismaMariaDb(mariadbConfigFromUrl(url)) })

async function main(): Promise<void> {
  const u = await prisma.user.update({ where: { phone: '01811111111' }, data: { role: 'admin' } })
  console.log('promoted:', u.id, u.role)
  await prisma.$disconnect()
}
void main()
