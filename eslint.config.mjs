import nextVitals from "eslint-config-next/core-web-vitals";
import nextTypescript from "eslint-config-next/typescript";
const configuration = [
  {
    ignores: [
      ".next/**",
      ".next-browser/**",
      ".ops/**",
      "node_modules/**",
      "next-env.d.ts",
      "scripts/lib/release-*.cjs",
      "test/ops/**",
      "vendor/**",
    ],
  },
  ...nextVitals,
  ...nextTypescript,
  {
    files: ["**/*.cjs"],
    rules: { "@typescript-eslint/no-require-imports": "off" },
  },
  {
    files: ["src/components/access.tsx"],
    rules: { "@next/next/no-img-element": "off" },
  },
];
export default configuration;
