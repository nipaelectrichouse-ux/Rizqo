#!/usr/bin/env node
/**
 * রিজকো — Schema Invariant Checker (Phase 1.2)
 *
 * স্পেকের sync-critical নিয়মগুলো schema.prisma-তে মানা হয়েছে কি না যাচাই করে।
 * CI-তে ও প্রতি db push/migrate-এর আগে চলে। কোনো নিয়ম ভাঙলে exit 1 —
 * অর্থাৎ নিয়ম-ভাঙা schema ডাটাবেসে যেতে পারবে না।
 *
 * চালানো: npm run db:check
 */
import { readFileSync, existsSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const schemaPath = join(root, 'prisma', 'schema.prisma')

if (!existsSync(schemaPath)) {
  console.error(`✖ schema.prisma পাওয়া যায়নি: ${schemaPath}`)
  process.exit(1)
}

const schema = readFileSync(schemaPath, 'utf8')
// কমেন্ট বাদ দিয়ে শুধু কোড স্ক্যান (কমেন্টে নিয়মের নাম থাকতে পারে)
const schemaCode = schema.replace(/^\s*\/\/.*$/gm, '')

// মডেল ব্লক বের করা helper: "model X { ... }"
function modelBlock(name) {
  const re = new RegExp(`model ${name}\\s*\\{([\\s\\S]*?)\\n\\}`, 'm')
  const m = schema.match(re)
  return m ? m[1] : null
}

const errors = []
const warnings = []
const ok = []

// --- স্পেকের ৩০টা মডেল ---
const REQUIRED_MODELS = [
  'User', 'AuthIdentity', 'DeviceSession', 'DeviceToken', 'SecurityQuestion',
  'Zone', 'Category', 'Product', 'ProductVariant', 'PriceHistory',
  'CustomerLocation', 'Order', 'OrderItem', 'OrderTimeline', 'TrackingLog',
  'LedgerMovement', 'WalletAccount', 'WalletTxn', 'IntentEvent', 'DemandSignal',
  'Referral', 'AuditLog', 'DueLedger', 'RateBookEntry', 'Notification',
  'NotificationLog', 'PriceWatch', 'SavingsLog', 'Offer', 'Banner',
]
const missingModels = REQUIRED_MODELS.filter((m) => !modelBlock(m))
if (missingModels.length) {
  errors.push(`মিসিং মডেল: ${missingModels.join(', ')}`)
} else {
  ok.push(`৩০টি মডেল উপস্থিত`)
}

// --- নিয়ম ১: কোথাও @updatedAt নয় (sync-critical — LWW ম্যানুয়ালি) ---
if (/@updatedAt/.test(schemaCode)) {
  errors.push('নিয়ম ভাঙা: schema-তে @updatedAt আছে — sync-critical মডেলে updatedAt ম্যানুয়ালি নিয়ন্ত্রিত হতে হবে')
} else {
  ok.push('@updatedAt নেই — updatedAt ম্যানুয়ালি নিয়ন্ত্রিত')
}

// --- নিয়ম ২: Order.idempotencyKey @unique ---
const order = modelBlock('Order')
if (order && !/idempotencyKey\s+String\s+@unique/.test(order)) {
  errors.push('নিয়ম ভাঙা: Order.idempotencyKey @unique নয় — অফলাইন অর্ডার রিট্রাই হলে ডুপ্লিকেট হবে')
} else if (order) {
  ok.push('Order.idempotencyKey @unique')
}

// --- নিয়ম ৩: WalletTxn.idempotencyKey @unique ---
const walletTxn = modelBlock('WalletTxn')
if (walletTxn && !/idempotencyKey\s+String\s+@unique/.test(walletTxn)) {
  errors.push('নিয়ম ভাঙা: WalletTxn.idempotencyKey @unique নয়')
} else if (walletTxn) {
  ok.push('WalletTxn.idempotencyKey @unique')
}

// --- নিয়ম ৪: LedgerMovement immutable (updatedAt ফিল্ড নেই) ---
const ledger = modelBlock('LedgerMovement')
if (ledger && /updatedAt/.test(ledger)) {
  errors.push('নিয়ম ভাঙা: LedgerMovement-এ updatedAt আছে — লেজার immutable, কখনো update হয় না')
} else if (ledger) {
  ok.push('LedgerMovement immutable (updatedAt নেই)')
}

// --- নিয়ম ৫: DemandSignal keyword-ভিত্তিক unique নয় ---
const demand = modelBlock('DemandSignal')
if (demand && /@@unique\([^)]*keyword/.test(demand)) {
  errors.push('নিয়ম ভাঙা: DemandSignal keyword+categoryId unique — স্পেক অনুযায়ী unique হবে না')
} else if (demand) {
  ok.push('DemandSignal keyword+categoryId unique নয় (স্পেক মতো)')
}

// --- নিয়ম ৬: datasource mysql + relationMode = "prisma" (TiDB-safe) ---
if (!/datasource\s+db\s*\{[\s\S]*provider\s*=\s*"mysql"/.test(schema)) {
  errors.push('নিয়ম ভাঙা: datasource provider "mysql" নয় — TiDB MySQL-প্রোটোকল')
} else {
  ok.push('datasource provider = mysql')
}
if (!/relationMode\s*=\s*"prisma"/.test(schema)) {
  warnings.push('relationMode = "prisma" নেই — TiDB-তে DB-লেভেল FK migrate জটিল করতে পারে')
} else {
  ok.push('relationMode = "prisma" (TiDB-safe, FK ছাড়া)')
}

// --- নিয়ম ৭: generator prisma-client + output (Prisma 7) ---
if (!/generator\s+client\s*\{[\s\S]*provider\s*=\s*"prisma-client"/.test(schema)) {
  warnings.push('generator "prisma-client" নয় — Prisma 7-এ legacy generator সরানো হয়েছে')
}
if (!/output\s*=\s*"/.test(schema.match(/generator\s+client\s*\{[\s\S]*?\}/)?.[0] ?? '')) {
  warnings.push('generator-এ output path নেই — Prisma 7-এ output বাধ্যতামূলক')
}

// --- নিয়ম ৮: প্রতিটি মডেলে cuid() প্রাইমারি কী (অফলাইন id জেনারেশন) ---
const badIds = REQUIRED_MODELS.filter((m) => {
  const b = modelBlock(m)
  return b && !/id\s+String\s+@id\s+@default\(cuid\(\)\)/.test(b)
})
if (badIds.length) {
  errors.push(`cuid() প্রাইমারি কী নেই: ${badIds.join(', ')} — অফলাইন-ফার্স্টে ক্লায়েন্ট id বানাতে পারবে না`)
} else {
  ok.push('সব মডেলে id @default(cuid()) — অফলাইন-সেফ')
}

// --- রিপোর্ট ---
console.log('╔══════════════════════════════════════════════╗')
console.log('║  রিজকো — Schema Invariant Checker          ║')
console.log('╚══════════════════════════════════════════════╝')
for (const o of ok) console.log(`  ✔ ${o}`)
for (const w of warnings) console.log(`  ⚠ ${w}`)
if (errors.length) {
  for (const e of errors) console.error(`  ✖ ${e}`)
  console.error(`\nফলাফল: ${errors.length}টি নিয়ম ভাঙা — schema ঠিক করার আগে db push/migrate ব্লকড।`)
  process.exit(1)
}
console.log(`\nফলাফল: সব sync-critical নিয়ম মানা হয়েছে ✔`)
