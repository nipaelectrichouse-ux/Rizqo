/**
 * রিজকো — GET /api/health
 *
 * ডিপ্লয় যাচাই (Vercel/TiDB/FCM config) — লগইন ছাড়াই পাবলিক।
 * সংবেদনশীল কিছু ফেরত যায় না: শুধু ok/টাইমস্ট্যাম্প + সার্ভিস স্ট্যাটাস।
 */
import { NextResponse } from 'next/server'

export async function GET() {
  const checks: Record<string, string> = {}

  // TiDB কানেকশন (Prisma driver adapter)
  try {
    const { prisma } = await import('@/lib/prisma')
    await prisma.$queryRawUnsafe('SELECT 1')
    checks.database = 'ok'
  } catch {
    checks.database = 'error'
  }

  // FCM কনফিগ (কী আছে কিনা — পুশ না চললেও অ্যাপ চলে)
  checks.fcm = process.env.FCM_SERVICE_ACCOUNT_JSON || process.env.FCM_SERVICE_ACCOUNT_FILE ? 'configured' : 'not-configured'
  checks.imgbb = process.env.IMGBB_API_KEY ? 'configured' : 'not-configured'

  const ok = checks.database === 'ok'
  return NextResponse.json(
    { ok, service: 'rizqo', time: new Date().toISOString(), checks },
    { status: ok ? 200 : 503 },
  )
}
