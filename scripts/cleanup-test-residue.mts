/**
 * রিজকো — টেস্ট-বর্জ্য পরিষ্কার (production TiDB)
 *
 * টেস্ট-স্যুটগুলো যা-যা রেখে যায়: টেস্ট-কাস্টমার/অ্যাডমিন/রাইডার, তাদের অর্ডার,
 * টাইমলাইন/লেজার/টোকেন-লেজার/সেভিংস, টেস্ট-নোটিফিকেশন। শুধুই স্পষ্ট-চিহ্নিত
 * টেস্ট-অ্যাকাউন্ট (নাম/আইডি-প্রিফিক্স) — বাস্তব কাস্টমার স্পর্শ করে না।
 *
 * চালানো: DATABASE_URL=<tidb> npx tsx scripts/cleanup-test-residue.mts
 */
import { prisma } from '../src/lib/prisma'

const TEST_NAMES = ['রেফারার', 'রেফারড', 'ইন্টিগ্রেশন টেস্ট', 'টেস্ট রাইডার', 'টেস্ট অ্যাডমিন', 'ফেজ৮ টেস্ট অ্যাডমিন', 'ফেজ৮ টেস্ট কাস্টমার']
const ID_PREFIXES = ['admin-test-', 'ph8admin-', 'rider-test-', 'ph8cust-']

async function main(): Promise<void> {
  const users = await prisma.user.findMany({
    where: {
      OR: [
        ...ID_PREFIXES.map((p) => ({ id: { startsWith: p } })),
        { role: { not: 'super_admin' }, name: { in: TEST_NAMES }, phone: { startsWith: '01' } },
      ],
    },
    select: { id: true, name: true, phone: true, role: true, createdAt: true },
  })
  console.log(`টেস্ট-অ্যাকাউন্ট পাওয়া গেছে: ${users.length}`)
  for (const u of users) {
    const orderIds = (
      await prisma.order.findMany({ where: { OR: [{ customerId: u.id }, { riderId: u.id }] }, select: { id: true } })
    ).map((o) => o.id)
    for (const oid of orderIds) {
      await prisma.orderItem.deleteMany({ where: { orderId: oid } })
      await prisma.orderTimeline.deleteMany({ where: { orderId: oid } })
      await prisma.savingsLog.deleteMany({ where: { orderId: oid } })
      await prisma.pointTxn.deleteMany({ where: { orderId: oid } })
      await prisma.ledgerMovement.deleteMany({ where: { referenceId: oid } })
    }
    await prisma.order.deleteMany({ where: { id: { in: orderIds } } })
    await prisma.pointTxn.deleteMany({ where: { userId: u.id } })
    await prisma.savingsLog.deleteMany({ where: { userId: u.id } })
    await prisma.referral.deleteMany({ where: { OR: [{ referrerId: u.id }, { referredId: u.id }] } })
    await prisma.securityQuestion.deleteMany({ where: { userId: u.id } })
    await prisma.authIdentity.deleteMany({ where: { userId: u.id } })
    await prisma.deviceSession.deleteMany({ where: { userId: u.id } })
    await prisma.deviceToken.deleteMany({ where: { userId: u.id } })
    await prisma.notificationLog.deleteMany({ where: { userId: u.id } })
    await prisma.customerLocation.deleteMany({ where: { customerId: u.id } })
    await prisma.wishlistItem.deleteMany({ where: { userId: u.id } })
    await prisma.review.deleteMany({ where: { userId: u.id } })
    await prisma.priceWatch.deleteMany({ where: { userId: u.id } })
    await prisma.intentEvent.deleteMany({ where: { customerId: u.id } })
    await prisma.walletAccount.deleteMany({ where: { userId: u.id } })
    await prisma.user.delete({ where: { id: u.id } }).catch(() => undefined)
    console.log(`  মুছে ফেলা: ${u.name} (${u.phone}, ${u.role}) — অর্ডার ${orderIds.length}`)
  }
  // টেস্ট-নোটিফিকেশন
  const notif = await prisma.notification.deleteMany({ where: { title: { contains: 'ফেজ৮ টেস্ট' } } })
  console.log(`টেস্ট-নোটিফিকেশন মুছে ফেলা: ${notif.count}`)
  // অবশিষ্ট টেস্ট-প্রশ্ন (প্রশ্নকর্তা মুছে গেলে অনাথ)
  await prisma.productQuestion.deleteMany({ where: { question: { contains: 'API smoke test' } } })
  console.log('পরিষ্কার শেষ ✔')
  await prisma.$disconnect()
}

main().catch((e) => { console.error(e); process.exit(1) })
