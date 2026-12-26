# রিজকো (রিজকো) — Multi-Category Offline-First Commerce + GPS Tracking + Growth ERP

> **রিযকের ভাণ্ডার, সবকিছু কম দামে** — পাইকারি দাম সোজা ঘরে।

বাংলাদেশি বাজারের জন্য তৈরি অফলাইন-ফার্স্ট ই-কমার্স + ডেলিভারি ট্র্যাকিং + গ্রোথ ERP।

## বৈশিষ্ট্য

| এরিয়া | কী আছে |
|---|---|
| **অথ** | ফোন + পাসওয়ার্ড (OTP নেই — SMS খরচ শূন্য), bcrypt, DeviceSession ৩০ দিন, RBAC ৭ রোল, সিকিউরিটি প্রশ্নে পাসওয়ার্ড রিসেট, ব্রুটফোর্স লক |
| **অফলাইন সিঙ্ক** | Outbox প্যাটার্ন + Dexie (IndexedDB) + LWW (ডিভাইস-টাইম সত্য, skew clamp) + idempotencyKey (অর্ডার রিট্রাই-সেফ) + রো-সানিটাইজার (হোয়াইটলিস্ট) |
| **অর্ডার** | সার্ভার-ট্রাস্টেড প্রাইসিং (ক্লায়েন্টের দাম বিশ্বাস নয়), স্টক ৩ মোড (TRACKED/UNLIMITED/DEMAND_ONLY), append-only স্টক লেজার, COD/ওয়ালেট/বাকি খাতা (credit limit) |
| **ডেলিভারি** | স্টেট মেশিন (PENDING→…→DELIVERED), রাইডার অ্যাসাইনমেন্ট, OTP প্রুফ (রাইডার OTP দেখতে পায় না), GPS ব্রেডক্রাম্ব + লাইভ ট্র্যাকিং |
| **গ্রোথ** | প্রতি অর্ডারে সাশ্রয় হিসাব ("বাজারে ৳X — আমাদের ৳Y"), SavingsLog, রেফারেল দ্বিতীয়ার্থ ৳৫০ (প্রথম DELIVERED-এ আনলক), ডিমান্ড কিউ, দাম কমলে জানান (PriceWatch→FCM), Intent Scorer-এর কাঁচামাল |
| **পুশ** | FCM HTTP v1 (Service Account — legacy Server Key নয়), ট্রানজেকশনাল অর্ডার পুশ, কম্পোজার, নীরব সময় (২২:০০–৮:০০ ঢাকা) + Vercel Cron |

## প্যানেল

- `/` — কাস্টমার অ্যাপ (বাজার, কার্ট, চেকআউট, অর্ডার, প্রোফাইল)
- `/login` — লগইন/রেজিস্ট্রেশন (`?ref=RZQ-XXXXXX` রেফারেল)
- `/admin` — ERP (অর্ডার, দাম, চাহিদা কিউ, পুশ কম্পোজার)
- `/rider` — রাইডার ডিউটি (GPS টগল, OTP ডেলিভারি)
- `/warehouse` — স্টক ইন + লেজার + কম-স্টক সতর্কতা

## ডেভেলপমেন্ট

```bash
npm install
cp .env.example .env          # প্রকৃত মান বসান
npm run db:setup              # (scripts/db-setup.mjs) কানেকশন যাচাই
npm run db:push               # schema → TiDB
npm run db:seed               # zone + super_admin + ক্যাটাগরি + ডেমো
npm run dev                   # http://localhost:3000
```

টেস্ট:

```bash
node scripts/test-phase2.mjs      # Auth + Sync — ৪০ টেস্ট
npx tsx scripts/test-phase3.mts   # অর্ডার পাইপলাইন — ৩৬ টেস্ট
npm run db:check                  # schema invariants (CI-ও চলে)
npm run typecheck && npm run lint
```

## আর্কিটেকচার নোট

- **Prisma 7 + driver adapter** (`@prisma/adapter-mariadb`) — TiDB Cloud Serverless, `relationMode: prisma` (DB-লেভেল FK নেই → migrate নিরাপদ)
- **30 মডেল** (`prisma/schema.prisma`) — সব `id cuid()`, syncable টেবিলে `updatedAt` ম্যানুয়াল (`@updatedAt` নিষিদ্ধ — invariant checker ধরে)
- **Sync প্রোটোকল** — `POST /api/sync/push` (ব্যাচ ≤১০০ মিউটেশন, প্রতিটি আলাদা স্ট্যাটাস: applied/no_op/conflict/duplicate/rejected) + `POST /api/sync/pull` (কার্সর, রোল-স্কোপড, হোয়াইটলিস্টেড ফিল্ড)
- **রাইডার OTP** — কাস্টমার দেখে, রাইডার টাইপ করে; রাইডারের pull-এ OTP ফিল্ডই আসে না (`hiddenForRoles`)
- **দামের সত্য** — সব হিসাব সার্ভারে (hooks/order.ts); অফলাইন অর্ডার সিঙ্ক হলে সার্ভার টোটাল বসায়
- `.env` কখনো commit হয় না; GitHub Actions APK: `.github/workflows/android.yml`

## ডিপ্লয়

1. GitHub repo → Vercel import
2. Env vars (.env.example অনুযায়ী) + `CRON_SECRET`
3. TiDB-তে `npm run db:push && npm run db:seed` (একবার)
4. `vercel.json` ক্রন অটো রেজিস্টার হয়

---

Built with Next.js 16 · Prisma 7 · Dexie · Zustand · Tailwind 4 · FCM v1 · MapLibre-ready
