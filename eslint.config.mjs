// ESLint 9 flat config. eslint-config-next 16 ships flat configs, so they are
// imported directly. (Loading them through FlatCompat fails with a
// circular-structure error.)

import nextVitals from "eslint-config-next/core-web-vitals";
import nextTypescript from "eslint-config-next/typescript";

const config = [
  { ignores: ["node_modules/**", ".next/**", ".open-next/**", ".wrangler/**", "next-env.d.ts"] },
  ...nextVitals,
  ...nextTypescript,
];

export default config;
