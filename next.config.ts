import type { NextConfig } from "next";
import { config as dotenvConfig } from "dotenv";
import { resolve } from "node:path";

// ⚠️ sandbox/হোস্ট এনভায়রনমেন্টে প্রিসেট DATABASE_URL থাকতে পারে (যেমন
// file:...custom.db) — Next নিজের .env লোডে override করে না। তাই এখানেই
// override:true দিয়ে আমাদের .env বসানো হয় — রিজকো সবসময় TiDB-তে যাবে।
dotenvConfig({ override: true, path: resolve(__dirname, ".env") });

const nextConfig: NextConfig = {
  // প্রিভিউ গেটওয়ে origin (space-z.ai সাবডোমেইন) dev রিসোর্স ফন্টের জন্য
  allowedDevOrigins: ["*.space-z.ai"],
  cacheComponents: true,
  partialPrefetching: true,
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
