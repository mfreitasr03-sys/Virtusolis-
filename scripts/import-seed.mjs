/**
 * Importa a seed real local (planilha oficial exportada em JSON) e gera a
 * seed do app já sanitizada, com a mesma conversão que a tela usa ao
 * importar a planilha no navegador (src/domain/planilhaRadar.ts): sem
 * e-mail, telefone ou LinkedIn. A seed real NÃO vai para repositório
 * público; o arquivo gerado fica fora do Git (ver .gitignore).
 *
 * Uso: node scripts/import-seed.mjs [caminho-da-seed-origem] [caminho-de-saida]
 * Padrão: origem ../virtusolis/prospectos-seed.json,
 * saída src/data/generated/seed.json (fora do Git).
 */
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { converterSeedBruta } from "../src/domain/planilhaRadar.ts";

const here = dirname(fileURLToPath(import.meta.url));
const sourcePath = resolve(process.argv[2] ?? resolve(here, "../../virtusolis/prospectos-seed.json"));
const outPath = resolve(process.argv[3] ?? resolve(here, "../src/data/generated/seed.json"));

const resultado = converterSeedBruta(JSON.parse(readFileSync(sourcePath, "utf8")));
if (!resultado.ok) {
  console.error(`Seed inválida: ${resultado.erro}`);
  process.exit(1);
}
const { base } = resultado;
mkdirSync(dirname(outPath), { recursive: true });
writeFileSync(outPath, JSON.stringify(base, null, 2));
console.log(
  `Seed gerada: ${base.accounts.length} contas, ${base.contacts.length} contatos ` +
    `(${base.orphanContacts.length} órfãos), ${base.offers.length} ofertas -> ${outPath}`,
);
