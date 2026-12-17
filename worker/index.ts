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
 *
 * RFQs, Pipeline (etapa 2) e Workspace (etapa 3) moram no D1 e são da
 * equipe ativa inteira. Card automático é montado aqui a partir de tipo e
 * lista fechada de campos, sem contato nem margem gravados.
 * Produtos e exclusividade são calculados aqui com as mesmas funções de
 * src/domain que a tela usa; autoria e datas vêm sempre do servidor.
 */
import {
  classifyRfqText,
  evaluateRfqExclusivity,
  modalityForAccount,
} from "../src/domain/rules";
import { PIPELINE_STAGES } from "../src/domain/types";
import { UNCONFIRMED_ACCOUNT } from "../src/domain/pipelineLink";
import { CHANNELS, montarCardWorkspace } from "../src/domain/workspace";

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

async function lerCorpo(
  request: Request,
  limite = LIMITE_CORPO,
): Promise<Record<string, unknown> | Response> {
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
  if (new TextEncoder().encode(texto).length > limite) {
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

// --- RFQs e Pipeline compartilhados -----------------------------------------

const LIMITE_TEXTO_RFQ = 100_000;
// Corpo maior que o texto máximo em bytes, para o aviso de texto longo
// demais ser o específico, e não o genérico de pedido grande.
const LIMITE_CORPO_RFQ = 2_000_000;

type TipoItem = "rfqs" | "oportunidades";

interface LinhaItem {
  id: string;
  conta: string;
  titulo: string;
  versao: number;
  criado_por: string;
  criado_em: string;
  atualizado_por: string;
  atualizado_em: string;
  apagado_por: string | null;
  apagado_em: string | null;
  criado_nome: string | null;
  atualizado_nome: string | null;
  apagado_nome: string | null;
  // RFQ
  referencia?: string;
  prazo?: string;
  texto?: string;
  exclusiva?: number;
  produtos?: string;
  // Oportunidade
  estagio?: string;
  valor_brl?: number | null;
  probabilidade?: number | null;
  exclusiva_frictape?: number;
  proxima_acao?: string;
  follow_up?: string;
}

const SELECT_ITEM = (tabela: TipoItem, comTexto: boolean) => `
  SELECT i.id, i.conta, i.titulo, i.versao,
    i.criado_por, i.criado_em, i.atualizado_por, i.atualizado_em,
    i.apagado_por, i.apagado_em,
    pc.nome AS criado_nome, pa.nome AS atualizado_nome, px.nome AS apagado_nome
    ${tabela === "rfqs"
      ? `, i.referencia, i.prazo, i.exclusiva, i.produtos ${comTexto ? ", i.texto" : ""}`
      : ", i.estagio, i.valor_brl, i.probabilidade, i.exclusiva_frictape, i.proxima_acao, i.follow_up"}
  FROM ${tabela} i
  LEFT JOIN pessoas pc ON pc.id = i.criado_por
  LEFT JOIN pessoas pa ON pa.id = i.atualizado_por
  LEFT JOIN pessoas px ON px.id = i.apagado_por`;

async function buscarItem(
  env: Env,
  tipo: TipoItem,
  id: string,
  comTexto = true,
): Promise<LinhaItem | null> {
  return env.DB.prepare(`${SELECT_ITEM(tipo, comTexto)} WHERE i.id = ?`)
    .bind(id)
    .first<LinhaItem>();
}

function autoria(linha: LinhaItem) {
  return {
    versao: linha.versao,
    criadoPorId: linha.criado_por,
    criadoPorNome: linha.criado_nome ?? "pessoa removida",
    criadoEm: linha.criado_em,
    atualizadoPorNome: linha.atualizado_nome ?? "pessoa removida",
    atualizadoEm: linha.atualizado_em,
    apagadoPorNome: linha.apagado_nome,
    apagadoEm: linha.apagado_em,
  };
}

/** A lista não traz o texto completo da RFQ, só a tela de edição. */
function rfqPublica(linha: LinhaItem, comTexto = false) {
  let produtos: string[] = [];
  try {
    const parsed = JSON.parse(linha.produtos ?? "[]") as unknown;
    if (Array.isArray(parsed)) produtos = parsed.filter((p) => typeof p === "string");
  } catch {
    produtos = [];
  }
  return {
    id: linha.id,
    accountName: linha.conta,
    title: linha.titulo,
    processRef: linha.referencia ?? "",
    deadline: linha.prazo ?? "",
    exclusive: linha.exclusiva === 1,
    products: produtos,
    ...(comTexto ? { text: linha.texto ?? "" } : {}),
    ...autoria(linha),
  };
}

function oportunidadePublica(linha: LinhaItem) {
  return {
    id: linha.id,
    accountName: linha.conta,
    title: linha.titulo,
    stage: linha.estagio ?? PIPELINE_STAGES[0],
    valueBrl: linha.valor_brl ?? null,
    probability: linha.probabilidade ?? null,
    exclusiveFrictape: linha.exclusiva_frictape === 1,
    nextAction: linha.proxima_acao || undefined,
    followUpDate: linha.follow_up || undefined,
    ...autoria(linha),
  };
}

function itemPublico(tipo: TipoItem, linha: LinhaItem, comTexto = false) {
  return tipo === "rfqs" ? rfqPublica(linha, comTexto) : oportunidadePublica(linha);
}

function textoDoCorpo(
  corpo: Record<string, unknown>,
  campo: string,
  limite: number,
): string | null {
  const valor = corpo[campo];
  if (valor === undefined || valor === null) return "";
  if (typeof valor !== "string" || valor.length > limite) return null;
  return valor;
}

interface DadosRfq {
  conta: string;
  titulo: string;
  referencia: string;
  prazo: string;
  texto: string;
  exclusiva: boolean;
  produtos: string[];
  aviso: string | null;
}

/**
 * Valida a RFQ e calcula produtos/exclusividade no servidor, com as
 * mesmas funções da tela. Produto vindo do navegador é ignorado.
 */
function validarRfq(corpo: Record<string, unknown>): DadosRfq | Response {
  const conta = textoDoCorpo(corpo, "conta", 300);
  const titulo = textoDoCorpo(corpo, "titulo", 500);
  const referencia = textoDoCorpo(corpo, "referencia", 200);
  const prazo = textoDoCorpo(corpo, "prazo", 100);
  const texto = textoDoCorpo(corpo, "texto", Number.MAX_SAFE_INTEGER);
  if (conta === null || titulo === null || referencia === null || prazo === null || texto === null) {
    return erro("Dados inválidos: confira os campos da RFQ.", 400);
  }
  if (!titulo.trim()) return erro("Informe ao menos o título da RFQ.", 400);
  if (Array.from(texto).length > LIMITE_TEXTO_RFQ) {
    return erro(
      `Texto da RFQ longo demais: o limite é ${LIMITE_TEXTO_RFQ} caracteres e nada foi cortado nem salvo. Encurte o texto e tente de novo.`,
      413,
    );
  }
  if ("exclusiva" in corpo && typeof corpo.exclusiva !== "boolean") {
    return erro("Exclusiva deve ser verdadeiro ou falso.", 400);
  }
  const contaFinal = conta.trim() || UNCONFIRMED_ACCOUNT;
  const produtos = classifyRfqText(`${titulo} ${texto}`);
  const exclusividade = evaluateRfqExclusivity({
    exclusiveChecked: corpo.exclusiva === true,
    singleSourceAccount:
      modalityForAccount(contaFinal).modality === "single-source-exclusividade",
    products: produtos,
  });
  if (exclusividade.blocked) {
    return erro(
      "Exclusiva Frictape não se caça: registre no Pipeline/propostas, não como RFQ caçada.",
      422,
    );
  }
  return {
    conta: contaFinal,
    titulo: titulo.trim(),
    referencia: referencia.trim(),
    prazo: prazo.trim(),
    texto,
    exclusiva: corpo.exclusiva === true,
    produtos: exclusividade.productsToSave,
    aviso: exclusividade.warning,
  };
}

interface DadosOportunidade {
  conta: string;
  titulo: string;
  estagio: string;
  valorBrl: number | null;
  probabilidade: number | null;
  exclusivaFrictape: boolean;
  proximaAcao: string;
  followUp: string;
}

/** Valor e probabilidade valem também no servidor, não só na tela. */
function validarOportunidade(
  corpo: Record<string, unknown>,
): DadosOportunidade | Response {
  const conta = textoDoCorpo(corpo, "conta", 300);
  const titulo = textoDoCorpo(corpo, "titulo", 500);
  const proximaAcao = textoDoCorpo(corpo, "proximaAcao", 500);
  const followUp = textoDoCorpo(corpo, "followUpDate", 20);
  if (conta === null || titulo === null || proximaAcao === null || followUp === null) {
    return erro("Dados inválidos: confira os campos da oportunidade.", 400);
  }
  if (!titulo.trim()) return erro("Informe o título da oportunidade.", 400);
  if (!(PIPELINE_STAGES as readonly string[]).includes(corpo.estagio as string)) {
    return erro("Escolha um estágio válido.", 400);
  }
  const valor = corpo.valorBrl ?? null;
  if (valor !== null && (typeof valor !== "number" || !Number.isFinite(valor) || valor < 0)) {
    return erro("Valor inválido: informe um número maior ou igual a zero, ou deixe vazio.", 400);
  }
  const probabilidade = corpo.probabilidade ?? null;
  if (
    probabilidade !== null &&
    (typeof probabilidade !== "number" ||
      !Number.isFinite(probabilidade) ||
      probabilidade < 0 ||
      probabilidade > 1)
  ) {
    return erro("Probabilidade inválida: informe de 0 a 100%, ou deixe vazio.", 400);
  }
  if ("exclusivaFrictape" in corpo && typeof corpo.exclusivaFrictape !== "boolean") {
    return erro("Exclusiva deve ser verdadeiro ou falso.", 400);
  }
  if (followUp) {
    const partes = followUp.match(/^(\d{4})-(\d{2})-(\d{2})$/);
    const data = partes
      ? new Date(Date.UTC(Number(partes[1]), Number(partes[2]) - 1, Number(partes[3])))
      : null;
    if (
      !partes || !data ||
      data.getUTCFullYear() !== Number(partes[1]) ||
      data.getUTCMonth() !== Number(partes[2]) - 1 ||
      data.getUTCDate() !== Number(partes[3])
    ) {
      return erro("Data de follow-up inválida.", 400);
    }
  }
  return {
    conta: conta.trim() || UNCONFIRMED_ACCOUNT,
    titulo: titulo.trim(),
    estagio: corpo.estagio as string,
    valorBrl: valor,
    probabilidade,
    exclusivaFrictape: corpo.exclusivaFrictape === true,
    proximaAcao: proximaAcao.trim(),
    followUp,
  };
}

function chaveEnvio(corpo: Record<string, unknown>): string | null {
  const chave = corpo.chaveEnvio;
  return typeof chave === "string" && chave.length >= 8 && chave.length <= 100
    ? chave
    : null;
}

async function listarItens(env: Env, ator: Pessoa, tipo: TipoItem): Promise<Response> {
  const permissoes = PERMISSOES[ator.papel];
  const { results } = await env.DB.prepare(
    `${SELECT_ITEM(tipo, false)} WHERE i.apagado_em IS NULL ORDER BY i.criado_em DESC, i.rowid DESC`,
  )
    .bind()
    .all<LinhaItem>();
  const corpo: Record<string, unknown> = {
    itens: results.map((linha) => itemPublico(tipo, linha)),
    // A permissão de margem vem do servidor; a estratégia em si nunca vai
    // na resposta (as regras estão em código público, então esconder na
    // tela é apresentação por papel, não sigilo).
    permissoes: {
      verMargem: permissoes.verMargem,
      apagar: permissoes.apagar,
      restaurar: permissoes.restaurar,
    },
    euId: ator.id,
  };
  if (permissoes.restaurar) {
    const apagados = await env.DB.prepare(
      `${SELECT_ITEM(tipo, false)} WHERE i.apagado_em IS NOT NULL ORDER BY i.apagado_em DESC, i.rowid DESC`,
    )
      .bind()
      .all<LinhaItem>();
    corpo.apagados = apagados.results.map((linha) => itemPublico(tipo, linha));
  }
  return json(corpo);
}

async function criarItem(
  request: Request,
  env: Env,
  ator: Pessoa,
  tipo: TipoItem,
): Promise<Response> {
  if (!PERMISSOES[ator.papel].criar) return erro("Seu papel não cria itens.", 403);
  const corpo = await lerCorpo(request, tipo === "rfqs" ? LIMITE_CORPO_RFQ : LIMITE_CORPO);
  if (corpo instanceof Response) return corpo;
  const chave = chaveEnvio(corpo);
  if (!chave) return erro("Envio sem chave de conferência. Recarregue a tela e tente de novo.", 400);
  const agora = new Date().toISOString();
  const id = crypto.randomUUID();
  let aviso: string | null = null;
  let resultado: D1Result;
  let mesmoConteudo: (linha: LinhaItem) => boolean;
  try {
    if (tipo === "rfqs") {
      const dados = validarRfq(corpo);
      if (dados instanceof Response) return dados;
      mesmoConteudo = (linha) =>
        linha.conta === dados.conta && linha.titulo === dados.titulo &&
        (linha.referencia ?? "") === dados.referencia &&
        (linha.prazo ?? "") === dados.prazo &&
        (linha.texto ?? "") === dados.texto &&
        (linha.exclusiva === 1) === dados.exclusiva;
      aviso = dados.aviso;
      resultado = await env.DB.prepare(
        `INSERT INTO rfqs (id, chave_envio, conta, titulo, referencia, prazo, texto,
           exclusiva, produtos, versao, criado_por, criado_em, atualizado_por, atualizado_em)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?, ?)
         ON CONFLICT(chave_envio) DO NOTHING`,
      )
        .bind(
          id, chave, dados.conta, dados.titulo, dados.referencia, dados.prazo,
          dados.texto, dados.exclusiva ? 1 : 0, JSON.stringify(dados.produtos),
          ator.id, agora, ator.id, agora,
        )
        .run();
    } else {
      const dados = validarOportunidade(corpo);
      if (dados instanceof Response) return dados;
      mesmoConteudo = (linha) =>
        linha.conta === dados.conta && linha.titulo === dados.titulo &&
        linha.estagio === dados.estagio &&
        (linha.valor_brl ?? null) === dados.valorBrl &&
        (linha.probabilidade ?? null) === dados.probabilidade &&
        (linha.exclusiva_frictape === 1) === dados.exclusivaFrictape &&
        (linha.proxima_acao ?? "") === dados.proximaAcao &&
        (linha.follow_up ?? "") === dados.followUp;
      resultado = await env.DB.prepare(
        `INSERT INTO oportunidades (id, chave_envio, conta, titulo, estagio, valor_brl,
           probabilidade, exclusiva_frictape, proxima_acao, follow_up, versao,
           criado_por, criado_em, atualizado_por, atualizado_em)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?, ?)
         ON CONFLICT(chave_envio) DO NOTHING`,
      )
        .bind(
          id, chave, dados.conta, dados.titulo, dados.estagio, dados.valorBrl,
          dados.probabilidade, dados.exclusivaFrictape ? 1 : 0, dados.proximaAcao,
          dados.followUp, ator.id, agora, ator.id, agora,
        )
        .run();
    }
  } catch (problema) {
    return erroDoBanco(problema);
  }
  if (resultado.meta.changes > 0) {
    const linha = await buscarItem(env, tipo, id, false);
    if (!linha) return erroDoBanco(new Error("item não encontrado após gravar"));
    return json({ item: itemPublico(tipo, linha), aviso, repetido: false }, 201);
  }
  // A chave já existia: só é repetição do mesmo envio se o autor e o
  // conteúdo forem os mesmos. Conteúdo mudado não confirma o item antigo
  // como se fosse o novo; chave de outra pessoa não devolve item nenhum.
  const linha = await env.DB.prepare(`${SELECT_ITEM(tipo, true)} WHERE i.chave_envio = ?`)
    .bind(chave)
    .first<LinhaItem>();
  if (!linha) return erroDoBanco(new Error("item não encontrado após gravar"));
  if (linha.criado_por !== ator.id) {
    return erro("Este envio já foi usado por outra pessoa. Recarregue a tela e tente de novo.", 409);
  }
  if (linha.apagado_em) return respostaApagado(tipo, linha, ator);
  if (!mesmoConteudo(linha)) {
    return json(
      {
        erro: "O primeiro envio já tinha sido gravado, mas com conteúdo diferente do que você mudou depois. Confira o item aberto em edição, revise o que digitou e salve.",
        repetidoDiferente: true,
        atual: itemPublico(tipo, linha, true),
      },
      409,
    );
  }
  return json({ item: itemPublico(tipo, linha), aviso, repetido: true }, 200);
}

function respostaApagado(tipo: TipoItem, linha: LinhaItem, ator: Pessoa): Response {
  const nome = tipo === "rfqs" ? "Esta RFQ" : "Esta oportunidade";
  // Conteúdo apagado só volta para quem pode recuperar; para os demais
  // vai só o aviso, sem texto nem campos do item.
  return json(
    {
      erro: `${nome} foi apagada por ${linha.apagado_nome ?? "outra pessoa"}. O que você digitou foi mantido.`,
      apagado: true,
      ...(PERMISSOES[ator.papel].restaurar ? { atual: itemPublico(tipo, linha, true) } : {}),
    },
    410,
  );
}

async function alterarItem(
  request: Request,
  env: Env,
  ator: Pessoa,
  tipo: TipoItem,
  id: string,
): Promise<Response> {
  if (!PERMISSOES[ator.papel].editar) return erro("Seu papel não edita itens.", 403);
  const corpo = await lerCorpo(request, tipo === "rfqs" ? LIMITE_CORPO_RFQ : LIMITE_CORPO);
  if (corpo instanceof Response) return corpo;
  const versao = corpo.versao;
  if (typeof versao !== "number" || !Number.isInteger(versao) || versao < 1) {
    return erro("Edição sem a versão conferida. Atualize a tela e tente de novo.", 400);
  }
  const agora = new Date().toISOString();
  let aviso: string | null = null;
  let resultado: D1Result;
  try {
    if (
      tipo === "oportunidades" &&
      Object.keys(corpo).every((campo) => campo === "estagio" || campo === "versao")
    ) {
      // Trocar o estágio pela lista grava só o estágio: valor e
      // probabilidade ficam exatamente como estão no banco.
      if (!(PIPELINE_STAGES as readonly string[]).includes(corpo.estagio as string)) {
        return erro("Escolha um estágio válido.", 400);
      }
      resultado = await env.DB.prepare(
        `UPDATE oportunidades SET estagio = ?, versao = versao + 1,
           atualizado_por = ?, atualizado_em = ?
         WHERE id = ? AND versao = ? AND apagado_em IS NULL`,
      )
        .bind(corpo.estagio, ator.id, agora, id, versao)
        .run();
    } else if (tipo === "rfqs") {
      const dados = validarRfq(corpo);
      if (dados instanceof Response) return dados;
      aviso = dados.aviso;
      resultado = await env.DB.prepare(
        `UPDATE rfqs SET conta = ?, titulo = ?, referencia = ?, prazo = ?, texto = ?,
           exclusiva = ?, produtos = ?, versao = versao + 1,
           atualizado_por = ?, atualizado_em = ?
         WHERE id = ? AND versao = ? AND apagado_em IS NULL`,
      )
        .bind(
          dados.conta, dados.titulo, dados.referencia, dados.prazo, dados.texto,
          dados.exclusiva ? 1 : 0, JSON.stringify(dados.produtos),
          ator.id, agora, id, versao,
        )
        .run();
    } else {
      const dados = validarOportunidade(corpo);
      if (dados instanceof Response) return dados;
      resultado = await env.DB.prepare(
        `UPDATE oportunidades SET conta = ?, titulo = ?, estagio = ?, valor_brl = ?,
           probabilidade = ?, exclusiva_frictape = ?, proxima_acao = ?, follow_up = ?,
           versao = versao + 1, atualizado_por = ?, atualizado_em = ?
         WHERE id = ? AND versao = ? AND apagado_em IS NULL`,
      )
        .bind(
          dados.conta, dados.titulo, dados.estagio, dados.valorBrl, dados.probabilidade,
          dados.exclusivaFrictape ? 1 : 0, dados.proximaAcao, dados.followUp,
          ator.id, agora, id, versao,
        )
        .run();
    }
  } catch (problema) {
    return erroDoBanco(problema);
  }
  const linha = await buscarItem(env, tipo, id);
  if (!linha) return erro("Item não encontrado.", 404);
  if (resultado.meta.changes === 0) {
    if (linha.apagado_em) return respostaApagado(tipo, linha, ator);
    // Outra pessoa salvou antes: nada é sobrescrito em silêncio e a tela
    // recebe a versão atual para mostrar e reaplicar o que foi digitado.
    return json(
      {
        erro: `Outra pessoa alterou este item (${linha.atualizado_nome ?? "equipe"}). Confira a versão atual antes de salvar.`,
        conflito: true,
        atual: itemPublico(tipo, linha, true),
      },
      409,
    );
  }
  return json({ item: itemPublico(tipo, linha, true), aviso });
}

async function apagarItem(
  request: Request,
  env: Env,
  ator: Pessoa,
  tipo: TipoItem,
  id: string,
): Promise<Response> {
  const permissoes = PERMISSOES[ator.papel];
  if (permissoes.apagar === "nada") return erro("Seu papel não apaga itens.", 403);
  const corpo = await lerCorpo(request);
  if (corpo instanceof Response) return corpo;
  const versao = corpo.versao;
  if (typeof versao !== "number" || !Number.isInteger(versao) || versao < 1) {
    return erro("Exclusão sem a versão conferida. Atualize a tela e tente de novo.", 400);
  }
  const atual = await buscarItem(env, tipo, id);
  if (!atual) return erro("Item não encontrado.", 404);
  if (atual.apagado_em) return respostaApagado(tipo, atual, ator);
  if (permissoes.apagar === "proprio" && atual.criado_por !== ator.id) {
    return erro("Você só apaga o que criou.", 403);
  }
  const agora = new Date().toISOString();
  let resultado: D1Result;
  try {
    resultado = await env.DB.prepare(
      `UPDATE ${tipo} SET apagado_por = ?, apagado_em = ?, versao = versao + 1,
         atualizado_por = ?, atualizado_em = ?
       WHERE id = ? AND versao = ? AND apagado_em IS NULL`,
    )
      .bind(ator.id, agora, ator.id, agora, id, versao)
      .run();
  } catch (problema) {
    return erroDoBanco(problema);
  }
  const linha = await buscarItem(env, tipo, id);
  if (!linha) return erro("Item não encontrado.", 404);
  if (resultado.meta.changes === 0) {
    if (linha.apagado_em) return respostaApagado(tipo, linha, ator);
    return json(
      {
        erro: `Outra pessoa alterou este item (${linha.atualizado_nome ?? "equipe"}). Confira a versão atual antes de apagar.`,
        conflito: true,
        atual: itemPublico(tipo, linha, true),
      },
      409,
    );
  }
  return json({ item: itemPublico(tipo, linha) });
}

async function restaurarItem(
  request: Request,
  env: Env,
  ator: Pessoa,
  tipo: TipoItem,
  id: string,
): Promise<Response> {
  if (!PERMISSOES[ator.papel].restaurar) {
    return erro("Só administrador ou diretora recupera item apagado.", 403);
  }
  const corpo = await lerCorpo(request);
  if (corpo instanceof Response) return corpo;
  const agora = new Date().toISOString();
  let resultado: D1Result;
  try {
    resultado = await env.DB.prepare(
      `UPDATE ${tipo} SET apagado_por = NULL, apagado_em = NULL, versao = versao + 1,
         atualizado_por = ?, atualizado_em = ?
       WHERE id = ? AND apagado_em IS NOT NULL`,
    )
      .bind(ator.id, agora, id)
      .run();
  } catch (problema) {
    return erroDoBanco(problema);
  }
  const linha = await buscarItem(env, tipo, id, false);
  if (!linha) return erro("Item não encontrado.", 404);
  if (resultado.meta.changes === 0) {
    return erro("Este item não está apagado.", 409);
  }
  return json({ item: itemPublico(tipo, linha) });
}

function decodificarId(bruto: string): string | null {
  try {
    return decodeURIComponent(bruto);
  } catch {
    return null;
  }
}

async function atenderItens(
  request: Request,
  env: Env,
  ator: Pessoa,
  tipo: TipoItem,
  resto: string,
): Promise<Response> {
  if (resto === "") {
    if (request.method === "GET") return listarItens(env, ator, tipo);
    if (request.method === "POST") return criarItem(request, env, ator, tipo);
    return erro("Método não permitido.", 405);
  }
  const restaurar = resto.match(/^\/([^/]+)\/restaurar$/);
  if (restaurar) {
    if (request.method !== "POST") return erro("Método não permitido.", 405);
    const idRestaurar = decodificarId(restaurar[1]);
    if (idRestaurar === null) return erro("Endereço inválido.", 400);
    return restaurarItem(request, env, ator, tipo, idRestaurar);
  }
  const item = resto.match(/^\/([^/]+)$/);
  if (item) {
    const id = decodificarId(item[1]);
    if (id === null) return erro("Endereço inválido.", 400);
    if (request.method === "GET") {
      const linha = await buscarItem(env, tipo, id);
      if (!linha) return erro("Item não encontrado.", 404);
      if (linha.apagado_em && !PERMISSOES[ator.papel].restaurar) {
        return respostaApagado(tipo, linha, ator);
      }
      return json({ item: itemPublico(tipo, linha, true) });
    }
    if (request.method === "PATCH") return alterarItem(request, env, ator, tipo, id);
    if (request.method === "DELETE") return apagarItem(request, env, ator, tipo, id);
    return erro("Método não permitido.", 405);
  }
  return erro("Rota de API não encontrada.", 404);
}


// --- Workspace compartilhado -------------------------------------------------

const LIMITE_MENSAGEM = 5_000;
const LIMITE_CORPO_WORKSPACE = 200_000;
const TAMANHO_PAGINA_WORKSPACE = 50;

interface LinhaWorkspace {
  seq: number;
  id: string;
  canal: string;
  tipo: "mensagem" | "card";
  origem: string | null;
  titulo: string;
  texto: string;
  versao: number;
  criado_por: string;
  criado_em: string;
  atualizado_por: string;
  atualizado_em: string;
  apagado_por: string | null;
  apagado_em: string | null;
  criado_nome: string | null;
  atualizado_nome: string | null;
  apagado_nome: string | null;
}

const SELECT_WORKSPACE = `
  SELECT i.seq, i.id, i.canal, i.tipo, i.origem, i.titulo, i.texto, i.versao,
    i.criado_por, i.criado_em, i.atualizado_por, i.atualizado_em,
    i.apagado_por, i.apagado_em,
    pc.nome AS criado_nome, pa.nome AS atualizado_nome, px.nome AS apagado_nome
  FROM workspace_itens i
  LEFT JOIN pessoas pc ON pc.id = i.criado_por
  LEFT JOIN pessoas pa ON pa.id = i.atualizado_por
  LEFT JOIN pessoas px ON px.id = i.apagado_por`;

async function buscarWorkspace(env: Env, id: string): Promise<LinhaWorkspace | null> {
  return env.DB.prepare(`${SELECT_WORKSPACE} WHERE i.id = ?`)
    .bind(id)
    .first<LinhaWorkspace>();
}

function workspacePublico(linha: LinhaWorkspace) {
  return {
    seq: linha.seq,
    id: linha.id,
    canal: linha.canal,
    tipo: linha.tipo,
    origem: linha.origem,
    titulo: linha.titulo,
    texto: linha.texto,
    versao: linha.versao,
    criadoPorId: linha.criado_por,
    criadoPorNome: linha.criado_nome ?? "pessoa removida",
    criadoEm: linha.criado_em,
    atualizadoPorNome: linha.atualizado_nome ?? "pessoa removida",
    atualizadoEm: linha.atualizado_em,
    apagadoPorNome: linha.apagado_nome,
    apagadoEm: linha.apagado_em,
  };
}

function respostaWorkspaceApagado(linha: LinhaWorkspace, ator: Pessoa): Response {
  const nome = linha.tipo === "card" ? "Este card foi apagado" : "Esta mensagem foi apagada";
  // Conteúdo apagado só volta para quem pode recuperar; para os demais
  // vai só o aviso, sem título nem texto.
  return json(
    {
      erro: `${nome} por ${linha.apagado_nome ?? "outra pessoa"}.`,
      apagado: true,
      ...(PERMISSOES[ator.papel].restaurar ? { atual: workspacePublico(linha) } : {}),
    },
    410,
  );
}

async function listarWorkspace(request: Request, env: Env, ator: Pessoa): Promise<Response> {
  const url = new URL(request.url);
  const canal = url.searchParams.get("canal") ?? "";
  if (!(CHANNELS as readonly string[]).includes(canal)) {
    return erro("Canal inválido.", 400);
  }
  const antesBruto = url.searchParams.get("antes");
  const antes = antesBruto === null ? null : Number(antesBruto);
  if (antes !== null && (!Number.isInteger(antes) || antes < 1)) {
    return erro("Página do histórico inválida.", 400);
  }
  // Atualizar sem perder o carregado: "desde" é o menor seq que a tela já
  // tem; voltam todos os ativos daí para cima (novos inclusive, apagados
  // fora), mesmo que tenham chegado mais de uma página entre atualizações.
  const desdeBruto = url.searchParams.get("desde");
  const desde = desdeBruto === null ? null : Number(desdeBruto);
  if (desde !== null && (!Number.isInteger(desde) || desde < 1)) {
    return erro("Página do histórico inválida.", 400);
  }
  if (antes !== null && desde !== null) {
    return erro("Página do histórico inválida.", 400);
  }
  const apagadosAntesBruto = url.searchParams.get("apagadosAntes");
  let apagadosAntes: { apagadoEm: string; seq: number } | null = null;
  if (apagadosAntesBruto !== null) {
    const corte = apagadosAntesBruto.lastIndexOf("|");
    const apagadoEm = corte > 0 ? apagadosAntesBruto.slice(0, corte) : "";
    const seq = corte > 0 ? Number(apagadosAntesBruto.slice(corte + 1)) : NaN;
    if (!apagadoEm || Number.isNaN(Date.parse(apagadoEm)) ||
        !Number.isInteger(seq) || seq < 1) {
      return erro("Página de apagados inválida.", 400);
    }
    apagadosAntes = { apagadoEm, seq };
  }
  const permissoes = PERMISSOES[ator.papel];
  const corpo: Record<string, unknown> = {
    permissoes: { apagar: permissoes.apagar, restaurar: permissoes.restaurar },
    euId: ator.id,
  };
  if (desde !== null) {
    const { results } = await env.DB.prepare(
      `${SELECT_WORKSPACE}
       WHERE i.canal = ? AND i.apagado_em IS NULL AND i.seq >= ?
       ORDER BY i.seq DESC LIMIT ?`,
    )
      .bind(canal, desde, 5000)
      .all<LinhaWorkspace>();
    const antigos = await env.DB.prepare(
      `SELECT 1 AS existe FROM workspace_itens
       WHERE canal = ? AND apagado_em IS NULL AND seq < ? LIMIT 1`,
    )
      .bind(canal, desde)
      .first<{ existe: number }>();
    corpo.itens = results.map(workspacePublico);
    corpo.temMais = antigos !== null;
    corpo.proximoCursor = antigos !== null ? desde : null;
  } else {
    // Cursor por seq: item novo ou apagado entre páginas não repete nem pula.
    const { results } = await env.DB.prepare(
      `${SELECT_WORKSPACE}
       WHERE i.canal = ? AND i.apagado_em IS NULL ${antes === null ? "" : "AND i.seq < ?"}
       ORDER BY i.seq DESC LIMIT ?`,
    )
      .bind(...(antes === null ? [canal] : [canal, antes]), TAMANHO_PAGINA_WORKSPACE + 1)
      .all<LinhaWorkspace>();
    const temMais = results.length > TAMANHO_PAGINA_WORKSPACE;
    const pagina = results.slice(0, TAMANHO_PAGINA_WORKSPACE);
    corpo.itens = pagina.map(workspacePublico);
    corpo.temMais = temMais;
    corpo.proximoCursor = temMais ? pagina[pagina.length - 1].seq : null;
  }
  if (permissoes.restaurar && antes === null) {
    const { results } = await env.DB.prepare(
      `${SELECT_WORKSPACE}
       WHERE i.canal = ? AND i.apagado_em IS NOT NULL
       ${apagadosAntes === null ? "" : "AND (i.apagado_em < ? OR (i.apagado_em = ? AND i.seq < ?))"}
       ORDER BY i.apagado_em DESC, i.seq DESC LIMIT ?`,
    )
      .bind(
        ...(apagadosAntes === null
          ? [canal]
          : [canal, apagadosAntes.apagadoEm, apagadosAntes.apagadoEm, apagadosAntes.seq]),
        TAMANHO_PAGINA_WORKSPACE + 1,
      )
      .all<LinhaWorkspace>();
    const apagadosTemMais = results.length > TAMANHO_PAGINA_WORKSPACE;
    const apagados = results.slice(0, TAMANHO_PAGINA_WORKSPACE);
    corpo.apagados = apagados.map(workspacePublico);
    corpo.apagadosTemMais = apagadosTemMais;
    corpo.apagadosProximoCursor = apagadosTemMais
      ? `${apagados[apagados.length - 1].apagado_em}|${apagados[apagados.length - 1].seq}`
      : null;
  }
  return json(corpo);
}

async function criarWorkspace(request: Request, env: Env, ator: Pessoa): Promise<Response> {
  if (!PERMISSOES[ator.papel].criar) return erro("Seu papel não envia no Workspace.", 403);
  const corpo = await lerCorpo(request, LIMITE_CORPO_WORKSPACE);
  if (corpo instanceof Response) return corpo;
  const chave = chaveEnvio(corpo);
  if (!chave) return erro("Envio sem chave de conferência. Recarregue a tela e tente de novo.", 400);
  const tipo = corpo.tipo;
  if (tipo !== "mensagem" && tipo !== "card") {
    return erro("Tipo de item do Workspace inválido. Nada foi enviado.", 400);
  }
  // Lista fechada também no topo: autor forjado ou campo extra recusa tudo.
  const permitidos = tipo === "mensagem"
    ? ["chaveEnvio", "canal", "tipo", "texto"]
    : ["chaveEnvio", "canal", "tipo", "origem", "campos"];
  const desconhecido = Object.keys(corpo).find((campo) => !permitidos.includes(campo));
  if (desconhecido) {
    return erro(`Campo não permitido neste envio: ${desconhecido}. Nada foi enviado.`, 400);
  }
  if (!(CHANNELS as readonly string[]).includes(corpo.canal as string)) {
    return erro("Canal inválido. Nada foi enviado.", 400);
  }

  let canal = corpo.canal as string;
  let origem: string | null = null;
  let titulo = "";
  let texto = "";
  let aviso: string | null = null;
  if (tipo === "mensagem") {
    if (typeof corpo.texto !== "string" || !corpo.texto.trim()) {
      return erro("Escreva a mensagem antes de enviar.", 400);
    }
    if (Array.from(corpo.texto).length > LIMITE_MENSAGEM) {
      return erro(
        `Mensagem longa demais: o limite é ${LIMITE_MENSAGEM} caracteres e nada foi cortado nem enviado. Encurte a mensagem e tente de novo.`,
        413,
      );
    }
    texto = corpo.texto;
  } else {
    const card = montarCardWorkspace(corpo.origem, corpo.canal, corpo.campos);
    if ("erro" in card) return erro(card.erro, card.status);
    canal = card.canal;
    origem = corpo.origem as string;
    titulo = card.titulo;
    texto = card.texto;
    aviso = card.aviso;
  }

  const agora = new Date().toISOString();
  const id = crypto.randomUUID();
  let resultado: D1Result;
  try {
    resultado = await env.DB.prepare(
      `INSERT INTO workspace_itens (id, chave_envio, canal, tipo, origem, titulo, texto,
         versao, criado_por, criado_em, atualizado_por, atualizado_em)
       VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?, ?)
       ON CONFLICT(chave_envio) DO NOTHING`,
    )
      .bind(id, chave, canal, tipo, origem, titulo, texto, ator.id, agora, ator.id, agora)
      .run();
  } catch (problema) {
    return erroDoBanco(problema);
  }
  if (resultado.meta.changes > 0) {
    const linha = await buscarWorkspace(env, id);
    if (!linha) return erroDoBanco(new Error("item não encontrado após gravar"));
    return json({ item: workspacePublico(linha), aviso, repetido: false }, 201);
  }
  // Mesma chave: só é repetição com mesmo autor e mesmo conteúdo montado.
  const linha = await env.DB.prepare(`${SELECT_WORKSPACE} WHERE i.chave_envio = ?`)
    .bind(chave)
    .first<LinhaWorkspace>();
  if (!linha) return erroDoBanco(new Error("item não encontrado após gravar"));
  if (linha.criado_por !== ator.id) {
    return erro("Este envio já foi usado por outra pessoa. Recarregue a tela e tente de novo.", 409);
  }
  if (linha.apagado_em) return respostaWorkspaceApagado(linha, ator);
  const mesmoConteudo =
    linha.canal === canal && linha.tipo === tipo && linha.origem === origem &&
    linha.titulo === titulo && linha.texto === texto;
  if (!mesmoConteudo) {
    return json(
      {
        erro: tipo === "mensagem"
          ? "O primeiro envio já tinha sido gravado no canal, com o texto anterior. O texto novo ficou no formulário: envie como outra mensagem se quiser."
          : "O primeiro envio já tinha sido gravado, mas com conteúdo diferente do que você mudou depois. Nada novo foi compartilhado.",
        repetidoDiferente: true,
        atual: workspacePublico(linha),
      },
      409,
    );
  }
  return json({ item: workspacePublico(linha), aviso, repetido: true }, 200);
}

async function apagarWorkspace(
  request: Request,
  env: Env,
  ator: Pessoa,
  id: string,
): Promise<Response> {
  const permissoes = PERMISSOES[ator.papel];
  if (permissoes.apagar === "nada") return erro("Seu papel não apaga itens.", 403);
  const corpo = await lerCorpo(request);
  if (corpo instanceof Response) return corpo;
  const versao = corpo.versao;
  if (typeof versao !== "number" || !Number.isInteger(versao) || versao < 1) {
    return erro("Exclusão sem a versão conferida. Atualize a tela e tente de novo.", 400);
  }
  const atual = await buscarWorkspace(env, id);
  if (!atual) return erro("Item não encontrado.", 404);
  if (atual.apagado_em) return respostaWorkspaceApagado(atual, ator);
  if (permissoes.apagar === "proprio" && atual.criado_por !== ator.id) {
    return erro("Você só apaga o que criou.", 403);
  }
  const agora = new Date().toISOString();
  let resultado: D1Result;
  try {
    resultado = await env.DB.prepare(
      `UPDATE workspace_itens SET apagado_por = ?, apagado_em = ?, versao = versao + 1,
         atualizado_por = ?, atualizado_em = ?
       WHERE id = ? AND versao = ? AND apagado_em IS NULL`,
    )
      .bind(ator.id, agora, ator.id, agora, id, versao)
      .run();
  } catch (problema) {
    return erroDoBanco(problema);
  }
  const linha = await buscarWorkspace(env, id);
  if (!linha) return erro("Item não encontrado.", 404);
  if (resultado.meta.changes === 0) {
    if (linha.apagado_em) return respostaWorkspaceApagado(linha, ator);
    return json(
      {
        erro: `Outra pessoa alterou este item (${linha.atualizado_nome ?? "equipe"}). Atualize o canal antes de apagar.`,
        conflito: true,
        atual: workspacePublico(linha),
      },
      409,
    );
  }
  return json({ item: workspacePublico(linha) });
}

async function restaurarWorkspace(
  request: Request,
  env: Env,
  ator: Pessoa,
  id: string,
): Promise<Response> {
  if (!PERMISSOES[ator.papel].restaurar) {
    return erro("Só administrador ou diretora recupera item apagado.", 403);
  }
  const corpo = await lerCorpo(request);
  if (corpo instanceof Response) return corpo;
  const agora = new Date().toISOString();
  let resultado: D1Result;
  try {
    resultado = await env.DB.prepare(
      `UPDATE workspace_itens SET apagado_por = NULL, apagado_em = NULL, versao = versao + 1,
         atualizado_por = ?, atualizado_em = ?
       WHERE id = ? AND apagado_em IS NOT NULL`,
    )
      .bind(ator.id, agora, id)
      .run();
  } catch (problema) {
    return erroDoBanco(problema);
  }
  const linha = await buscarWorkspace(env, id);
  if (!linha) return erro("Item não encontrado.", 404);
  if (resultado.meta.changes === 0) return erro("Este item não está apagado.", 409);
  return json({ item: workspacePublico(linha) });
}

async function atenderWorkspace(
  request: Request,
  env: Env,
  ator: Pessoa,
  resto: string,
): Promise<Response> {
  if (resto === "") {
    if (request.method === "GET") return listarWorkspace(request, env, ator);
    if (request.method === "POST") return criarWorkspace(request, env, ator);
    return erro("Método não permitido.", 405);
  }
  const restaurar = resto.match(/^\/([^/]+)\/restaurar$/);
  if (restaurar) {
    if (request.method !== "POST") return erro("Método não permitido.", 405);
    const idRestaurar = decodificarId(restaurar[1]);
    if (idRestaurar === null) return erro("Endereço inválido.", 400);
    return restaurarWorkspace(request, env, ator, idRestaurar);
  }
  const item = resto.match(/^\/([^/]+)$/);
  if (item) {
    const id = decodificarId(item[1]);
    if (id === null) return erro("Endereço inválido.", 400);
    if (request.method === "GET") {
      const linha = await buscarWorkspace(env, id);
      if (!linha) return erro("Item não encontrado.", 404);
      if (linha.apagado_em && !PERMISSOES[ator.papel].restaurar) {
        return respostaWorkspaceApagado(linha, ator);
      }
      return json({ item: workspacePublico(linha) });
    }
    if (request.method === "DELETE") return apagarWorkspace(request, env, ator, id);
    // Mensagem e card não são editáveis: apagar e recuperar é o caminho.
    return erro("Método não permitido.", 405);
  }
  return erro("Rota de API não encontrada.", 404);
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
    const idPessoa = decodificarId(pessoaMatch[1]);
    if (idPessoa === null) return erro("Endereço inválido.", 400);
    return alterarPessoa(request, env, ator, idPessoa);
  }

  const workspace = url.pathname.match(/^\/api\/workspace(\/.*)?$/);
  if (workspace) {
    return atenderWorkspace(request, env, ator, workspace[1] ?? "");
  }

  const itens = url.pathname.match(/^\/api\/(rfqs|oportunidades)(\/.*)?$/);
  if (itens) {
    return atenderItens(request, env, ator, itens[1] as TipoItem, itens[2] ?? "");
  }

  return erro("Rota de API não encontrada.", 404);
}

export default worker;
