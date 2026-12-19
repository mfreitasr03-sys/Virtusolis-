/**
 * Servidor do teste de navegador: gera um par de chaves na hora, publica a
 * chave pública localmente, assina tokens fictícios e sobe o wrangler com
 * D1 local limpo e a configuração apontando para essa chave. É o mesmo
 * código do Worker que será publicado; nenhum atalho de identidade.
 */
import { spawn, execFileSync } from "node:child_process";
import { generateKeyPairSync, createSign } from "node:crypto";
import { createServer } from "node:http";
import { rmSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const EQUIPE = "equipe-exemplo.cloudflareaccess.com";
const AUD = "0123456789abcdef".repeat(4);
const PORTA_CHAVES = 3101;
const PORTA_GROQ_SIMULADA = 3102;

const { publicKey, privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
const jwk = publicKey.export({ format: "jwk" });
const kid = "chave-e2e";

createServer((request, response) => {
  response.writeHead(200, { "content-type": "application/json" });
  response.end(JSON.stringify({ keys: [{ kid, kty: "RSA", n: jwk.n, e: jwk.e }] }));
}).listen(PORTA_CHAVES, "127.0.0.1");

function token(email) {
  const agora = Math.floor(Date.now() / 1000);
  const codificar = (valor) => Buffer.from(JSON.stringify(valor)).toString("base64url");
  const corpo = `${codificar({ alg: "RS256", kid, typ: "JWT" })}.${codificar({
    iss: `https://${EQUIPE}`,
    aud: AUD,
    exp: agora + 4 * 3600,
    iat: agora,
    email,
  })}`;
  const assinatura = createSign("RSA-SHA256").update(corpo).sign(privateKey);
  return `${corpo}.${assinatura.toString("base64url")}`;
}

// Groq simulada do teste de navegador: nenhuma chamada real, nenhuma
// chave de verdade. Devolve sugestão fixa e usage fictício.
createServer((request, response) => {
  let corpo = "";
  request.on("data", (parte) => { corpo += parte; });
  request.on("end", () => {
    const comHtml = corpo.includes("HTML-EXEMPLO");
    response.writeHead(200, { "content-type": "application/json" });
    response.end(JSON.stringify({
      choices: [{ message: { content: JSON.stringify({
        titulo: "Iluminação sugerida pela IA",
        referencia: "7004/2027",
        prazoTexto: "início de janeiro, a confirmar",
        lacunas: comHtml ? ["<script>alert(1)</script>"] : ["Quantidade não informada"],
        campoExtra: "descartar",
      }) } }],
      usage: { total_tokens: 900 },
    }));
  });
}).listen(PORTA_GROQ_SIMULADA, "127.0.0.1");

writeFileSync(
  resolve(root, "tests/e2e/.identidade-e2e.json"),
  JSON.stringify({
    admin: token("admin@exemplo.test"),
    semCadastro: token("sem-cadastro@exemplo.test"),
    naoAdmin1280: token("nao-admin-1280@exemplo.test"),
    naoAdmin390: token("nao-admin-390@exemplo.test"),
    diretora: token("diretora@exemplo.test"),
    comercial: token("comercial@exemplo.test"),
    comercial2: token("comercial2@exemplo.test"),
    procurement: token("procurement@exemplo.test"),
    processos: token("processos@exemplo.test"),
    estagiaria: token("estagiaria@exemplo.test"),
  }),
);

const estado = resolve(root, ".wrangler/e2e-state");
rmSync(estado, { recursive: true, force: true });
const ambiente = { ...process.env, NO_PROXY: "127.0.0.1,localhost", no_proxy: "127.0.0.1,localhost" };
execFileSync(
  resolve(root, "node_modules/.bin/wrangler"),
  ["d1", "migrations", "apply", "virtusolis", "--local", "-y", "--persist-to", estado],
  { cwd: root, stdio: "inherit", env: ambiente },
);

const wrangler = spawn(
  resolve(root, "node_modules/.bin/wrangler"),
  [
    "dev",
    "--port", "3100",
    "--ip", "127.0.0.1",
    "--persist-to", estado,
    "--var", `ACCESS_TEAM_DOMAIN:${EQUIPE}`,
    "--var", `ACCESS_AUD:${AUD}`,
    "--var", "PRIMEIRO_ADMIN_EMAIL:admin@exemplo.test",
    "--var", `ACCESS_CERTS_URL:http://127.0.0.1:${PORTA_CHAVES}/certs`,
    "--var", "GROQ_API_KEY:chave-ficticia-e2e",
    "--var", `GROQ_API_URL:http://127.0.0.1:${PORTA_GROQ_SIMULADA}/chat/completions`,
  ],
  { cwd: root, stdio: "inherit", env: ambiente },
);
wrangler.on("exit", (codigo) => process.exit(codigo ?? 1));
process.on("SIGTERM", () => wrangler.kill("SIGTERM"));
process.on("SIGINT", () => wrangler.kill("SIGINT"));
