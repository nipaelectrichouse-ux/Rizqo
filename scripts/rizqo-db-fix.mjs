// Rizqo DB fix-up: pointsPerTaka=1, taglines typo, trustBadges purge, offerStack return-line
import mysql from 'mysql2/promise';

const conn = await mysql.createConnection({
  host: 'gateway01.ap-southeast-1.prod.aws.tidbcloud.com',
  port: 4000,
  user: '3wQLiLss46N8m36.root',
  password: 'rGBlGhH8N3iERjnN',
  database: 'rizqo',
  ssl: { rejectUnauthorized: false, minVersion: 'TLSv1.2' },
});

// 1. pointsPerTaka → 1 (মালিকের নিয়ম: ১ টাকা = ১ টোকেন; আগে ১০০ ছিল)
await conn.query(
  "UPDATE GrowthSetting SET value = JSON_SET(value, '$.pointsPerTaka', 1), updatedAt = NOW(3) WHERE `key` = 'points'",
);
console.log('points.pointsPerTaka → 1');

// 2. taglines typo শুদ্ধ
const [tagRows] = await conn.query(
  "SELECT `key`, value FROM GrowthSetting WHERE `key` = 'taglines' LIMIT 1",
);
if (tagRows.length) {
  const raw = tagRows[0].value;
  const v = typeof raw === 'string' ? JSON.parse(raw) : raw;
  if (v.primary === 'রিযকের ভাণ্ডার, সবকিছু কম দামে') {
    v.primary = 'রিজকের ভাণ্ডার, সবকিছু কম দামে';
    await conn.query(
      'UPDATE GrowthSetting SET value = ?, updatedAt = NOW(3) WHERE `key` = ?',
      [JSON.stringify(v), 'taglines'],
    );
    console.log('taglines.primary typo fixed');
  } else {
    console.log('taglines.primary already:', v.primary);
  }
}

// 3. trustBadges — খালি আইটেম + 'রিটার্ন' ব্যাজ পুরোপুরি বাদ
const [tbRows] = await conn.query(
  "SELECT `key`, value FROM GrowthSetting WHERE `key` = 'trustBadges' LIMIT 1",
);
if (tbRows.length) {
  const raw = tbRows[0].value;
  const v = typeof raw === 'string' ? JSON.parse(raw) : raw;
  const before = JSON.stringify(v.items);
  v.items = (Array.isArray(v.items) ? v.items : []).filter(
    (it) => typeof it.title === 'string' && it.title.trim() && !it.title.includes('রিটার্ন'),
  );
  if (JSON.stringify(v.items) !== before) {
    await conn.query(
      'UPDATE GrowthSetting SET value = ?, updatedAt = NOW(3) WHERE `key` = ?',
      [JSON.stringify(v), 'trustBadges'],
    );
    console.log('trustBadges purged →', JSON.stringify(v.items));
  } else {
    console.log('trustBadges already clean');
  }
}

// 4. offerStack.returnLine — রিটার্ন-লাইন ফাঁকা (মালিকের অনুরোধে)
await conn.query(
  "UPDATE GrowthSetting SET value = JSON_SET(value, '$.returnLine', ''), updatedAt = NOW(3) WHERE `key` = 'offerStack' AND JSON_EXTRACT(value, '$.returnLine') LIKE '%রিটার্ন%'",
);
console.log('offerStack.returnLine cleared (if it mentioned রিটার্ন)');

await conn.end();
console.log('DONE');
