import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";

export default defineConfig([
  ...nextVitals,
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
