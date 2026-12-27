# রিজকো (Rizqo) — Daraz/Amazon-ধাঁচের স্টোরফ্রন্ট + Offline-First Commerce + GPS Tracking + Growth ERP

> **রিযকের ভাণ্ডার, সবকিছু কম দামে** — পাইকারি দাম সোজা ঘরে।

বাংলাদেশি বাজারের জন্য তৈরি পূর্ণাঙ্গ ই-কমার্স স্টোরফ্রন্ট + অফলাইন-ফার্স্ট সিঙ্ক + ডেলিভারি ট্র্যাকিং + গ্রোথ ERP।

## বৈশিষ্ট্য

| এরিয়া | কী আছে |
|---|---|
| **স্টোরফ্রন্ট (Daraz/Amazon-স্টাইল)** | আলাদা URL-পেজ: `/product/[slug]`, `/category/[slug]`, `/search`, `/products`, `/cart`, `/checkout`, `/orders`, `/account`, `/wishlist` — সব পেজ মোবাইল + ডেস্কটপ রেসপনসিভ, SEO metadata + JSON-LD + sitemap + robots |
| **সার্চ ও ফিল্টার** | সার্ভার-সাইড সার্চ (বাংলা+English), অটোকমপ্লিট সাজেশন (`/api/catalog/suggest`), ক্যাটাগরি/ব্র্যান্ড/দাম-রেঞ্জ ফিল্টার, ৬ ধরনের সর্ট (জনপ্রিয়/নতুন/সেরা ছাড়/দাম/রেটিং), পেজিনেশন — সব URL-চালিত (শেয়ারেবল) |
| **রিভিউ ও রেটিং** | ১-৫ স্টার রিভিউ + স্টার-ব্রেকডাউন চার্ট, **ভেরিফায়েড ক্রয় ব্যাজ** (সার্ভার অর্ডার দেখে বসায়), এক গ্রাহক-প্রোডাক্টে এক রিভিউ (আপডেটেবল), **অ্যাডমিন মডারেশন ট্যাব** |
| **উইশলিস্ট** | প্রোডাক্ট কার্ড ও বিস্তারিত পেজে হার্ট-টগল, হেডার ব্যাজ, নিজস্ব পেজ |
| **ডিসকভারি** | হোমে ব্যানার ক্যারোসেল + ক্যাটাগরি টাইল + **ফ্ল্যাশ-ডিল কাউন্টডাউন** + বেস্ট-সেলার + নতুন এসেছে + ট্রাস্ট ব্যাজ; প্রোডাক্ট কার্ডে ছাড় %, রেটিং, "X বিক্রি" (soldCount — অর্ডার হুকে অটো বাড়ে), সাশ্রয় ব্যাজ |
| **কার্ট + চেকআউট** | কার্ট পেজ (qty/সরান/সাশ্রয় সামারি), চেকআউট পেজ — লোকেশন/জোন চার্জ/ফ্রি-ডেলিভারি থ্রেশহোল্ড, কুপন প্রয়োগ (সার্ভার-যাচাইত), COD/ওয়ালেট/বাকি খাতা, **প্রথম-অর্ডার সিকিউরিটি-ভেরিফিকেশন গেট**, সাকসেস স্ক্রিন (অর্ডার নম্বরসহ) |
| **অর্ডার** | সার্ভার-ট্রাস্টেড প্রাইসিং (ক্লায়েন্টের দাম বিশ্বাস নয়), স্টক ৩ মোড (TRACKED/UNLIMITED/DEMAND_ONLY), append-only স্টক লেজার, অর্ডার পেজে টাইমলাইন + ডেলিভারি OTP + **রি-অর্ডার** বাটন |
| **অথ** | ফোন + পাসওয়ার্ড (OTP নেই — SMS খরচ শূন্য), bcrypt, DeviceSession ৩০ দিন, RBAC ৭ রোল, `?next=` ফ্লো (চেকআউট/অর্ডার/উইশলিস্ট থেকে লগইনে গেলে ফিরে আসে), ব্রুটফোর্স লক |
| **অফলাইন সিঙ্ক** | Outbox প্যাটার্ন + Dexie (IndexedDB) + LWW (ডিভাইস-টাইম সত্য, skew clamp) + idempotencyKey (অর্ডার রিট্রাই-সেফ) + রো-সানিটাইজার (হোয়াইটলিস্ট) |
| **ডেলিভারি** | স্টেট মেশিন (PENDING→…→DELIVERED), রাইডার অ্যাসাইনমেন্ট, OTP প্রুফ (রাইডার OTP দেখতে পায় না), GPS ব্রেডক্রাম্ব + লাইভ ট্র্যাকিং |
| **গ্রোথ** | প্রতি অর্ডারে সাশ্রয় হিসাব ("বাজারে ৳X — আমাদের ৳Y"), SavingsLog, রেফারেল দ্বিতীয়ার্থ ৳৫০ (প্রথম DELIVERED-এ আনলক), ডিমান্ড কিউ, দাম কমলে জানান (PriceWatch→FCM) |
| **পুশ** | FCM HTTP v1 (Service Account), ট্রানজেকশনাল অর্ডার পুশ, কম্পোজার, নীরব সময় (২২:০০–৮:০০ ঢাকা) + Vercel Cron, In-App Notification Center |
| **প্রাইভেসি (§৭)** | অ্যাডমিন লিস্টে **মাস্কড ফোন** (`017***678`) — রিভিল আলাদা API, প্রতিবার AuditLog; append-only **অডিট ভিউয়ার** |

## প্যানেল

- `/` — **Daraz-স্টাইল স্টোরফ্রন্ট**: হেডার সার্চ (অটোকমপ্লিটসহ), মেগা-ক্যাটাগরি নেভ, ব্যানার ক্যারোসেল, ফ্ল্যাশ-ডিল কাউন্টডাউন, ক্যাটাগরি টাইল, বেস্ট-সেলার/নতুন-এসেছে রো, Daraz-স্টাইল ফুটার, মোবাইল বটম-নেভ (৫ ট্যাব)
- `/product/[slug]` — প্রোডাক্ট বিস্তারিত: গ্যালারি, রেটিং-সামারি + রিভিউ লেখা, ভ্যারিয়েন্ট বাছাই, qty, কার্টে যোগ / এখনই কিনুন, উইশলিস্ট, প্রাইস-ওয়াচ, দামের ইতিহাস, সম্পর্কিত পণ্য, JSON-LD
- `/products` + `/category/[slug]` + `/search` — ফিল্টার/সর্ট/পেজিনেশনসহ লিস্টিং (ফিল্টার স্টেট URL-এ)
- `/cart`, `/checkout` — কার্ট পেজ + পূর্ণাঙ্গ চেকআউট (কুপন, জোন-চার্জ, ভেরিফিকেশন গেট)
- `/orders`, `/account`, `/wishlist` — অর্ডার (টাইমলাইন + রি-অর্ডার), প্রোফাইল (ওয়ালেট/সাশ্রয়/বাকি-খাতা/রেফারেল), পছন্দের তালিকা
- `/login` — লগইন/রেজিস্ট্রেশন (`?ref=` রেফারেল, `?next=` ফ্লো)
- `/admin` — ERP ১৩ ট্যাব: অর্ডার, প্রোডাক্ট (ব্র্যান্ড + ImgBB **মাল্টি-ইমেজ আপলোড**), **রিভিউ মডারেশন**, ক্যাটাগরি, ইউজার, জোন, কুপন, ব্যানার, রিপোর্ট, চাহিদা, পুশ, বাকি খাতা, অডিট
- `/admin/cron` — ক্রন প্যানেল (রেডি-টু-কপি URL, এখনই চালান, শেষ রান)
- `/rider` — রাইডার ডিউটি (GPS টগল, OTP ডেলিভারি)
- `/warehouse` — স্টক ইন + লেজার + কম-স্টক সতর্কতা

## আর্কিটেকচার নোট

- **Prisma 7 + driver adapter** (`@prisma/adapter-mariadb`) — TiDB Cloud Serverless, `relationMode: prisma` (DB-লেভেল FK নেই → migrate নিরাপদ)
- **৩৫ মডেল** (`prisma/schema.prisma`) — সব `id cuid()`, syncable টেবিলে `updatedAt` ম্যানুয়াল (`@updatedAt` নিষিদ্ধ — invariant checker ধরে); নতুন **Review** (রেটিং+ভেরিফায়েড ক্রয়) ও **WishlistItem** — অনলাইন REST (sync-বহির্ভূত), Product-এ `brand` + `soldCount` (অর্ডার হুকে increment)
- **স্টোরফ্রন্ট কুয়েরি** — `src/lib/catalog.ts` (সার্চ/ফিল্টার/সর্ট/হোম-ডাটা/রিভিউ/সাজেশন) — সার্ভার কম্পোনেন্ট ও API দুটোই ব্যবহার করে; Next 16 cacheComponents-এ লাইভ পেজগুলো `instant = false` (ব্লকিং-ডাইনামিক), মেটাডেটা `'use cache'`
- **Sync প্রোটোকল** — `POST /api/sync/push` (ব্যাচ ≤১০০ মিউটেশন, প্রতিটি আলাদা স্ট্যাটাস: applied/no_op/conflict/duplicate/rejected) + `POST /api/sync/pull` (কার্সর, রোল-স্কোপড, হোয়াইটলিস্টেড ফিল্ড)
- **রাইডার OTP** — কাস্টমার দেখে, রাইডার টাইপ করে; রাইডারের pull-এ OTP ফিল্ডই আসে না (`hiddenForRoles`)
- **দামের সত্য** — সব হিসাব সার্ভারে (hooks/order.ts); অফলাইন অর্ডার সিঙ্ক হলে সার্ভার টোটাল বসায়
- `.env` কখনো commit হয় না (`.env.example` টেমপ্লেট রিপোতে আছে); GitHub Actions APK: `.github/workflows/android.yml`

## টেস্ট

```bash
node scripts/test-phase2.mjs      # Auth + Sync — ৪০ টেস্ট
npx tsx scripts/test-phase3.mts   # অর্ডার পাইপলাইন — ৩৭ টেস্ট
npx tsx scripts/test-phase8-missing.mts  # নতুন ফিচার (মাস্কড/অডিট/ভেরিফিকেশন/নোটিফিকেশন) — ১৭ টেস্ট
npm run db:check                  # schema invariants (CI-ও চলে)
npm run typecheck && npm run lint
```

---

# 🚀 ডিপ্লয় গাইড — A থেকে Z

## ধাপ ০: যা যা লাগবে (অ্যাকাউন্ট/কী চেকলিস্ট)

| সার্ভিস | কাজ | কোথায় বসবে |
|---|---|---|
| **GitHub** | কোড হোস্ট + Actions APK | repo (এই রিপো) |
| **Vercel** | Next.js হোস্টিং + Cron | Vercel env vars |
| **TiDB Cloud** | মূল ডাটাবেস (Serverless, ap-southeast-1) | `DATABASE_URL` |
| **ImgBB** | প্রোডাক্ট ছবি হোস্টিং | `IMGBB_API_KEY` |
| **Firebase** | FCM পুশ (Android + Web) | `FCM_SERVICE_ACCOUNT_JSON/FILE` |
| **ডোমেইন** (ঐচ্ছিক) | rizqo.com / rizqo.shop | Vercel → Domains |

## ধাপ ১: TiDB Cloud ডাটাবেস

1. [tidbcloud.com](https://tidbcloud.com) → **Create Cluster** → টাইপ: **Serverless**, রিজিয়ন: **Singapore (ap-southeast-1)** — বাংলাদেশ থেকে সবচেয়ে কাছে।
2. Cluster খুলে **Connect** → **Connection string (MySQL protocol)** কপি করুন। ফরম্যাট হবে:
   ```
   mysql://<user>.root:<password>@gateway01.ap-southeast-1.prod.aws.tidbcloud.com:4000/sys?sslaccept=accept_invalid_certs
   ```
3. পাথের শেষের `/sys` বদলে `/rizqo` দিন (নিজস্ব ডাটাবেস — এটাই `DATABASE_URL`)।

## ধাপ ২: লোকাল সেটআপ

```bash
git clone https://github.com/nipaelectrichouse-ux/Rizqo.git
cd Rizqo
npm install

cp .env.example .env       # এবং প্রকৃত মান বসান (নিচে env vars টেবিল)
npm run db:setup           # কানেকশন যাচাই (scripts/db-setup.mjs)
npm run db:push            # ৩০ মডেলের schema → TiDB
npm run db:seed            # zone + super_admin + ৩ ক্যাটাগরি + ডেমো প্রোডাক্ট

npm run dev                # http://localhost:3000
```

`.env`-এর `ADMIN_PHONE` / `ADMIN_PASSWORD` দিয়েই প্রথম super_admin তৈরি হয় — লগইন করে `/admin`-এ যান।

হেলথ চেক: `curl http://localhost:3000/api/health` → `{"ok":true,"checks":{"database":"ok",...}}`

## ধাপ ৩: Vercel ডিপ্লয়

1. [vercel.com](https://vercel.com) → **Add New → Project** → GitHub repo `Rizqo` **Import** করুন। Framework preset নিজেই ধরে নেবে (**Next.js**) — build command বদলাতে হবে না।
2. **Environment Variables**-এ নিচের সবগুলো দিন (Production + Preview দুটোতেই):

| Env var | মান | বাধ্যতামূলক? |
|---|---|---|
| `DATABASE_URL` | ধাপ ১-এর TiDB স্ট্রিং (`/rizqo` সহ) | ✅ |
| `IMGBB_API_KEY` | [api.imgbb.com](https://api.imgbb.com) থেকে ফ্রি কী | ✅ |
| `FCM_SERVICE_ACCOUNT_JSON` | Firebase service-account **এক লাইনে পুরো JSON** (নিচে ধাপ ৪) | পুশ চাইলে ✅ |
| `ADMIN_PHONE` / `ADMIN_PASSWORD` | প্রথম সিডের জন্য (Vercel-এ seed চালালে) | ঐচ্ছিক |
| `CRON_SECRET` | যেকোনো লম্বা র‍্যান্ডম স্ট্রিং — cron route গার্ড করে | রিকমেন্ডেড |
| `SESSION_DAYS` ইত্যাদি | `.env.example`-এর বিজনেস রুলগুলো | ঐচ্ছিক (ডিফল্ট আছে) |

> নোট: অ্যাপ সব API কল relative URL (`/api/…`) দিয়ে করে — তাই `NEXT_PUBLIC_API_URL`-এর দরকার নেই। JWT নেই (DB-সেশন টোকেন) — `JWT_SECRET`-ও লাগে না।

3. **Deploy** চাপুন। শেষ হলে `https://<your-project>.vercel.app/api/health` খুলে `ok:true` দেখুন।
4. **Cron অটো-রেজিস্টার হয়** (`vercel.json` থেকে): প্রতি ১৫ মিনিটে শিডিউলড পুশ, প্রতি রাত ২২:০০ UTC (ভোর ৪টা ঢাকা) অটো-প্রাইস।
5. **Vercel ফ্রি (Hobby) প্ল্যানে ক্রন দিনে ১ বার সীমিত** — তাই শিডিউলড পুশ (প্রতি ১৫ মিনিট) ভেরসেল ক্রনে সম্ভব নয়। সমাধান: `/admin/cron` প্যানেল খুলুন (ERP → ক্রন) → রেডি-টু-কপি ইউআরএলগুলো ফ্রি ক্রন সার্ভিসে (cron-job.org, UptimeRobot ইত্যাদি) সময় ধরে বসিয়ে দিন। ইউআরএলগুলো GET-এ চলে (`?key=$CRON_SECRET`), হেডার-পথেও চলে (`Authorization: Bearer $CRON_SECRET`) — প্যানেলে প্রতি জবের শেষ রান, ওভারডিউ পুশের গোনা আর "এখনই চালান" বাটন আছে।
6. ডেমো ডাটা বাদ দিতে চাইলে: `SEED_DEMO=false` দিয়ে লোকালে আবার `npm run db:seed` (idempotent — ডিমো প্রোডাক্ট deactivate হবে)।

**আপডেট ডিপ্লয়**: `git push origin main` করলেই Vercel নিজে থেকে নতুন বিল্ড ডিপ্লয় করে — আলাদা deploy workflow লাগে না।

## ধাপ ৪: Firebase FCM (পুশ নোটিফিকেশন)

1. [console.firebase.google.com](https://console.firebase.google.com) → প্রজেক্ট তৈরি (যেমন `rizqobd`)।
2. **Project Settings → Service accounts → Generate new private key** → নামানো JSON ফাইলটাই FCM v1 অথ।
3. **Vercel-এ**: JSON-টা এক লাইনে করুন (`jq -c . service-account.json` বা যেকোনো JSON minifier) → পুরোটা `FCM_SERVICE_ACCOUNT_JSON` env var-এ পেস্ট করুন।
4. **লোকালে**: ফাইলটা `secrets/firebase-service-account.json` পাথে রাখুন (`.env` এই পাথ করা আছে)।
5. **Android**: Firebase Console → **Android app যোগ করুন** → package name: `com.rizqo.bd` (capacitor.config.ts-এর appId) → `google-services.json` নামিয়ে `android/app/`-এ রাখুন (ধাপ ৬-এর পর)। এটা ছাড়া APK-তে পুশ রেজিস্টার হবে না।

## ধাপ ৫: ImgBB (প্রোডাক্ট ছবি)

[api.imgbb.com](https://api.imgbb.com) → ফ্রি API key → `IMGBB_API_KEY`। `/api/upload` route ছবি নিয়ে ImgBB-তে হোস্ট করে — প্রোডাক্টের `imageUrl` এই URL পায়।

## ধাপ ৬: Android APK (Capacitor sideload — Play Store নয়)

**সহজ পথ — GitHub Actions (debug APK):**

1. GitHub repo → **Actions** → "রিজকো — Android APK (Capacitor)" workflow → **Run workflow** (অথবা `src/**` বদলালে push-এ অটো চলে)।
2. শেষ হলে run-এর **Artifacts** সেকশনে `rizqo-debug-apk` নামিয়ে ফোনে ইনস্টল করুন।
3. APK-র ভেতরের সার্ভার URL বদলাতে: workflow চালানোর আগে `capacitor.config.ts`-এ `RIZQO_SERVER_URL` env দিন (ডিফল্ট `https://rizqo.vercel.app` — নিজের Vercel URL বসান)।

**প্রোডাকশন (signed) APK — ম্যানুয়াল:**

```bash
npm i -D @capacitor/android
npx cap add android
# Firebase: android/app/google-services.json রাখুন (ধাপ ৪.৫)
npx cap sync android
cd android && ./gradlew assembleRelease   # signing keystore লাগবে
```

Keystore বানানো: `keytool -genkey -v -keystore rizqo.keystore -alias rizqo -keyalg RSA -keysize 2048 -validity 10000`
Signing config-এর জন্য `android/app/build.gradle`-এ `signingConfigs` যোগ করতে হবে — GitHub secrets (`KEYSTORE_BASE64`, `KEYSTORE_PASSWORD`, `KEY_ALIAS`, `KEY_PASSWORD`) রেখে workflow-এ release build যোগ করা যায় (ভবিষ্যৎ কাজ)।

## ধাপ ৭: ডোমেইন (ঐচ্ছিক)

Vercel → Project → **Settings → Domains** → `rizqo.com` / `rizqo.shop` যোগ করুন → ডোমেইন রেজিস্ট্রারে Vercel-এর বলা DNS রেকর্ড (A/CNAME) বসান। SSL অটো।

## ট্রাবলশুটিং

| সমস্যা | কারণ/সমাধান |
|---|---|
| `/api/health`-এ `database: "error"` | `DATABASE_URL` ভুল বা TiDB-তে `/rizqo` ডাটাবেস নেই — ধাপ ১ আবার দেখুন; `npm run db:push` চালানো হয়েছে কি না নিশ্চিত করুন |
| `error parsing connection string` | URL-টা সোজা mariadb driver-এ দেওয়া হয়েছে — রানটাইমে সবসময় `src/lib/prisma.ts` adapter ব্যবহার করে (URL ভাঙার দরকার নেই) |
| পুশ আসে না | Vercel env-এ `FCM_SERVICE_ACCOUNT_JSON` নেই, বা APK-তে `google-services.json` নেই; Notification → নীরব সময় (২২:০০–৮:০০ ঢাকা) দেখুন |
| Cron চলে না | ভেরসেল Hobby-তে দিনে ১ বার সীমিত — `/admin/cron` প্যানেলের ইউআরএল ফ্রি ক্রন সার্ভিসে বসান; রান লাগলে অ্যাডমিন সেশনেও "এখনই চালান" দেওয়া যায়। `CRON_SECRET` সেট করা থাকলে কলে `?key=$CRON_SECRET` বা `Authorization: Bearer` লাগবে — প্যানেলের ইউআরএল কপি করলেই হয় |
| লগইনে 429 | ফোন-ভিত্তিক রেট লিমিট — ১০ মিনিট অপেক্ষা বা `MAX_LOGIN_FAILURES` বাড়ান |
| নতুন কাস্টমারের প্রথম অর্ডার নেয় না | প্রথম অর্ডারে সিকিউরিটি প্রশ্নের উত্তর লাগে (OTP-নেই ভেরিফিকেশন) — রেজিস্ট্রেশনে প্রশ্ন সেট করুন, না হলে প্রোফাইল ট্যাব থেকে |

## সিকিউরিটি নোট

- `.env` ও `secrets/` কখনো রিপোতে যায় না (`.gitignore` কভার করে)।
- চ্যাট/সাপোর্টে ক্রেডেনশিয়াল শেয়ার করা হলে **অবশ্যই রোটেট করুন**: TiDB password, ImgBB key, Firebase service-account (নতুন key generate → পুরনোটা revoke), GitHub PAT।

---

Built with Next.js 16 · Prisma 7 · Dexie · Zustand · Tailwind 4 · FCM v1 · MapLibre-ready
