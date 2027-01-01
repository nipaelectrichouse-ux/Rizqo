// Rizqo live DB recon — deal-creation bug + token/deal/settings state
import mysql from 'mysql2/promise';

const conn = await mysql.createConnection({
  host: 'gateway01.ap-southeast-1.prod.aws.tidbcloud.com',
  port: 4000,
  user: '3wQLiLss46N8m36.root',
  password: 'rGBlGhH8N3iERjnN',
  database: 'rizqo',
  ssl: { rejectUnauthorized: false, minVersion: 'TLSv1.2' },
});

async function q(label, sql) {
  try {
    const [rows] = await conn.query(sql);
    console.log(`\n=== ${label} ===`);
    for (const r of rows) console.log(JSON.stringify(r));
  } catch (e) {
    console.log(`\n=== ${label} === ERROR: ${e.message}`);
  }
}

await q('FlashDeal CREATE TABLE', 'SHOW CREATE TABLE FlashDeal');
await q('FlashDeal indexes', 'SHOW INDEX FROM FlashDeal');
await q('FlashDeal rows', 'SELECT id, title, discountType, discountValue, tokenOnly, freeDelivery, isActive, startsAt, endsAt, updatedAt FROM FlashDeal ORDER BY updatedAt DESC LIMIT 10');
await q('FlashDeal count', 'SELECT COUNT(*) AS n FROM FlashDeal');
await q('FlashDealItem per deal', 'SELECT dealId, COUNT(*) AS items FROM FlashDealItem GROUP BY dealId');
await q('FlashDealItem indexes', 'SHOW INDEX FROM FlashDealItem');
await q('Product tokenOnly count', "SELECT COUNT(*) AS n FROM Product WHERE tokenOnly = 1 AND isActive = 1");
await q('Product tokenOnly list', "SELECT id, title, tokenOnly, currentPrice, stockQty FROM Product WHERE tokenOnly = 1 LIMIT 10");
await q('GrowthSetting keys', 'SELECT `key`, LEFT(JSON_EXTRACT(value, "$"), 300) AS v, updatedAt FROM GrowthSetting');
await q('Order status counts', 'SELECT status, COUNT(*) AS n FROM `Order` GROUP BY status');
await q('OrderItem paidWithTokens', 'SELECT COUNT(*) AS n FROM OrderItem WHERE paidWithTokens = 1');
await q('PointTxn recent', 'SELECT type, SUM(points) AS total FROM PointTxn GROUP BY type LIMIT 10');
await conn.end();
console.log('\nDONE');
