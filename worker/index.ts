/**
 * Worker pequeno da API (/api/*). As telas continuam arquivos prontos;
 * só /api/* passa por aqui (run_worker_first no wrangler.jsonc).
 *
 * Identidade: token do Cloudflare Access (cabeçalho
 * Cf-Access-Jwt-Assertion). Assinatura, emissor, destino e validade são
 * conferidos aqui; e-mail enviado pelo navegador nunca é aceito como
 * identidade. Não há atalho de identidade: teste local gera um par de
 * chaves, assina o próprio token e aponta ACCESS_CERTS_URL para a chave
 * de teste — o código publicado é o mesmo que foi testado.
 *
 * E-mails e tokens nunca vão para log: este arquivo não registra nada.
 */

interface D1Result {
  meta: { changes: number };
}
interface D1Statement {
  bind(...values: unknown[]): D1Statement;
  first<T>(): Promise<T | null>;
  all<T>(): Promise<{ results: T[] }>;
  run(): Promise<D1Result>;
}
interface D1 {
  prepare(sql: string): D1Statement;
}

interface Env {
  DB: D1;
  // Secrets preenchidos na Cloudflare (nunca no repositório).
  ACCESS_TEAM_DOMAIN?: string;
  ACCESS_AUD?: string;
  PRIMEIRO_ADMIN_EMAIL?: string;
  // Só para teste local apontar as chaves públicas de teste. Em produção
  // fica vazio e as chaves vêm do endereço da equipe no Access.
  ACCESS_CERTS_URL?: string;
}

const PAPEIS = [
  "administrador",
  "diretora",
  "comercial",
  "procurement",
  "processos",
  "estagiaria",
] as const;
type Papel = (typeof PAPEIS)[number];

/** Permissões por papel, decididas no servidor (esconder na tela é só complemento). */
const PERMISSOES: Record<
  Papel,
  {
    verMargem: boolean;
    verContatos: boolean;
    criar: boolean;
    editar: boolean;
    apagar: "tudo" | "proprio" | "nada";
    restaurar: boolean;
    gerenciarPessoas: boolean;
  }
> = {
  administrador: { verMargem: true, verContatos: true, criar: true, editar: true, apagar: "tudo", restaurar: true, gerenciarPessoas: true },
  diretora: { verMargem: true, verContatos: true, criar: true, editar: true, apagar: "tudo", restaurar: true, gerenciarPessoas: false },
  comercial: { verMargem: true, verContatos: true, criar: true, editar: true, apagar: "proprio", restaurar: false, gerenciarPessoas: false },
  procurement: { verMargem: false, verContatos: true, criar: true, editar: true, apagar: "proprio", restaurar: false, gerenciarPessoas: false },
  processos: { verMargem: false, verContatos: false, criar: true, editar: true, apagar: "proprio", restaurar: false, gerenciarPessoas: false },
  estagiaria: { verMargem: false, verContatos: false, criar: true, editar: true, apagar: "nada", restaurar: false, gerenciarPessoas: false },
};

interface Pessoa {
  id: string;
  email: string;
  nome: string;
  papel: Papel;
  ativo: number;
  criado_em: string;
  atualizado_em: string;
  atualizado_por: string | null;
}

const LIMITE_CORPO = 16_384;
const CACHE_CHAVES_MS = 60 * 60 * 1000;

function json(corpo: unknown, status = 200): Response {
  return new Response(JSON.stringify(corpo), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
  });
}

function erro(mensagem: string, status: number): Response {
  return json({ erro: mensagem }, status);
}

function configFaltando(env: Env): string[] {
  const faltando: string[] = [];
  if (!env.ACCESS_TEAM_DOMAIN) faltando.push("ACCESS_TEAM_DOMAIN");
  if (!env.ACCESS_AUD) faltando.push("ACCESS_AUD");
  if (!env.PRIMEIRO_ADMIN_EMAIL) faltando.push("PRIMEIRO_ADMIN_EMAIL");
  if (!env.DB) faltando.push("DB");
  return faltando;
}

/**
 * ACCESS_CERTS_URL só existe para o teste local apontar a chave gerada na
 * hora. Fora do endereço local é configuração inválida e nega tudo: na
 * versão publicada as chaves vêm sempre do endereço da equipe no Access.
 */
function certsUrlInvalida(env: Env): boolean {
  if (!env.ACCESS_CERTS_URL) return false;
  try {
    const host = new URL(env.ACCESS_CERTS_URL).hostname;
    return host !== "127.0.0.1" && host !== "localhost";
  } catch {
    return true;
  }
}

/**
 * Só e-mail repetido tem aviso próprio. Qualquer outra falha (limite do
 * banco, tabela inexistente, exceção) responde genérico em JSON, sem
 * detalhe interno, e-mail ou token.
 */
function erroDoBanco(problema: unknown): Response {
  let mensagem = "";
  let atual: unknown = problema;
  while (atual instanceof Error) {
    mensagem += ` ${atual.message}`;
    atual = atual.cause;
  }
  if (/unique constraint failed: pessoas\.email/i.test(mensagem)) {
    return erro("Já existe uma pessoa com esse e-mail.", 409);
  }
  return erro("Não foi possível concluir por uma falha no servidor. Nada foi alterado.", 500);
}

// --- Token do Access -------------------------------------------------------

interface ChavePublica {
  kid?: string;
  kty?: string;
  n?: string;
  e?: string;
}

const cacheChaves = new Map<string, { chaves: ChavePublica[]; buscadoEm: number }>();

async function buscarChaves(url: string): Promise<ChavePublica[] | null> {
  try {
    const resposta = await fetch(url);
    if (!resposta.ok) return null;
    const corpo = (await resposta.json()) as { keys?: ChavePublica[] };
    if (!Array.isArray(corpo.keys)) return null;
    cacheChaves.set(url, { chaves: corpo.keys, buscadoEm: Date.now() });
    return corpo.keys;
  } catch {
    return null;
  }
}

/**
 * Chaves públicas do Access com troca periódica: usa o cache por uma hora
 * e, se o token trouxer uma chave desconhecida (troca de chaves), busca de
 * novo uma vez. Se as chaves não puderem ser lidas, devolve null e o
 * acesso é negado.
 */
async function chaveDoToken(url: string, kid: string): Promise<ChavePublica | null> {
  const cache = cacheChaves.get(url);
  if (cache && Date.now() - cache.buscadoEm < CACHE_CHAVES_MS) {
    const achada = cache.chaves.find((chave) => chave.kid === kid);
    if (achada) return achada;
  }
  const chaves = await buscarChaves(url);
  if (!chaves) return null;
  return chaves.find((chave) => chave.kid === kid) ?? null;
}

function decodificarBase64Url(texto: string): Uint8Array {
  const base64 = texto.replace(/-/g, "+").replace(/_/g, "/");
  const binario = atob(base64.padEnd(Math.ceil(base64.length / 4) * 4, "="));
  return Uint8Array.from(binario, (letra) => letra.charCodeAt(0));
}

/** Devolve o e-mail do token válido, ou null. Só RS256 é aceito. */
async function emailDoToken(request: Request, env: Env): Promise<string | null> {
  const token = request.headers.get("cf-access-jwt-assertion");
  if (!token) return null;
  const partes = token.split(".");
  if (partes.length !== 3) return null;
  let cabecalho: { alg?: string; kid?: string };
  let dados: { iss?: string; aud?: string | string[]; exp?: number; nbf?: number; email?: string };
  try {
    cabecalho = JSON.parse(new TextDecoder().decode(decodificarBase64Url(partes[0])));
    dados = JSON.parse(new TextDecoder().decode(decodificarBase64Url(partes[1])));
  } catch {
    return null;
  }
  if (cabecalho.alg !== "RS256" || !cabecalho.kid) return null;
  const agora = Math.floor(Date.now() / 1000);
  if (typeof dados.exp !== "number" || dados.exp <= agora) return null;
  if (typeof dados.nbf === "number" && dados.nbf > agora) return null;
  if (dados.iss !== `https://${env.ACCESS_TEAM_DOMAIN}`) return null;
  const destinos = Array.isArray(dados.aud) ? dados.aud : [dados.aud];
  if (!destinos.includes(env.ACCESS_AUD)) return null;
  if (typeof dados.email !== "string" || !dados.email.includes("@")) return null;

  const urlChaves =
    env.ACCESS_CERTS_URL || `https://${env.ACCESS_TEAM_DOMAIN}/cdn-cgi/access/certs`;
  const chave = await chaveDoToken(urlChaves, cabecalho.kid);
  if (!chave || chave.kty !== "RSA" || !chave.n || !chave.e) return null;
  try {
    const chaveImportada = await crypto.subtle.importKey(
      "jwk",
      { kty: "RSA", n: chave.n, e: chave.e },
      { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
      false,
      ["verify"],
    );
    const assinaturaOk = await crypto.subtle.verify(
      "RSASSA-PKCS1-v1_5",
      chaveImportada,
      decodificarBase64Url(partes[2]) as BufferSource,
      new TextEncoder().encode(`${partes[0]}.${partes[1]}`) as BufferSource,
    );
    if (!assinaturaOk) return null;
  } catch {
    return null;
  }
  return dados.email.trim().toLowerCase();
}

// --- Pessoas ---------------------------------------------------------------

async function pessoaPorEmail(env: Env, email: string): Promise<Pessoa | null> {
  return env.DB.prepare("SELECT * FROM pessoas WHERE email = ? COLLATE NOCASE")
    .bind(email)
    .first<Pessoa>();
}

/**
 * Primeiro administrador: só nasce da configuração se não existir nenhum
 * administrador ativo. Depois disso, mudar a configuração não dá poder a
 * ninguém. As condições ficam na própria gravação.
 */
async function garantirPrimeiroAdmin(env: Env, email: string): Promise<void> {
  const configurado = (env.PRIMEIRO_ADMIN_EMAIL ?? "").trim().toLowerCase();
  if (!configurado || email !== configurado) return;
  const agora = new Date().toISOString();
  const semAdminAtivo =
    "NOT EXISTS (SELECT 1 FROM pessoas WHERE papel = 'administrador' AND ativo = 1)";
  await env.DB.prepare(
    `UPDATE pessoas SET papel = 'administrador', ativo = 1, atualizado_em = ?
     WHERE email = ? COLLATE NOCASE AND ${semAdminAtivo}`,
  )
    .bind(agora, email)
    .run();
  await env.DB.prepare(
    `INSERT INTO pessoas (id, email, nome, papel, ativo, criado_em, atualizado_em, atualizado_por)
     SELECT ?, ?, ?, 'administrador', 1, ?, ?, NULL
     WHERE ${semAdminAtivo}
       AND NOT EXISTS (SELECT 1 FROM pessoas WHERE email = ? COLLATE NOCASE)`,
  )
    .bind(crypto.randomUUID(), email, email.split("@")[0], agora, agora, email)
    .run();
}

type Acesso =
  | { estado: "ok"; pessoa: Pessoa }
  | { estado: "sem-identidade" }
  | { estado: "sem-cadastro"; email: string }
  | { estado: "desativada"; email: string };

async function acesso(request: Request, env: Env): Promise<Acesso> {
  const email = await emailDoToken(request, env);
  if (!email) return { estado: "sem-identidade" };
  await garantirPrimeiroAdmin(env, email);
  const pessoa = await pessoaPorEmail(env, email);
  if (!pessoa) return { estado: "sem-cadastro", email };
  if (pessoa.ativo !== 1) return { estado: "desativada", email };
  return { estado: "ok", pessoa };
}

function pessoaPublica(pessoa: Pessoa) {
  return {
    id: pessoa.id,
    email: pessoa.email,
    nome: pessoa.nome,
    papel: pessoa.papel,
    ativo: pessoa.ativo === 1,
    permissoes: PERMISSOES[pessoa.papel],
  };
}

const AVISOS: Record<string, string> = {
  "sem-identidade": "Identidade não confirmada pelo login. Entre pelo endereço do sistema.",
  "sem-cadastro": "Seu login ainda não está cadastrado no sistema. Peça o cadastro ao administrador.",
  desativada: "Seu acesso foi desativado. Fale com o administrador.",
};

// --- Alterações ------------------------------------------------------------

async function lerCorpo(request: Request): Promise<Record<string, unknown> | Response> {
  const origem = request.headers.get("origin");
  let mesmaOrigem = false;
  try {
    mesmaOrigem = !!origem && new URL(origem).host === new URL(request.url).host;
  } catch {
    mesmaOrigem = false;
  }
  if (!mesmaOrigem) return erro("Pedido de outro site recusado.", 403);
  const tipo = request.headers.get("content-type") ?? "";
  if (!tipo.includes("application/json")) return erro("Envie os dados em JSON.", 415);
  const texto = await request.text();
  if (new TextEncoder().encode(texto).length > LIMITE_CORPO) {
    return erro("Pedido grande demais.", 413);
  }
  try {
    const corpo = JSON.parse(texto) as unknown;
    if (typeof corpo !== "object" || corpo === null || Array.isArray(corpo)) {
      return erro("Dados inválidos.", 400);
    }
    return corpo as Record<string, unknown>;
  } catch {
    return erro("Dados inválidos: JSON não pôde ser lido.", 400);
  }
}

function validarPessoa(corpo: Record<string, unknown>, parcial: boolean): string | null {
  if (!parcial || "nome" in corpo) {
    if (typeof corpo.nome !== "string" || !corpo.nome.trim() || corpo.nome.trim().length > 120) {
      return "Informe o nome da pessoa.";
    }
  }
  if (!parcial || "email" in corpo) {
    if (
      typeof corpo.email !== "string" ||
      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(corpo.email.trim())
    ) {
      return "Informe um e-mail válido.";
    }
  }
  if (!parcial || "papel" in corpo) {
    if (!PAPEIS.includes(corpo.papel as Papel)) return "Escolha um papel válido.";
  }
  if ("ativo" in corpo && typeof corpo.ativo !== "boolean") {
    return "Ativo deve ser verdadeiro ou falso.";
  }
  return null;
}

async function criarPessoa(request: Request, env: Env, ator: Pessoa): Promise<Response> {
  const corpo = await lerCorpo(request);
  if (corpo instanceof Response) return corpo;
  const problema = validarPessoa(corpo, false);
  if (problema) return erro(problema, 400);
  const agora = new Date().toISOString();
  const pessoa: Pessoa = {
    id: crypto.randomUUID(),
    email: (corpo.email as string).trim().toLowerCase(),
    nome: (corpo.nome as string).trim(),
    papel: corpo.papel as Papel,
    ativo: 1,
    criado_em: agora,
    atualizado_em: agora,
    atualizado_por: ator.id,
  };
  try {
    await env.DB.prepare(
      `INSERT INTO pessoas (id, email, nome, papel, ativo, criado_em, atualizado_em, atualizado_por)
       VALUES (?, ?, ?, ?, 1, ?, ?, ?)`,
    )
      .bind(pessoa.id, pessoa.email, pessoa.nome, pessoa.papel, agora, agora, ator.id)
      .run();
  } catch (problema) {
    return erroDoBanco(problema);
  }
  return json(pessoaPublica(pessoa), 201);
}

async function alterarPessoa(
  request: Request,
  env: Env,
  ator: Pessoa,
  id: string,
): Promise<Response> {
  const corpo = await lerCorpo(request);
  if (corpo instanceof Response) return corpo;
  const problema = validarPessoa(corpo, true);
  if (problema) return erro(problema, 400);
  const atual = await env.DB.prepare("SELECT * FROM pessoas WHERE id = ?")
    .bind(id)
    .first<Pessoa>();
  if (!atual) return erro("Pessoa não encontrada.", 404);
  const nome = "nome" in corpo ? (corpo.nome as string).trim() : atual.nome;
  const email = "email" in corpo ? (corpo.email as string).trim().toLowerCase() : atual.email;
  const papel = "papel" in corpo ? (corpo.papel as Papel) : atual.papel;
  const ativo = "ativo" in corpo ? (corpo.ativo ? 1 : 0) : atual.ativo;
  const agora = new Date().toISOString();
  let resultado: D1Result;
  try {
    // "Nunca ficar sem administrador" fica na própria gravação: tirar o
    // papel ou desativar o último administrador ativo não grava nada,
    // mesmo com dois pedidos ao mesmo tempo.
    resultado = await env.DB.prepare(
      `UPDATE pessoas
       SET nome = ?, email = ?, papel = ?, ativo = ?, atualizado_em = ?, atualizado_por = ?
       WHERE id = ?
         AND (
           NOT (papel = 'administrador' AND ativo = 1 AND (? <> 'administrador' OR ? = 0))
           OR (SELECT COUNT(*) FROM pessoas WHERE papel = 'administrador' AND ativo = 1) > 1
         )`,
    )
      .bind(nome, email, papel, ativo, agora, ator.id, id, papel, ativo)
      .run();
  } catch (problema) {
    return erroDoBanco(problema);
  }
  if (resultado.meta.changes === 0) {
    return erro("Não é possível ficar sem administrador ativo.", 409);
  }
  const pessoa = await env.DB.prepare("SELECT * FROM pessoas WHERE id = ?")
    .bind(id)
    .first<Pessoa>();
  return json(pessoaPublica(pessoa as Pessoa));
}

// --- Rotas -----------------------------------------------------------------

const worker = {
  async fetch(request: Request, env: Env): Promise<Response> {
    try {
      return await atender(request, env);
    } catch {
      // Qualquer exceção vira aviso claro em JSON, sem detalhe interno.
      return erro("Não foi possível concluir por uma falha no servidor. Nada foi alterado.", 500);
    }
  },
};

async function atender(request: Request, env: Env): Promise<Response> {
  const url = new URL(request.url);
  if (!url.pathname.startsWith("/api/")) {
    return erro("Rota não encontrada.", 404);
  }
  const faltando = configFaltando(env);
  if (faltando.length > 0 || certsUrlInvalida(env)) {
    const aviso =
      faltando.length > 0
        ? `Configuração incompleta no servidor (falta: ${faltando.join(", ")}). Acesso negado.`
        : "Configuração inválida no servidor (ACCESS_CERTS_URL só pode apontar para endereço local). Acesso negado.";
    // /api/eu é a pergunta "quem sou eu" da tela: responde o estado para
    // a tela avisar sem quebrar; nenhuma outra rota libera nada.
    if (url.pathname === "/api/eu" && request.method === "GET") {
      return json({
        estado: faltando.length > 0 ? "configuracao-faltando" : "configuracao-invalida",
        aviso,
      });
    }
    return erro(aviso, 503);
  }

  if (url.pathname === "/api/eu") {
    if (request.method !== "GET") return erro("Método não permitido.", 405);
    const resultado = await acesso(request, env);
    if (resultado.estado !== "ok") {
      return json({
        estado: resultado.estado,
        aviso: AVISOS[resultado.estado],
        ...("email" in resultado ? { email: resultado.email } : {}),
      });
    }
    return json({ estado: "ok", pessoa: pessoaPublica(resultado.pessoa) });
  }

  const resultado = await acesso(request, env);
  if (resultado.estado === "sem-identidade") return erro(AVISOS["sem-identidade"], 401);
  if (resultado.estado !== "ok") return erro(AVISOS[resultado.estado], 403);
  const ator = resultado.pessoa;

  if (url.pathname === "/api/pessoas") {
    if (!PERMISSOES[ator.papel].gerenciarPessoas) {
      return erro("Só o administrador gerencia pessoas e papéis.", 403);
    }
    if (request.method === "GET") {
      const { results } = await env.DB.prepare(
        "SELECT * FROM pessoas ORDER BY nome COLLATE NOCASE",
      )
        .bind()
        .all<Pessoa>();
      return json({ pessoas: results.map(pessoaPublica) });
    }
    if (request.method === "POST") return criarPessoa(request, env, ator);
    return erro("Método não permitido.", 405);
  }

  const pessoaMatch = url.pathname.match(/^\/api\/pessoas\/([^/]+)$/);
  if (pessoaMatch) {
    if (!PERMISSOES[ator.papel].gerenciarPessoas) {
      return erro("Só o administrador gerencia pessoas e papéis.", 403);
    }
    if (request.method !== "PATCH") return erro("Método não permitido.", 405);
    return alterarPessoa(request, env, ator, decodeURIComponent(pessoaMatch[1]));
  }

  return erro("Rota de API não encontrada.", 404);
}

export default worker;
