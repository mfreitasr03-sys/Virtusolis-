import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const localStorageMessage =
  "Acesso a localStorage só em src/components/localStore.ts, onde a falha é tratada.";
const renderDateMessage =
  "Data atual no render quebra a hidratação; use um hook com snapshot de servidor fixo.";

const localStorageSelectors = [
  {
    selector: "MemberExpression[property.name='localStorage']",
    message: localStorageMessage,
  },
  {
    selector: "MemberExpression[object.name='localStorage']",
    message: localStorageMessage,
  },
];

export default defineConfig([
  ...nextVitals,
  ...nextTs,
  globalIgnores([
    ".next/**",
    "node_modules/**",
    "src/data/generated/**",
    "test-results/**",
    "playwright-report/**",
  ]),
  {
    files: ["app/**/*.{ts,tsx}", "src/**/*.{ts,tsx}"],
    ignores: ["src/components/localStore.ts"],
    rules: {
      "no-restricted-syntax": ["error", ...localStorageSelectors],
    },
  },
  {
    files: ["app/rfq/page.tsx"],
    rules: {
      "no-restricted-syntax": [
        "error",
        ...localStorageSelectors,
        {
          selector:
            "ExportDefaultDeclaration > FunctionDeclaration > BlockStatement > VariableDeclaration > VariableDeclarator NewExpression[callee.name='Date'][arguments.length=0]",
          message: renderDateMessage,
        },
        {
          selector:
            "ExportDefaultDeclaration > FunctionDeclaration > BlockStatement > VariableDeclaration > VariableDeclarator CallExpression[callee.object.name='Date'][callee.property.name='now']",
          message: renderDateMessage,
        },
        {
          selector:
            "ExportDefaultDeclaration > FunctionDeclaration > BlockStatement > ReturnStatement NewExpression[callee.name='Date'][arguments.length=0]",
          message: renderDateMessage,
        },
        {
          selector:
            "ExportDefaultDeclaration > FunctionDeclaration > BlockStatement > ReturnStatement CallExpression[callee.object.name='Date'][callee.property.name='now']",
          message: renderDateMessage,
        },
      ],
    },
  },
]);
