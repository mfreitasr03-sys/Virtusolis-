import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const localStorageMessage =
  "Acesso a localStorage só em src/components/localStore.ts, onde a falha é tratada.";

export default defineConfig([
  ...nextVitals,
  ...nextTs,
  globalIgnores([
    ".next/**",
    "out-local/**",
    "out-publicacao/**",
    ".wrangler/**",
    "node_modules/**",
    "src/data/generated/**",
    "test-results/**",
    "playwright-report/**",
  ]),
  {
    files: ["app/**/*.{ts,tsx}", "src/**/*.{ts,tsx}"],
    ignores: ["src/components/localStore.ts"],
    rules: {
      "no-restricted-globals": [
        "error",
        { name: "localStorage", message: localStorageMessage },
      ],
      "no-restricted-properties": [
        "error",
        {
          object: "window",
          property: "localStorage",
          message: localStorageMessage,
        },
      ],
    },
  },
]);
