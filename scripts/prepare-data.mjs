/**
 * Prepara os dados que entram na geração do site, em dois arquivos
 * separados (fora do Git, em src/data/generated/):
 *
 * - dashboard.json: só os números que o Dashboard mostra e o tipo da base.
 *   Nome de contato não entra aqui.
 * - radar.json: a base completa que o Radar consulta no navegador.
 *
 * Modos:
 * - local: usa a base real local se ela existir; senão, a sintética.
 * - publicacao: usa sempre a base sintética e FALHA se a base real
 *   existir no ambiente, para ela nunca ir junto na publicação.
 *
 * Uso: node scripts/prepare-data.mjs <local|publicacao>
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { dashboardKpis } from "../src/domain/kpis.ts";

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, "..");
const realSeedPath = resolve(root, "src/data/generated/seed.json");
const exampleSeedPath = resolve(root, "src/data/seed.example.json");
const outDir = resolve(root, "src/data/generated");

const mode = process.argv[2];
if (mode !== "local" && mode !== "publicacao") {
  console.error("Uso: node scripts/prepare-data.mjs <local|publicacao>");
  process.exit(1);
}

const realSeedExists = existsSync(realSeedPath);
if (mode === "publicacao" && realSeedExists) {
  console.error(
    "Publicação bloqueada: a base real local existe neste ambiente " +
      "(src/data/generated/seed.json). A versão para publicar usa só a " +
      "base sintética; nada foi gerado.",
  );
  process.exit(1);
}

const useReal = mode === "local" && realSeedExists;
const seed = JSON.parse(
  readFileSync(useReal ? realSeedPath : exampleSeedPath, "utf8"),
);
if (
  !Array.isArray(seed.accounts) ||
  !Array.isArray(seed.contacts) ||
  !Array.isArray(seed.offers) ||
  !Array.isArray(seed.orphanContacts)
) {
  console.error(
    "Seed inválida: faltam accounts/contacts/offers/orphanContacts. " +
      "Rode npm run seed:import.",
  );
  process.exit(1);
}

const kind = useReal ? "real-local" : "sintetica";
mkdirSync(outDir, { recursive: true });
writeFileSync(
  resolve(outDir, "dashboard.json"),
  JSON.stringify({ kind, kpis: dashboardKpis(seed) }),
);
writeFileSync(resolve(outDir, "radar.json"), JSON.stringify({ kind, seed }));
console.log(
  mode === "publicacao"
    ? "Dados de publicação preparados com a base sintética."
    : `Dados locais preparados (${useReal ? "base real local" : "base sintética"}).`,
);
