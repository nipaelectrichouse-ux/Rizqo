/**
 * রিজকো — Intent ইভেন্ট (§৫.৬ Intent Scorer-এর কাঁচামাল)
 * প্রাইভেসি সীমা (§৮): শুধু নিজের অ্যাপের অভ্যন্তরীণ ইভেন্ট — বাইরের কোনো
 * ট্র্যাকার নেই। ইভেন্ট append-only আউটবক্সে যায়, সার্ভার একত্র করে।
 */
import { enqueue, makeRow } from '@/lib/sync/outbox'

export async function enqueueIntent(
  type: 'SEARCH' | 'VIEW' | 'ADD_TO_CART' | 'REMOVE_FROM_CART' | 'PURCHASE' | 'REORDER' | 'SHARE' | 'PRICE_WATCH',
  productId?: string,
  meta?: Record<string, unknown>,
  query?: string,
): Promise<void> {
  try {
    const base = makeRow({})
    await enqueue({
      table: 'intent_events',
      op: 'insert',
      rowId: base.id as string,
      row: {
        id: base.id,
        type,
        ...(productId ? { productId } : {}),
        ...(query ? { query } : {}),
        ...(meta ? { metaJson: meta } : {}),
      },
      updatedAt: new Date().toISOString(),
    })
  } catch {
    /* ইন্টেন্ট ইভেন্ট ফেল করলে ইউজার ফ্লো ব্যর্থ হবে না */
  }
}
