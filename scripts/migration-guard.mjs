#!/usr/bin/env node
/**
 * রিজকো — Migration Guard (Phase 1.2)
 *
 * প্রোডাকশন ডাটাবেস (TiDB) রক্ষার প্রহরী:
 *   • prisma/migrations/-এর সব পেন্ডিং migration SQL স্ক্যান করে
 *   • ধ্বংসাত্মক স্টেটমেন্ট (DROP TABLE/COLUMN, TRUNCATE, WHERE-বিহীন DELETE
 *     ইত্যাদি) পেলে migrate আটকে দেয় — যতক্ষণ না আপনি স্পষ্টভাবে
 *     RIZQO_ALLOW_DESTRUCTIVE_MIGRATION=1 দিয়ে ছাড় দেন
 *
 * চালানো: npm run migrate  /  npm run migrate:deploy
 */
import { readdirSync, readFileSync, existsSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const migrationsDir = join(root, 'prisma', 'migrations')

const OVERRIDE = process.env.RIZQO_ALLOW_DESTRUCTIVE_MIGRATION === '1'

// ধ্বংসাত্মক প্যাটার্ন (case-insensitive)
const DESTRUCTIVE_RULES = [
  { re: /drop\s+table/i, label: 'DROP TABLE' },
  { re: /drop\s+database/i, label: 'DROP DATABASE' },
  { re: /drop\s+column/i, label: 'DROP COLUMN' },
  { re: /truncate\s+table/i, label: 'TRUNCATE' },
  { re: /alter\s+table[\s\S]*?drop\s+(?!foreign\s+key\s+if\s+exists\s+fk__prisma__\w+$)/i, label: 'ALTER ... DROP' },
  { re: /rename\s+table/i, label: 'RENAME TABLE' },
  { re: /delete\s+from\s+[`\w.]+\s*(?!--[^*]*$)(?!\s*where)/i, label: 'DELETE FROM (WHERE ছাড়া)' },
]

function scan() {
  if (!existsSync(migrationsDir)) {
    console.log('✔ কোনো migration ফোল্ডার নেই — স্ক্যান করার কিছু নেই (db push মোডে আছেন)।')
    return true
  }
  const dirs = readdirSync(migrationsDir, { withFileTypes: true })
    .filter((d) => d.isDirectory() && d.name !== 'migration_lock.toml')
    .map((d) => d.name)

  const violations = []
  for (const dir of dirs) {
    const sqlPath = join(migrationsDir, dir, 'migration.sql')
    if (!existsSync(sqlPath)) continue
    const sql = readFileSync(sqlPath, 'utf8')
    for (const rule of DESTRUCTIVE_RULES) {
      const m = sql.match(rule.re)
      if (m) violations.push({ dir, label: rule.label, snippet: sql.slice(Math.max(0, (m.index ?? 0) - 40), (m.index ?? 0) + 60).trim() })
    }
  }
  return violations
}

console.log('╔══════════════════════════════════════════════╗')
console.log('║  রিজকো — Migration Guard                     ║')
console.log('╚══════════════════════════════════════════════╝')

const result = scan()

if (result === true) {
  process.exit(0)
}
if (!result.length) {
  console.log('✔ সব migration নিরাপদ — কোনো ধ্বংসাত্মক স্টেটমেন্ট নেই।')
  process.exit(0)
}

if (OVERRIDE) {
  console.log(`⚠ OVERRIDE চালু (RIZQO_ALLOW_DESTRUCTIVE_MIGRATION=1) — ${result.length}টি ধ্বংসাত্মক স্টেটমেন্ট সহ migrate চলছে। নিজের দায়িত্বে।`)
  process.exit(0)
}

console.error(`✖ ${result.length}টি ধ্বংসাত্মক স্টেটমেন্ট পাওয়া গেছে — migrate ব্লকড:`)
for (const v of result) {
  console.error(`  • [${v.dir}] ${v.label}`)
  console.error(`    …${v.snippet}…`)
}
console.error('\nসত্যিই করতে চাইলে: RIZQO_ALLOW_DESTRUCTIVE_MIGRATION=1 দিয়ে চালান (ব্যাকআপ না নিলে করবেন না)।')
process.exit(1)
