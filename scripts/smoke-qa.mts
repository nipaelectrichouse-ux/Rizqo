/* দ্রুত পরীক্ষা — প্রোডাক্ট আইডি + Q&A মডেল লাইভ TiDB-তে আছে কি না */
import { prisma } from '../src/lib/prisma'

async function main(): Promise<void> {
  const p = await prisma.product.findFirst({ select: { id: true, title: true, slug: true } })
  console.log('PRODUCT:', JSON.stringify(p))
  console.log('QUESTION COUNT:', await prisma.productQuestion.count())
  console.log('ANSWER COUNT:', await prisma.productAnswer.count())
  // একটা টেস্ট প্রশ্ন-উত্তর রাউন্ডট্রিপ
  if (p) {
    const admin = await prisma.user.findFirst({ where: { role: 'super_admin' }, select: { id: true } })
    if (admin) {
      const q = await prisma.productQuestion.create({
        data: { productId: p.id, userId: admin.id, question: 'API smoke test — ঢাকার বাইরে ডেলিভারি হয়?', createdAt: new Date(), updatedAt: new Date() },
      })
      const a = await prisma.productAnswer.create({
        data: { questionId: q.id, userId: admin.id, answer: 'হ্যাঁ, সারা বাংলাদেশে ডেলিভারি করা হয়।', createdAt: new Date() },
      })
      console.log('SMOKE OK:', q.id, a.id)
      await prisma.productAnswer.delete({ where: { id: a.id } })
      await prisma.productQuestion.delete({ where: { id: q.id } })
      console.log('CLEANED UP')
    }
  }
  await prisma.$disconnect()
}
main().catch((e) => { console.error(e); process.exit(1) })
