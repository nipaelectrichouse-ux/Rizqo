import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
    // Sandbox/infra dirs — অ্যাপের অংশ নয়, তবু CI-লিন্ট গেট লাল করত (require()/any)
    "skills/**",
    "scripts/**",
    "upload/**",
    "tool-results/**",
    "download/**",
    "android/**",
    "db/**",
  ]),
]);

export default eslintConfig;
