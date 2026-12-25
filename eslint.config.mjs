import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "./tools/lint/next.mjs";
import { nativeParserOptions } from "./tools/lint/typescript.mjs";

export default defineConfig([
  ...nextVitals,
  {
    files: ["**/*.{ts,tsx}"],
    // Design previews import a generated package outside the site's tsconfig.
    // They keep the Next.js rules above without a TypeScript project service.
    ignores: [".design-sync/**"],
    languageOptions: { parserOptions: nativeParserOptions(import.meta.dirname) },
  },
  {
    files: ["app/**/*.{ts,tsx}", "lib/**/*.{ts,tsx}"],
    rules: {
      "no-restricted-imports": ["error", {
        patterns: [{
          group: ["@tanstack/react-virtual", "@tanstack/react-virtual/*"],
          message: "Use the useVirtualRows adapter for React Compiler compatibility.",
        }],
      }],
    },
  },
  globalIgnores([
    ".next/**",
    "ds-bundle/**",
    "out/**",
    "dist/**",
    "node_modules/**",
    "admin/**",
    "tools/**",
  ]),
]);
