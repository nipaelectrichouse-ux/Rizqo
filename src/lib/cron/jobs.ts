/**
 * রিজকো — ক্রন জব রেজিস্ট্রি (এক জায়গায় সত্য)
 *
 * অ্যাডমিন ক্রন প্যানেল (/admin/cron) ও GET /api/cron/status দুটোই এখান থেকে
 * জবের তালিকা পড়ে। নতুন ক্রন জব যোগ করলে: (১) এখানে এন্ট্রি, (২) route ফাইল —
 * প্যানেল নিজে থেকেই নতুন জব দেখাবে।
 *
 * শিডিউল-সত্য: vercel.json-এর crons এই তালিকার সাথে মিলতে হবে।
 */

export interface CronJobDef {
  /** route ফাইলের শেষ সেগমেন্ট + AuditLog entityId */
  id: string
  path: string
  nameBn: string
  descBn: string
  /** vercel.json-এর cron expression (UTC ঘড়িতে) */
  vercelSchedule: string
  /** ঢাকা টাইমে মানুষের পড়ার মতো */
  scheduleBn: string
  /** cron-job.org-এর মতো সার্ভিসে Asia/Dhaka টাইমজোন দিলে কী সেট করবেন */
  externalBn: string
  /** রান-ফলাফলের সংখ্যাগুলোর মানে */
  resultHintBn: string
}

export const CRON_JOBS: CronJobDef[] = [
  {
    id: 'send-scheduled',
    path: '/api/cron/send-scheduled',
    nameBn: 'শিডিউল করা পুশ পাঠানো',
    descBn:
      'কম্পোজারে শিডিউল করা, অথবা নীরব সময়ে (রাত ২২:০০–ভোর ৮:০০ ঢাকা) পিছিয়ে দেওয়া নোটিফিকেশন — সময় হলে কাস্টমারের ডিভাইসে পাঠায়। এটা বন্ধ থাকলে শিডিউলড পুশ জমা হতে থাকে, কেউ পায় না।',
    vercelSchedule: '*/15 * * * *',
    scheduleBn: 'প্রতি ১৫ মিনিটে',
    externalBn: 'প্রতি ১৫ মিনিট (interval ভিত্তিক)',
    resultHintBn: 'processed = এবার পাঠানোর পালা হয়েছে এমন নোটিফিকেশন · sent = মোট ডিভাইস-ডেলিভারি',
  },
  {
    id: 'auto-price',
    path: '/api/cron/auto-price',
    nameBn: 'অটো দাম (রুল-ভিত্তিক)',
    descBn:
      'প্রতিদিন ভোর ৪টায় (ঢাকা) প্রোডাক্টের priceRuleJson নিয়ম মেনে দাম বসায় — weekend boost / weekday / সাপ্তাহিক রিসেট, সবসময় floor/ceiling সীমায় clamp। দাম কমলে PriceWatch-এ "দাম কমলে জানান" ওয়াচকারীরা পুশ পান।',
    vercelSchedule: '0 22 * * *',
    scheduleBn: 'প্রতিদিন ভোর ৪:০০ (ঢাকা) = রাত ২২:০০ UTC',
    externalBn: 'প্রতিদিন ১ বার — ঘণ্টা ০৪:০০, টাইমজোন Asia/Dhaka',
    resultHintBn: 'processed = চেক হওয়া প্রোডাক্ট · changed = দাম বদলেছে · dropped = দাম কমেছে',
  },
]

/** ক্রন রান অডিট অ্যাকশন — AuditLog-এ entityType='cron', entityId=jobId */
export const CRON_RUN_ACTION = 'CRON_RUN'
