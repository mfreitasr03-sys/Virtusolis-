/**
 * Geração segura para publicação (Cloudflare):
 *
 * 1. Apaga a pasta de publicação anterior, para arquivo antigo nunca ser
 *    publicado.
 * 2. Prepara os dados em modo publicacao, que falha se a base real local
 *    existir no ambiente.
 * 3. Gera o site estático na pasta de publicação.
 * 4. Confere o resultado: só passa se os arquivos tiverem a base
 *    sintética e nenhum sinal da base real; nome de contato não pode
 *    estar nos arquivos do Dashboard.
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

try {
  execFileSync(
    process.execPath,
    ["--no-warnings", resolve(here, "prepare-data.mjs"), "publicacao"],
    { cwd: root, stdio: "inherit" },
  );
} catch {
  // A mensagem clara já foi mostrada pela preparação dos dados.
  process.exit(1);
}

execFileSync(resolve(root, "node_modules/.bin/next"), ["build"], {
  cwd: root,
  stdio: "inherit",
  env: { ...process.env, VIRTUSOLIS_DIST_DIR: "out-publicacao" },
});

// Conferência do resultado: a publicação só passa com a base sintética.
const exampleSeed = JSON.parse(
  readFileSync(resolve(root, "src/data/seed.example.json"), "utf8"),
);
const contactNames = exampleSeed.contacts.map((c) => c.name).filter(Boolean);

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

// A base que entrou é a sintética se todas as contas de exemplo estão nos
// arquivos; com a base real, elas não estariam. (O texto "real-local"
// aparece no código das telas e não serve como sinal.)
const allContent = (existsSync(publishDir) ? listFiles(publishDir) : [])
  .filter((file) => /\.(html|js|txt|json)$/.test(file))
  .map((file) => readFileSync(file, "utf8"))
  .join("\n");
for (const account of exampleSeed.accounts) {
  if (!allContent.includes(account.name)) {
    problems.push(`conta sintética ausente nos arquivos: ${account.name}`);
  }
}
for (const name of contactNames) {
  if (!allContent.includes(name)) {
    problems.push("contato sintético ausente nos arquivos do Radar");
    break;
  }
}

const dashboardHtml = existsSync(join(publishDir, "index.html"))
  ? readFileSync(join(publishDir, "index.html"), "utf8")
  : "";
if (!dashboardHtml.includes("Seed sintética")) {
  problems.push("Dashboard gerado não declara a seed sintética");
}
// Nome de contato não pode estar no HTML do Dashboard nem nos arquivos
// que ele carrega; contato é dado só do Radar.
const dashboardFiles = [...dashboardHtml.matchAll(/src="([^"]+)"/g)]
  .map((match) => join(publishDir, match[1].replace(/^\//, "")))
  .filter((file) => existsSync(file));
const dashboardContent =
  dashboardHtml +
  dashboardFiles.map((file) => readFileSync(file, "utf8")).join("\n");
for (const name of contactNames) {
  if (dashboardContent.includes(name)) {
    problems.push("nome de contato nos arquivos do Dashboard");
    break;
  }
}

if (problems.length > 0) {
  console.error("Publicação reprovada na conferência dos arquivos:");
  for (const problem of problems) console.error(`- ${problem}`);
  rmSync(publishDir, { recursive: true, force: true });
  process.exit(1);
}
console.log("Arquivos de publicação conferidos: base sintética, sem base real.");
