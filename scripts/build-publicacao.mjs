/**
 * Geração segura para publicação (Cloudflare):
 *
 * 1. Apaga a pasta de publicação anterior, para arquivo antigo nunca ser
 *    publicado.
 * 2. Gera o site estático na pasta de publicação. Nenhum dado da base do
 *    Radar entra nos arquivos: contas, contatos e ofertas moram no banco
 *    e chegam às telas pela API, conforme o papel de quem está conectado.
 * 3. Confere o resultado: falha se qualquer nome de contato — da base de
 *    exemplo ou da base real local, quando ela existe neste ambiente —
 *    aparecer em qualquer arquivo publicado.
 *
 * A configuração da Cloudflare (wrangler.jsonc) roda este script antes de
 * qualquer envio e aponta só para a pasta de publicação.
 */
import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, rmSync, statSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, "..");
const publishDir = resolve(root, "out-publicacao");

rmSync(publishDir, { recursive: true, force: true });

execFileSync(resolve(root, "node_modules/.bin/next"), ["build"], {
  cwd: root,
  stdio: "inherit",
  env: { ...process.env, VIRTUSOLIS_DIST_DIR: "out-publicacao" },
});

function listFiles(dir) {
  return readdirSync(dir).flatMap((entry) => {
    const path = join(dir, entry);
    return statSync(path).isDirectory() ? listFiles(path) : [path];
  });
}

const problems = [];
if (!existsSync(join(publishDir, "index.html"))) {
  problems.push("index.html não foi gerado");
}
if (!existsSync(join(publishDir, "404.html"))) {
  problems.push("404.html não foi gerado");
}

// Nomes de contato que nunca podem estar nos arquivos publicados: os da
// base de exemplo (que é só para teste local) e, se a seed real local
// existir neste ambiente, os dela também. O nome encontrado não é
// exibido: ele é justamente o dado que não pode vazar.
const contactNames = new Set();
for (const seedPath of [
  resolve(root, "src/data/seed.example.json"),
  resolve(root, "src/data/generated/seed.json"),
]) {
  if (!existsSync(seedPath)) continue;
  const seed = JSON.parse(readFileSync(seedPath, "utf8"));
  for (const contact of seed.contacts ?? []) {
    if (contact.name) contactNames.add(contact.name);
  }
  for (const offer of seed.offers ?? []) {
    if (offer.buyerContact) contactNames.add(offer.buyerContact);
    if (offer.specifierContact) contactNames.add(offer.specifierContact);
  }
}

const allContent = (existsSync(publishDir) ? listFiles(publishDir) : [])
  .filter((file) => /\.(html|js|txt|json)$/.test(file))
  .map((file) => readFileSync(file, "utf8"))
  .join("\n");
for (const name of contactNames) {
  if (allContent.includes(name)) {
    problems.push("nome de contato nos arquivos de publicação (nome não exibido)");
    break;
  }
}

if (problems.length > 0) {
  console.error("Publicação reprovada na conferência dos arquivos:");
  for (const problem of problems) console.error(`- ${problem}`);
  rmSync(publishDir, { recursive: true, force: true });
  process.exit(1);
}
console.log("Arquivos de publicação conferidos: sem nome de contato, base só no banco.");
