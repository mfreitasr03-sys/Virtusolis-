import {
  chaveAtivo, chaveProjeto, confiancasDoAtivo, duplicadosPotenciais,
  ehPlaceholder,
  normalizarOffshore, placeholdersDoAtivo, statusGrupo, tipoFonte,
  tipoNormalizado, validarBaseOffshore, validarComercial,
  type AtivoPlanilha, type BaseOffshore, type CoberturaPlanilha,
  type ProjetoPlanilha,
} from "../src/domain/inteligenciaOffshore";

/**
 * API da Inteligência Offshore. Permissão é decidida aqui, no servidor:
 * administrador importa/edita estrutura/inativa/mescla; diretora só
 * consulta (inclusive fila de duplicados); comercial consulta e edita
 * só os campos comerciais; procurement, processos e estagiária recebem
 * 403 sem nenhum dado do módulo.
 *
 * Importação nunca sobrescreve sem conferência: partes -> diff ->
 * confirmação explícita -> um único batch (tudo ou nada), com snapshot
 * anterior para reverter a última importação. Campo editado à mão no
 * Hub é protegido: se a planilha traz outro valor, é conflito e a
 * confirmação exige decisão registrada por registro.
 */

interface D1Statement {
  bind(...values: unknown[]): D1Statement;
  first<T>(): Promise<T | null>;
  all<T>(): Promise<{ results: T[] }>;
  run(): Promise<{ meta: { changes: number } }>;
}
interface D1 {
  prepare(sql: string): D1Statement;
  batch(statements: D1Statement[]): Promise<{ meta: { changes: number } }[]>;
}
export interface EnvOffshore { DB: D1 }
export interface AtorOffshore { id: string; nome: string; papel: string }

export type NivelInteligencia = "admin" | "consulta" | "comercial" | "nenhum";

interface Deps {
  json: (corpo: unknown, status?: number) => Response;
  erro: (mensagem: string, status: number) => Response;
  lerCorpo: (
    request: Request, limite?: number,
  ) => Promise<Record<string, unknown> | Response>;
  nivel: (ator: AtorOffshore) => NivelInteligencia;
}

type Linha = Record<string, unknown>;
const LIMITE_PARTE = 1_900_000;

function txt(valor: unknown): string {
  return typeof valor === "string" ? valor : valor == null ? "" : String(valor);
}
function listaJson(valor: unknown): string[] {
  try {
    const parsed = JSON.parse(txt(valor) || "[]") as unknown;
    return Array.isArray(parsed) ? parsed.map(String) : [];
  } catch {
    return [];
  }
}
function objetoJson(valor: unknown): Record<string, unknown> {
  try {
    const parsed = JSON.parse(txt(valor) || "{}") as unknown;
    return typeof parsed === "object" && parsed !== null && !Array.isArray(parsed)
      ? parsed as Record<string, unknown> : {};
  } catch {
    return {};
  }
}

/** Campo da planilha -> coluna, na ordem de gravação do ativo. */
const COLUNAS_ATIVO: [keyof AtivoPlanilha, string][] = [
  ["tipoRegistro", "tipo_registro"], ["nome", "nome"], ["pais", "pais"],
  ["campo", "campo"], ["operadora", "operadora"], ["om", "om"],
  ["proprietario", "proprietario"], ["tipo", "tipo"], ["status", "status"],
  ["bacia", "bacia"], ["anoInicio", "ano_inicio"],
  ["anosOperacao", "anos_operacao"], ["sigla", "sigla"],
  ["capacidadeNominal", "capacidade_nominal"],
  ["capacidadePetroleo", "capacidade_petroleo"],
  ["capacidadeGas", "capacidade_gas"], ["laminaAgua", "lamina_agua"],
  ["latitude", "latitude"], ["longitude", "longitude"],
  ["escoamento", "escoamento"], ["construtorEpc", "construtor_epc"],
  ["compradorCanal", "comprador_canal"],
  ["compradorTecnico", "comprador_tecnico"],
  ["compradorContratual", "comprador_contratual"],
  ["responsavelIntegridade", "responsavel_integridade"],
  ["frictapeInstalada", "frictape_instalada"],
  ["frictapeProduto", "frictape_produto"], ["frictapeAno", "frictape_ano"],
  ["helideck", "helideck"], ["helideckRede", "helideck_rede"],
  ["vidaEstimadaAte", "vida_estimada_ate"],
  ["descomissionamento", "descomissionamento"],
  ["fonteNome", "fonte_nome"], ["fonteUrl", "fonte_url"],
  ["confiancaRegistro", "confianca_registro"],
  ["ultimaValidacao", "ultima_validacao"],
  ["prioridadeSugerida", "prioridade_sugerida"],
  ["justificativaSugerida", "justificativa_sugerida"],
  ["proximaAcaoSugerida", "proxima_acao_sugerida"],
];

const CAMPOS_ESTRUTURA_ATIVO = COLUNAS_ATIVO.map(([campo]) => campo as string);
const CAMPOS_COMERCIAIS = [
  "prioridadeManual", "justificativaManual", "proximaAcao", "observacoes",
];
const COLUNA_COMERCIAL: Record<string, string> = {
  prioridadeManual: "prioridade_manual",
  justificativaManual: "justificativa_manual",
  proximaAcao: "proxima_acao",
  observacoes: "observacoes",
};

function ativoPublico(linha: Linha, confiancas: Linha[] = []) {
  const niveis = confiancas.map((item) => txt(item.nivel));
  return {
    id: txt(linha.id), chave: txt(linha.chave),
    tipoRegistro: txt(linha.tipo_registro), nome: txt(linha.nome),
    pais: txt(linha.pais), campo: txt(linha.campo),
    operadora: txt(linha.operadora), om: txt(linha.om),
    proprietario: txt(linha.proprietario), tipo: txt(linha.tipo),
    tipoNorm: txt(linha.tipo_norm), status: txt(linha.status),
    statusGrupo: txt(linha.status_grupo), bacia: txt(linha.bacia),
    anoInicio: linha.ano_inicio ?? null,
    anosOperacao: linha.anos_operacao ?? null, sigla: txt(linha.sigla),
    capacidadeNominal: txt(linha.capacidade_nominal),
    capacidadePetroleo: txt(linha.capacidade_petroleo),
    capacidadeGas: txt(linha.capacidade_gas),
    laminaAgua: txt(linha.lamina_agua), latitude: txt(linha.latitude),
    longitude: txt(linha.longitude), escoamento: txt(linha.escoamento),
    construtorEpc: txt(linha.construtor_epc),
    compradorCanal: txt(linha.comprador_canal),
    compradorTecnico: txt(linha.comprador_tecnico),
    compradorContratual: txt(linha.comprador_contratual),
    responsavelIntegridade: txt(linha.responsavel_integridade),
    frictapeInstalada: txt(linha.frictape_instalada),
    frictapeProduto: txt(linha.frictape_produto),
    frictapeAno: txt(linha.frictape_ano), helideck: txt(linha.helideck),
    helideckRede: txt(linha.helideck_rede),
    vidaEstimadaAte: txt(linha.vida_estimada_ate),
    descomissionamento: txt(linha.descomissionamento),
    fonteNome: txt(linha.fonte_nome), fonteUrl: txt(linha.fonte_url),
    fonteTipo: tipoFonte(txt(linha.fonte_nome), txt(linha.fonte_url)),
    confiancaRegistro: txt(linha.confianca_registro),
    ultimaValidacao: txt(linha.ultima_validacao),
    prioridadeSugerida: txt(linha.prioridade_sugerida),
    justificativaSugerida: txt(linha.justificativa_sugerida),
    proximaAcaoSugerida: txt(linha.proxima_acao_sugerida),
    prioridadeManual: txt(linha.prioridade_manual),
    justificativaManual: txt(linha.justificativa_manual),
    proximaAcao: txt(linha.proxima_acao),
    observacoes: txt(linha.observacoes),
    camposManuais: listaJson(linha.campos_manuais_json),
    dadosOriginais: objetoJson(linha.dados_originais_json),
    ativo: linha.ativo === 1,
    mescladoEmId: linha.mesclado_em_id ?? null,
    ultimaImportacaoId: linha.ultima_importacao_id ?? null,
    criadoEm: txt(linha.criado_em), atualizadoEm: txt(linha.atualizado_em),
    pendencias: niveis.filter((nivel) => nivel === "Não verificado").length,
    confiancaResumo: {
      confirmado: niveis.filter((n) => n === "Confirmado").length,
      parcial: niveis.filter((n) => n === "Parcialmente confirmado").length,
      naoVerificado: niveis.filter((n) => n === "Não verificado").length,
    },
  };
}

function projetoPublico(linha: Linha) {
  return {
    id: txt(linha.id), chave: txt(linha.chave), nome: txt(linha.nome),
    pais: txt(linha.pais), tipo: txt(linha.tipo),
    tipoNorm: txt(linha.tipo_norm), campo: txt(linha.campo),
    operadora: txt(linha.operadora), epc: txt(linha.epc),
    status: txt(linha.status), statusGrupo: txt(linha.status_grupo),
    primeiroOleo: txt(linha.primeiro_oleo),
    acaoSugerida: txt(linha.acao_sugerida),
    fonteNome: txt(linha.fonte_nome), fonteUrl: txt(linha.fonte_url),
    prioridadeManual: txt(linha.prioridade_manual),
    justificativaManual: txt(linha.justificativa_manual),
    proximaAcao: txt(linha.proxima_acao),
    observacoes: txt(linha.observacoes),
    camposManuais: listaJson(linha.campos_manuais_json),
    dadosOriginais: objetoJson(linha.dados_originais_json),
    ativo: linha.ativo === 1,
    mescladoEmId: linha.mesclado_em_id ?? null,
    ultimaImportacaoId: linha.ultima_importacao_id ?? null,
    criadoEm: txt(linha.criado_em), atualizadoEm: txt(linha.atualizado_em),
    pendencias: [linha.epc, linha.primeiro_oleo, linha.status]
      .filter((valor) => ehPlaceholder(txt(valor))).length,
  };
}

function distribuicao(valores: string[]) {
  const contagem = new Map<string, number>();
  for (const valor of valores) {
    const chave = valor.trim() || "Não informado";
    contagem.set(chave, (contagem.get(chave) ?? 0) + 1);
  }
  return [...contagem.entries()]
    .map(([rotulo, total]) => ({ rotulo, total }))
    .sort((a, b) => b.total - a.total || a.rotulo.localeCompare(b.rotulo));
}

async function todasLinhas(env: EnvOffshore, tabela: string): Promise<Linha[]> {
  const { results } = await env.DB.prepare(`SELECT * FROM ${tabela}`)
    .bind().all<Linha>();
  return results;
}

const TABELAS_SNAPSHOT = [
  "offshore_ativos", "offshore_projetos", "offshore_cobertura",
  "offshore_fontes", "offshore_campo_confianca", "offshore_duplicados",
  "offshore_historico",
];

async function snapshot(env: EnvOffshore): Promise<Record<string, Linha[]>> {
  const saida: Record<string, Linha[]> = {};
  for (const tabela of TABELAS_SNAPSHOT) {
    saida[tabela] = await todasLinhas(env, tabela);
  }
  return saida;
}

/** Snapshot íntegro: todas as tabelas presentes, linhas com id. */
function snapshotValido(valor: unknown): Record<string, Linha[]> | null {
  if (typeof valor !== "object" || valor === null || Array.isArray(valor)) {
    return null;
  }
  const registro = valor as Record<string, unknown>;
  for (const tabela of TABELAS_SNAPSHOT) {
    const linhas = registro[tabela];
    if (!Array.isArray(linhas)) return null;
    for (const linha of linhas) {
      if (typeof linha !== "object" || linha === null ||
          Array.isArray(linha) ||
          typeof (linha as Linha).id !== "string" ||
          !(linha as Linha).id) {
        return null;
      }
      for (const item of Object.values(linha as Linha)) {
        if (item !== null && typeof item !== "string" &&
            typeof item !== "number") return null;
      }
    }
  }
  return registro as Record<string, Linha[]>;
}

function snapshotCanonico(dados: Record<string, Linha[]>): string {
  const ordenado: Record<string, unknown> = {};
  for (const tabela of TABELAS_SNAPSHOT) {
    ordenado[tabela] = [...(dados[tabela] ?? [])]
      .sort((a, b) => txt(a.id).localeCompare(txt(b.id)))
      .map((linha) => Object.fromEntries(
        Object.entries(linha).sort(([a], [b]) => a.localeCompare(b))));
  }
  return JSON.stringify(ordenado);
}

function historicoStmt(
  env: EnvOffshore, entidadeTipo: string, entidadeId: string, acao: string,
  ator: AtorOffshore, agora: string,
  extra: { campo?: string; antes?: string | null; depois?: string | null;
    importacaoId?: string | null } = {},
): D1Statement {
  return env.DB.prepare(
    `INSERT INTO offshore_historico
       (id, entidade_tipo, entidade_id, acao, campo, antes, depois,
        autor_id, autor_nome, importacao_id, criado_em)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).bind(crypto.randomUUID(), entidadeTipo, entidadeId, acao,
    extra.campo ?? "", extra.antes ?? null, extra.depois ?? null,
    ator.id, ator.nome, extra.importacaoId ?? null, agora);
}

interface Diferenca { campo: string; antes: string; depois: string }
interface ItemDiff {
  chave: string; nome: string; pais: string;
  diferencas: Diferenca[]; conflitos: Diferenca[];
}

function diferencasAtivo(existente: Linha, novo: AtivoPlanilha): Diferenca[] {
  const diferencas: Diferenca[] = [];
  for (const [campo, coluna] of COLUNAS_ATIVO) {
    const antes = txt(existente[coluna]);
    const depois = txt(novo[campo]);
    if (antes !== depois) diferencas.push({ campo: campo as string, antes, depois });
  }
  return diferencas;
}

interface ConferenciaOffshore {
  ativos: { total: number; novos: ItemDiff[]; alterados: ItemDiff[];
    inalterados: number; removidos: ItemDiff[]; agregados: number };
  projetos: { total: number; novos: ItemDiff[]; alterados: ItemDiff[];
    inalterados: number; removidos: ItemDiff[] };
  cobertura: { total: number; novos: string[]; alterados: string[];
    inalterados: number; removidos: string[] };
  duplicados: { nome: string; motivo: string }[];
  placeholders: { total: number; porCampo: { rotulo: string; total: number }[] };
  conflitos: ItemDiff[];
  percentualRemocao: number;
  exigeConfirmacaoRemocao: boolean;
  dataReferencia: string;
}

function conferir(
  base: BaseOffshore, existentes: Linha[], projetosExistentes: Linha[],
  coberturaExistente: Linha[],
): ConferenciaOffshore {
  const porChave = new Map(existentes.map((linha) => [txt(linha.chave), linha]));
  const novos: ItemDiff[] = [];
  const alterados: ItemDiff[] = [];
  const conflitos: ItemDiff[] = [];
  let inalterados = 0;
  for (const ativo of base.ativos) {
    const existente = porChave.get(ativo.chave);
    if (!existente) {
      novos.push({ chave: ativo.chave, nome: ativo.nome, pais: ativo.pais,
        diferencas: [], conflitos: [] });
      continue;
    }
    if (existente.mesclado_em_id) { inalterados += 1; continue; }
    const diferencas = diferencasAtivo(existente, ativo);
    const manuais = listaJson(existente.campos_manuais_json);
    // Inativação manual não é desfeita em silêncio pela planilha:
    // voltar a ativo é conflito com decisão registrada.
    if (existente.ativo !== 1 && manuais.includes("ativo")) {
      diferencas.push({ campo: "ativo", antes: "inativo (manual)",
        depois: "ativo (planilha)" });
    }
    const doRegistro = diferencas.filter((d) => manuais.includes(d.campo));
    if (diferencas.length === 0 && existente.ativo === 1) {
      inalterados += 1;
    } else {
      alterados.push({ chave: ativo.chave, nome: ativo.nome, pais: ativo.pais,
        diferencas, conflitos: doRegistro });
    }
    if (doRegistro.length > 0) {
      conflitos.push({ chave: ativo.chave, nome: ativo.nome, pais: ativo.pais,
        diferencas, conflitos: doRegistro });
    }
  }
  const chavesNovas = new Set(base.ativos.map((ativo) => ativo.chave));
  const ehManual = (linha: Linha) => txt(linha.chave).startsWith("manual:");
  // Registro manual não vem da planilha: ausência nela não é remoção,
  // nem entra no denominador da trava de 20%.
  const removidos = existentes
    .filter((linha) => linha.ativo === 1 && !linha.mesclado_em_id &&
      !ehManual(linha) && !chavesNovas.has(txt(linha.chave)) &&
      !listaJson(linha.campos_manuais_json).includes("ativo"))
    .map((linha) => ({ chave: txt(linha.chave), nome: txt(linha.nome),
      pais: txt(linha.pais), diferencas: [], conflitos: [] }));
  for (const linha of existentes) {
    if (linha.ativo === 1 && !linha.mesclado_em_id && !ehManual(linha) &&
        !chavesNovas.has(txt(linha.chave)) &&
        listaJson(linha.campos_manuais_json).includes("ativo")) {
      const item = { chave: txt(linha.chave), nome: txt(linha.nome),
        pais: txt(linha.pais),
        diferencas: [{ campo: "ativo", antes: "ativo (manual)",
          depois: "removido da planilha" }],
        conflitos: [{ campo: "ativo", antes: "ativo (manual)",
          depois: "removido da planilha" }] };
      conflitos.push(item);
    }
  }
  const ativosAntes = existentes
    .filter((linha) => linha.ativo === 1 && !linha.mesclado_em_id &&
      !ehManual(linha)).length;
  const percentualRemocao = ativosAntes === 0
    ? 0 : Math.round((removidos.length / ativosAntes) * 1000) / 10;

  // Projetos têm o mesmo tratamento dos ativos: diff campo a campo,
  // edição manual vira conflito com decisão, manual não é removido.
  const COLUNAS_PROJETO: [string, string][] = [
    ["nome", "nome"], ["pais", "pais"], ["tipo", "tipo"],
    ["campo", "campo"], ["operadora", "operadora"], ["epc", "epc"],
    ["status", "status"], ["primeiroOleo", "primeiro_oleo"],
    ["acaoSugerida", "acao_sugerida"],
  ];
  const projetoPorChave = new Map(
    projetosExistentes.map((linha) => [txt(linha.chave), linha]));
  const projetosNovos: ItemDiff[] = [];
  const projetosAlterados: ItemDiff[] = [];
  let projetosIguais = 0;
  for (const projeto of base.projetos) {
    const existente = projetoPorChave.get(projeto.chave);
    if (!existente) {
      projetosNovos.push({ chave: projeto.chave, nome: projeto.nome,
        pais: projeto.pais, diferencas: [], conflitos: [] });
      continue;
    }
    if (existente.mesclado_em_id) { projetosIguais += 1; continue; }
    const diferencas: Diferenca[] = [];
    for (const [campo, coluna] of COLUNAS_PROJETO) {
      const antes = txt(existente[coluna]);
      const depois = txt((projeto as unknown as Record<string, unknown>)[campo]);
      if (antes !== depois) diferencas.push({ campo, antes, depois });
    }
    const manuais = listaJson(existente.campos_manuais_json);
    if (existente.ativo !== 1 && manuais.includes("ativo")) {
      diferencas.push({ campo: "ativo", antes: "inativo (manual)",
        depois: "ativo (planilha)" });
    }
    const doRegistro = diferencas.filter((d) => manuais.includes(d.campo));
    if (diferencas.length === 0 && existente.ativo === 1) {
      projetosIguais += 1;
    } else {
      projetosAlterados.push({ chave: projeto.chave, nome: projeto.nome,
        pais: projeto.pais, diferencas, conflitos: doRegistro });
    }
    if (doRegistro.length > 0) {
      conflitos.push({ chave: projeto.chave, nome: projeto.nome,
        pais: projeto.pais, diferencas, conflitos: doRegistro });
    }
  }
  const chavesProjeto = new Set(base.projetos.map((p) => p.chave));
  const projetosRemovidos = projetosExistentes
    .filter((linha) => linha.ativo === 1 && !linha.mesclado_em_id &&
      !ehManual(linha) && !chavesProjeto.has(txt(linha.chave)) &&
      !listaJson(linha.campos_manuais_json).includes("ativo"))
    .map((linha) => ({ chave: txt(linha.chave), nome: txt(linha.nome),
      pais: txt(linha.pais), diferencas: [], conflitos: [] }));
  for (const linha of projetosExistentes) {
    if (linha.ativo === 1 && !linha.mesclado_em_id && !ehManual(linha) &&
        !chavesProjeto.has(txt(linha.chave)) &&
        listaJson(linha.campos_manuais_json).includes("ativo")) {
      conflitos.push({ chave: txt(linha.chave), nome: txt(linha.nome),
        pais: txt(linha.pais),
        diferencas: [{ campo: "ativo", antes: "ativo (manual)",
          depois: "removido da planilha" }],
        conflitos: [{ campo: "ativo", antes: "ativo (manual)",
          depois: "removido da planilha" }] });
    }
  }

  const coberturaPorPais = new Map(
    coberturaExistente.map((linha) => [txt(linha.pais), linha]));
  const coberturaNovos: string[] = [];
  const coberturaAlterados: string[] = [];
  let coberturaIguais = 0;
  for (const item of base.cobertura) {
    const existente = coberturaPorPais.get(item.pais);
    if (!existente) { coberturaNovos.push(item.pais); continue; }
    const mudou = txt(existente.situacao) !== item.situacao ||
      txt(existente.base_inicial) !== item.baseInicial ||
      txt(existente.lacuna) !== item.lacuna ||
      txt(existente.prioridade_investigacao) !== item.prioridadeInvestigacao ||
      existente.ativo !== 1;
    if (mudou) coberturaAlterados.push(item.pais);
    else coberturaIguais += 1;
  }
  const paisesCobertura = new Set(base.cobertura.map((item) => item.pais));
  const coberturaRemovidos = coberturaExistente
    .filter((linha) => linha.ativo === 1 && !paisesCobertura.has(txt(linha.pais)))
    .map((linha) => txt(linha.pais));

  const pares = duplicadosPotenciais(base.ativos);
  const placeholders = base.ativos.flatMap((ativo) => placeholdersDoAtivo(ativo));

  return {
    ativos: {
      total: base.ativos.length, novos, alterados, inalterados, removidos,
      agregados: base.ativos.filter((a) => a.tipoRegistro === "agregado").length,
    },
    projetos: { total: base.projetos.length, novos: projetosNovos,
      alterados: projetosAlterados, inalterados: projetosIguais,
      removidos: projetosRemovidos },
    cobertura: { total: base.cobertura.length, novos: coberturaNovos,
      alterados: coberturaAlterados, inalterados: coberturaIguais,
      removidos: coberturaRemovidos },
    duplicados: [
      ...pares.map((par) => ({
        nome: base.ativos.find((a) => a.chave === par.chaveA)?.nome ?? par.chaveA,
        motivo: par.motivo,
      })),
      ...duplicadosPotenciais(base.projetos).map((par) => ({
        nome: base.projetos.find((p) => p.chave === par.chaveA)?.nome ??
          par.chaveA,
        motivo: `Projeto: ${par.motivo}`,
      })),
    ],
    placeholders: { total: placeholders.length,
      porCampo: distribuicao(placeholders) },
    conflitos,
    percentualRemocao,
    exigeConfirmacaoRemocao: percentualRemocao > 20,
    dataReferencia: base.dataReferencia,
  };
}

async function lerBaseEmPreparo(
  env: EnvOffshore, importacaoId: string,
): Promise<BaseOffshore | null> {
  const { results } = await env.DB.prepare(
    `SELECT bloco FROM offshore_importacao_partes
     WHERE importacao_id = ? ORDER BY numero`,
  ).bind(importacaoId).all<Linha>();
  if (results.length === 0) return null;
  const base: BaseOffshore = {
    dataReferencia: "", metodologia: [], ativos: [], projetos: [],
    cobertura: [],
  };
  for (const parte of results) {
    const bloco = objetoJson(parte.bloco);
    if (typeof bloco.dataReferencia === "string" && bloco.dataReferencia) {
      base.dataReferencia = bloco.dataReferencia;
    }
    if (Array.isArray(bloco.metodologia)) {
      base.metodologia.push(...(bloco.metodologia as BaseOffshore["metodologia"]));
    }
    if (Array.isArray(bloco.ativos)) base.ativos.push(...(bloco.ativos as AtivoPlanilha[]));
    if (Array.isArray(bloco.projetos)) base.projetos.push(...(bloco.projetos as ProjetoPlanilha[]));
    if (Array.isArray(bloco.cobertura)) base.cobertura.push(...(bloco.cobertura as CoberturaPlanilha[]));
  }
  return base;
}

function confiancaStmts(
  env: EnvOffshore, ativoId: string, ativo: AtivoPlanilha, agora: string,
): D1Statement[] {
  const itens = confiancasDoAtivo(ativo);
  const valores = itens.map(() => "(?, 'ativo', ?, ?, ?, NULL, ?, ?, ?, ?, ?, ?)").join(", ");
  const binds: unknown[] = [];
  for (const item of itens) {
    binds.push(crypto.randomUUID(), ativoId, item.campo, item.nivel,
      item.fonteNome, item.fonteUrl, item.dataValidacao, item.observacao,
      agora, agora);
  }
  return [
    env.DB.prepare(
      `DELETE FROM offshore_campo_confianca
       WHERE entidade_tipo = 'ativo' AND entidade_id = ?`,
    ).bind(ativoId),
    env.DB.prepare(
      `INSERT INTO offshore_campo_confianca
         (id, entidade_tipo, entidade_id, campo, nivel, fonte_id, fonte_nome,
          fonte_url, data_validacao, observacao, criado_em, atualizado_em)
       VALUES ${valores}`,
    ).bind(...binds),
  ];
}

/**
 * Hash da conferência: amarra a confirmação ao diff que foi mostrado.
 * Se parte for trocada ou o banco mudar entre conferir e confirmar, o
 * hash recalculado difere e nada grava sem nova conferência.
 */
async function hashConferencia(
  base: BaseOffshore, conferencia: ConferenciaOffshore,
): Promise<string> {
  const bytes = new TextEncoder().encode(
    JSON.stringify({ base, conferencia }));
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return [...new Uint8Array(digest)]
    .map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

export function criarAtenderInteligencia(deps: Deps) {
  const { json, erro, lerCorpo, nivel } = deps;

  async function listar(env: EnvOffshore, ator: AtorOffshore) {
    const [ativos, projetos, cobertura, confiancas, duplicados, importacoes] =
      await Promise.all([
        todasLinhas(env, "offshore_ativos"),
        todasLinhas(env, "offshore_projetos"),
        todasLinhas(env, "offshore_cobertura"),
        todasLinhas(env, "offshore_campo_confianca"),
        todasLinhas(env, "offshore_duplicados"),
        env.DB.prepare(
          `SELECT id, arquivo_nome, data_referencia, estado, iniciado_em,
                  concluido_em, totais_json
           FROM offshore_importacoes ORDER BY iniciado_em DESC LIMIT 10`,
        ).bind().all<Linha>().then((r) => r.results),
      ]);
    const confiancaPorAtivo = new Map<string, Linha[]>();
    for (const item of confiancas) {
      if (txt(item.entidade_tipo) !== "ativo") continue;
      const lista = confiancaPorAtivo.get(txt(item.entidade_id)) ?? [];
      lista.push(item);
      confiancaPorAtivo.set(txt(item.entidade_id), lista);
    }
    const visiveis = ativos.filter((linha) => !linha.mesclado_em_id);
    const individuais = visiveis.filter((linha) =>
      linha.ativo === 1 && txt(linha.tipo_registro) === "ativo");
    const agregados = visiveis.filter((linha) =>
      linha.ativo === 1 && txt(linha.tipo_registro) === "agregado");
    const projetosVisiveis = projetos.filter((linha) =>
      linha.ativo === 1 && !linha.mesclado_em_id);
    const confiancasIndividuais = individuais.flatMap((linha) =>
      confiancaPorAtivo.get(txt(linha.id)) ?? []);
    const naoVerificados = confiancasIndividuais
      .filter((item) => txt(item.nivel) === "Não verificado").length;
    const oficiais = individuais.filter((linha) =>
      tipoFonte(txt(linha.fonte_nome), txt(linha.fonte_url)) === "oficial").length;
    const ultima = importacoes.find((item) => txt(item.estado) === "concluida");
    const totaisUltima = ultima ? objetoJson(ultima.totais_json) : {};
    const pendentes = duplicados.filter((item) => txt(item.estado) === "pendente");
    const nivelAtor = nivel(ator);

    return json({
      nivel: nivelAtor,
      permissoes: {
        importar: nivelAtor === "admin",
        editarEstrutura: nivelAtor === "admin",
        editarComercial: nivelAtor === "admin" || nivelAtor === "comercial",
        verDuplicados: nivelAtor === "admin" || nivelAtor === "consulta",
        mesclar: nivelAtor === "admin",
      },
      resumo: {
        ativosIndividuais: individuais.length,
        agregados: agregados.length,
        projetos: projetosVisiveis.length,
        paisesCobertura: cobertura.filter((item) => item.ativo === 1).length,
        paisesComAtivos: new Set(individuais.map((linha) => txt(linha.pais))).size,
        percentualFonteOficial: individuais.length === 0 ? 0
          : Math.round((oficiais / individuais.length) * 1000) / 10,
        percentualNaoVerificado: confiancasIndividuais.length === 0 ? 0
          : Math.round((naoVerificados / confiancasIndividuais.length) * 1000) / 10,
        duplicadosPendentes: pendentes.length,
        frictapeNaoVerificado: individuais.filter((linha) =>
          ehPlaceholder(txt(linha.frictape_instalada))).length,
        helideckNaoVerificado: individuais.filter((linha) =>
          ehPlaceholder(txt(linha.helideck))).length,
        semSigla: individuais.filter((linha) => !txt(linha.sigla)).length,
        dataReferencia: ultima ? txt(ultima.data_referencia) : "",
        ultimaImportacao: ultima ? {
          id: txt(ultima.id), arquivoNome: txt(ultima.arquivo_nome),
          concluidoEm: txt(ultima.concluido_em),
        } : null,
        distribuicoes: {
          pais: distribuicao(individuais.map((linha) => txt(linha.pais))),
          operadora: distribuicao(individuais.map((linha) => txt(linha.operadora))),
          tipo: distribuicao(individuais.map((linha) => txt(linha.tipo_norm))),
          prioridade: distribuicao(individuais.map((linha) =>
            txt(linha.prioridade_manual))),
          status: distribuicao(individuais.map((linha) => txt(linha.status_grupo))),
        },
      },
      metodologia: Array.isArray(totaisUltima.metodologia)
        ? totaisUltima.metodologia : [],
      ativos: visiveis
        .sort((a, b) => txt(a.pais).localeCompare(txt(b.pais)) ||
          txt(a.nome_norm).localeCompare(txt(b.nome_norm)))
        .map((linha) => ativoPublico(linha, confiancaPorAtivo.get(txt(linha.id)))),
      projetos: projetos.filter((linha) => !linha.mesclado_em_id)
        .sort((a, b) => txt(a.pais).localeCompare(txt(b.pais)) ||
          txt(a.nome_norm).localeCompare(txt(b.nome_norm)))
        .map(projetoPublico),
      cobertura: cobertura.filter((item) => item.ativo === 1)
        .sort((a, b) => txt(a.pais).localeCompare(txt(b.pais)))
        .map((linha) => ({
          id: txt(linha.id), pais: txt(linha.pais),
          situacao: txt(linha.situacao), baseInicial: txt(linha.base_inicial),
          lacuna: txt(linha.lacuna),
          prioridadeInvestigacao: txt(linha.prioridade_investigacao),
          atualizadoEm: txt(linha.atualizado_em),
        })),
      duplicados: nivelAtor === "comercial" ? [] : duplicados
        .sort((a, b) => txt(b.criado_em).localeCompare(txt(a.criado_em)))
        .map((linha) => {
          const principal = ativos.find((a) => txt(a.id) === txt(linha.principal_id)) ??
            projetos.find((p) => txt(p.id) === txt(linha.principal_id));
          const secundario = ativos.find((a) => txt(a.id) === txt(linha.secundario_id)) ??
            projetos.find((p) => txt(p.id) === txt(linha.secundario_id));
          const resumir = (item: Linha | undefined) => item ? {
            id: txt(item.id), nome: txt(item.nome), pais: txt(item.pais),
            campo: txt(item.campo), operadora: txt(item.operadora),
            tipo: txt(item.tipo), status: txt(item.status),
            sigla: txt(item.sigla), fonteNome: txt(item.fonte_nome),
            fonteUrl: txt(item.fonte_url),
            ativo: item.ativo === 1,
            mescladoEmId: item.mesclado_em_id ?? null,
          } : null;
          return {
            id: txt(linha.id), entidadeTipo: txt(linha.entidade_tipo),
            motivo: txt(linha.motivo), estado: txt(linha.estado),
            justificativa: txt(linha.justificativa),
            decididoEm: linha.decidido_em ?? null,
            principal: resumir(principal), secundario: resumir(secundario),
          };
        }),
      importacoes: nivelAtor === "admin" ? importacoes.map((linha) => ({
        id: txt(linha.id), arquivoNome: txt(linha.arquivo_nome),
        dataReferencia: txt(linha.data_referencia), estado: txt(linha.estado),
        iniciadoEm: txt(linha.iniciado_em),
        concluidoEm: linha.concluido_em ?? null,
      })) : [],
    });
  }

  async function detalhe(
    env: EnvOffshore, entidade: "ativo" | "projeto", id: string,
  ) {
    const tabela = entidade === "ativo" ? "offshore_ativos" : "offshore_projetos";
    const linha = await env.DB.prepare(`SELECT * FROM ${tabela} WHERE id = ?`)
      .bind(id).first<Linha>();
    if (!linha) return erro("Registro não encontrado.", 404);
    const [confiancas, historico] = await Promise.all([
      env.DB.prepare(
        `SELECT * FROM offshore_campo_confianca
         WHERE entidade_tipo = ? AND entidade_id = ? ORDER BY campo`,
      ).bind(entidade, id).all<Linha>().then((r) => r.results),
      env.DB.prepare(
        `SELECT * FROM offshore_historico
         WHERE entidade_tipo = ? AND entidade_id = ?
         ORDER BY criado_em DESC LIMIT 100`,
      ).bind(entidade, id).all<Linha>().then((r) => r.results),
    ]);
    return json({
      registro: entidade === "ativo"
        ? ativoPublico(linha, confiancas) : projetoPublico(linha),
      confiancas: confiancas.map((item) => ({
        campo: txt(item.campo), nivel: txt(item.nivel),
        fonteNome: txt(item.fonte_nome), fonteUrl: txt(item.fonte_url),
        dataValidacao: txt(item.data_validacao),
        observacao: txt(item.observacao),
      })),
      historico: historico.map((item) => ({
        id: txt(item.id), acao: txt(item.acao), campo: txt(item.campo),
        antes: item.antes ?? null, depois: item.depois ?? null,
        autorNome: txt(item.autor_nome), criadoEm: txt(item.criado_em),
        importacaoId: item.importacao_id ?? null,
      })),
    });
  }

  async function editar(
    request: Request, env: EnvOffshore, ator: AtorOffshore,
    entidade: "ativo" | "projeto", id: string,
  ) {
    const nivelAtor = nivel(ator);
    if (nivelAtor === "consulta") {
      return erro("Seu papel só consulta a Inteligência Offshore.", 403);
    }
    const corpo = await lerCorpo(request);
    if (corpo instanceof Response) return corpo;
    const tabela = entidade === "ativo" ? "offshore_ativos" : "offshore_projetos";
    const atual = await env.DB.prepare(`SELECT * FROM ${tabela} WHERE id = ?`)
      .bind(id).first<Linha>();
    if (!atual) return erro("Registro não encontrado.", 404);

    const estrutura = entidade === "ativo"
      ? CAMPOS_ESTRUTURA_ATIVO
      : ["nome", "pais", "tipo", "campo", "operadora", "epc", "status",
        "primeiroOleo", "acaoSugerida", "fonteNome", "fonteUrl"];
    const colunaEstrutura: Record<string, string> = entidade === "ativo"
      ? Object.fromEntries(COLUNAS_ATIVO.map(([campo, coluna]) => [campo, coluna]))
      : { nome: "nome", pais: "pais", tipo: "tipo", campo: "campo",
        operadora: "operadora", epc: "epc", status: "status",
        primeiroOleo: "primeiro_oleo", acaoSugerida: "acao_sugerida",
        fonteNome: "fonte_nome", fonteUrl: "fonte_url" };

    const chaves = Object.keys(corpo);
    const desconhecidas = chaves.filter((chave) =>
      !estrutura.includes(chave) && !CAMPOS_COMERCIAIS.includes(chave) &&
      chave !== "ativo");
    if (desconhecidas.length > 0) {
      return erro(`Campo não permitido: ${desconhecidas[0]}.`, 400);
    }
    if (nivelAtor === "comercial" &&
        chaves.some((chave) => !CAMPOS_COMERCIAIS.includes(chave))) {
      return erro(
        "Comercial atualiza só prioridade, justificativa, próxima ação e observações.",
        403,
      );
    }
    const prioridade = "prioridadeManual" in corpo
      ? txt(corpo.prioridadeManual) : txt(atual.prioridade_manual);
    const justificativa = "justificativaManual" in corpo
      ? txt(corpo.justificativaManual) : txt(atual.justificativa_manual);
    const problema = validarComercial(prioridade, justificativa);
    if (problema) return erro(problema, 400);
    for (const chave of chaves) {
      if (chave === "ativo") {
        if (typeof corpo.ativo !== "boolean") return erro("Ativo deve ser sim ou não.", 400);
      } else if (chave === "anoInicio" || chave === "anosOperacao") {
        if (corpo[chave] !== null && !Number.isInteger(corpo[chave])) {
          return erro("Ano deve ser um número inteiro.", 400);
        }
      } else if (typeof corpo[chave] !== "string" || (corpo[chave] as string).length > 3000) {
        return erro(`Campo inválido: ${chave}.`, 400);
      }
    }
    if ("nome" in corpo && !txt(corpo.nome).trim()) {
      return erro("Nome é obrigatório.", 400);
    }
    if ("pais" in corpo && !txt(corpo.pais).trim()) {
      return erro("País é obrigatório.", 400);
    }
    if ("fonteUrl" in corpo && txt(corpo.fonteUrl).trim()) {
      let urlOk = false;
      try {
        const parsed = new URL(txt(corpo.fonteUrl).trim());
        urlOk = parsed.protocol === "http:" || parsed.protocol === "https:";
      } catch { urlOk = false; }
      if (!urlOk) return erro("URL da fonte deve ser http(s).", 400);
    }
    if (atual.mesclado_em_id) {
      return erro(
        "Registro mesclado não é editado; edite o principal.", 409);
    }

    const agora = new Date().toISOString();
    const atribuicoes: string[] = [];
    const valores: unknown[] = [];
    const manuais = new Set(listaJson(atual.campos_manuais_json));
    const comandos: D1Statement[] = [];
    for (const chave of chaves) {
      if (chave === "ativo") {
        if ((atual.ativo === 1) === corpo.ativo) continue;
        atribuicoes.push("ativo = ?");
        valores.push(corpo.ativo ? 1 : 0);
        manuais.add("ativo");
        comandos.push(historicoStmt(env, entidade, id,
          corpo.ativo ? "reativado" : "inativado", ator, agora));
        continue;
      }
      const coluna = COLUNA_COMERCIAL[chave] ?? colunaEstrutura[chave];
      const antes = txt(atual[coluna]);
      const depois = txt(corpo[chave]);
      if (antes === depois) continue;
      atribuicoes.push(`${coluna} = ?`);
      valores.push(corpo[chave]);
      manuais.add(chave);
      comandos.push(historicoStmt(env, entidade, id, "edicao", ator, agora,
        { campo: chave, antes, depois }));
    }
    if (atribuicoes.length === 0) return json({ aviso: "Nada mudou." });
    const identidadeMudou = ["nome", "pais", "sigla"].some((campo) =>
      campo in corpo &&
      txt(corpo[campo]) !== txt(atual[colunaEstrutura[campo] ?? campo]));
    if (identidadeMudou && !txt(atual.chave).startsWith("manual:")) {
      const nomeNovo = "nome" in corpo ? txt(corpo.nome) : txt(atual.nome);
      const paisNovo = "pais" in corpo ? txt(corpo.pais) : txt(atual.pais);
      const chaveNova = entidade === "ativo"
        ? chaveAtivo({
          sigla: "sigla" in corpo ? txt(corpo.sigla) : txt(atual.sigla),
          pais: paisNovo, nome: nomeNovo,
          operadora: txt(atual.operadora), tipo: txt(atual.tipo),
        })
        : chaveProjeto({ pais: paisNovo, nome: nomeNovo });
      if (chaveNova !== txt(atual.chave)) {
        const colisao = await env.DB.prepare(
          `SELECT id FROM ${tabela} WHERE chave = ? AND id <> ?`,
        ).bind(chaveNova, id).first<Linha>();
        if (colisao) {
          return erro(
            "Já existe registro com essa identidade (nome/sigla no país). " +
            "Resolva pela fila de duplicados; nada foi salvo.",
            409,
          );
        }
        atribuicoes.push("chave = ?");
        valores.push(chaveNova);
        comandos.push(historicoStmt(env, entidade, id, "edicao", ator,
          agora, { campo: "chave", antes: txt(atual.chave),
            depois: chaveNova }));
      }
    }
    if ("nome" in corpo) {
      atribuicoes.push("nome_norm = ?");
      valores.push(normalizarOffshore(txt(corpo.nome)));
    }
    if ("operadora" in corpo) {
      atribuicoes.push("operadora_norm = ?");
      valores.push(normalizarOffshore(txt(corpo.operadora)));
    }
    if ("tipo" in corpo) {
      atribuicoes.push("tipo_norm = ?");
      valores.push(tipoNormalizado(txt(corpo.tipo)));
    }
    if ("status" in corpo) {
      atribuicoes.push("status_grupo = ?");
      valores.push(statusGrupo(txt(corpo.status)));
    }
    atribuicoes.push("campos_manuais_json = ?", "atualizado_em = ?");
    valores.push(JSON.stringify([...manuais]), agora, id);
    comandos.unshift(env.DB.prepare(
      `UPDATE ${tabela} SET ${atribuicoes.join(", ")} WHERE id = ?`,
    ).bind(...valores));
    await env.DB.batch(comandos);
    return json({ aviso: "Salvo." });
  }

  async function criarManual(
    request: Request, env: EnvOffshore, ator: AtorOffshore,
    entidade: "ativo" | "projeto",
  ) {
    if (nivel(ator) !== "admin") {
      return erro("Só o administrador cria registro manual nesta base.", 403);
    }
    const corpo = await lerCorpo(request);
    if (corpo instanceof Response) return corpo;
    const nome = txt(corpo.nome).trim();
    const pais = txt(corpo.pais).trim();
    if (!nome || !pais) return erro("Nome e país são obrigatórios.", 400);
    const camposTexto = entidade === "ativo"
      ? ["campo", "operadora", "om", "proprietario", "tipo", "status",
        "sigla", "helideck", "frictapeInstalada", "fonteNome", "fonteUrl"]
      : ["tipo", "campo", "operadora", "epc", "status", "primeiroOleo",
        "acaoSugerida", "fonteNome", "fonteUrl"];
    for (const campo of [...camposTexto, "nome", "pais"]) {
      if (campo in corpo &&
          (typeof corpo[campo] !== "string" ||
            (corpo[campo] as string).length > 3000)) {
        return erro(`Campo inválido: ${campo}.`, 400);
      }
    }
    if (txt(corpo.fonteUrl).trim()) {
      let urlOk = false;
      try {
        const parsed = new URL(txt(corpo.fonteUrl).trim());
        urlOk = parsed.protocol === "http:" || parsed.protocol === "https:";
      } catch { urlOk = false; }
      if (!urlOk) return erro("URL da fonte deve ser http(s).", 400);
    }
    const agora = new Date().toISOString();
    const id = crypto.randomUUID();
    const chave = `manual:${id}`;
    // Todo campo preenchido à mão é manual (protegido na importação),
    // não só nome/país.
    const manuais = ["nome", "pais", ...camposTexto.filter((campo) =>
      txt(corpo[campo]).trim())];
    const comandos: D1Statement[] = [];
    if (entidade === "ativo") {
      comandos.push(env.DB.prepare(
        `INSERT INTO offshore_ativos
           (id, chave, tipo_registro, nome, nome_norm, pais, campo,
            operadora, operadora_norm, om, proprietario, tipo, tipo_norm,
            status, status_grupo, sigla, helideck, frictape_instalada,
            fonte_nome, fonte_url, campos_manuais_json, criado_em,
            atualizado_em)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?,
                 ?, ?, ?)`,
      ).bind(id, chave,
        corpo.tipoRegistro === "agregado" ? "agregado" : "ativo",
        nome, normalizarOffshore(nome), pais, txt(corpo.campo),
        txt(corpo.operadora), normalizarOffshore(txt(corpo.operadora)),
        txt(corpo.om), txt(corpo.proprietario),
        txt(corpo.tipo), tipoNormalizado(txt(corpo.tipo)),
        txt(corpo.status), statusGrupo(txt(corpo.status)),
        txt(corpo.sigla), txt(corpo.helideck),
        txt(corpo.frictapeInstalada), txt(corpo.fonteNome),
        txt(corpo.fonteUrl), JSON.stringify(manuais), agora, agora));
      // Manual sem fonte não finge confiança: pendências visíveis.
      const sintetico = {
        nome, pais, campo: txt(corpo.campo),
        operadora: txt(corpo.operadora), om: txt(corpo.om),
        proprietario: txt(corpo.proprietario), tipo: txt(corpo.tipo),
        status: txt(corpo.status), sigla: txt(corpo.sigla),
        helideck: txt(corpo.helideck),
        frictapeInstalada: txt(corpo.frictapeInstalada),
        fonteNome: txt(corpo.fonteNome), fonteUrl: txt(corpo.fonteUrl),
        ultimaValidacao: "", prioridadeSugerida: "",
      } as AtivoPlanilha;
      comandos.push(...confiancaStmts(env, id, sintetico, agora));
    } else {
      comandos.push(env.DB.prepare(
        `INSERT INTO offshore_projetos
           (id, chave, nome, nome_norm, pais, tipo, tipo_norm, campo,
            operadora, operadora_norm, epc, status, status_grupo,
            primeiro_oleo, acao_sugerida, fonte_nome, fonte_url,
            campos_manuais_json, criado_em, atualizado_em)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).bind(id, chave, nome, normalizarOffshore(nome), pais,
        txt(corpo.tipo), tipoNormalizado(txt(corpo.tipo)), txt(corpo.campo),
        txt(corpo.operadora), normalizarOffshore(txt(corpo.operadora)),
        txt(corpo.epc), txt(corpo.status), statusGrupo(txt(corpo.status)),
        txt(corpo.primeiroOleo), txt(corpo.acaoSugerida),
        txt(corpo.fonteNome), txt(corpo.fonteUrl),
        JSON.stringify(manuais), agora, agora));
    }
    comandos.push(historicoStmt(env, entidade, id, "criado-manual", ator,
      agora, { depois: nome }));
    // Manual com mesmo nome/país de registro existente entra na fila de
    // duplicados em vez de duplicar em silêncio.
    const tabela = entidade === "ativo" ? "offshore_ativos" : "offshore_projetos";
    const gemeo = await env.DB.prepare(
      `SELECT id FROM ${tabela}
       WHERE nome_norm = ? AND pais = ? AND mesclado_em_id IS NULL
       ORDER BY criado_em LIMIT 1`,
    ).bind(normalizarOffshore(nome), pais).first<Linha>();
    if (gemeo) {
      comandos.push(env.DB.prepare(
        `INSERT INTO offshore_duplicados
           (id, entidade_tipo, principal_id, secundario_id, motivo, estado,
            criado_em, atualizado_em)
         VALUES (?, ?, ?, ?, ?, 'pendente', ?, ?)
         ON CONFLICT(entidade_tipo, principal_id, secundario_id) DO NOTHING`,
      ).bind(crypto.randomUUID(), entidade, txt(gemeo.id), id,
        `Registro manual com mesmo nome no mesmo país (${nome}, ${pais}).`,
        agora, agora));
    }
    await env.DB.batch(comandos);
    return json({
      id,
      aviso: gemeo
        ? "Registro criado e enviado à fila de duplicados (mesmo nome/país)."
        : "Registro criado.",
    });
  }

  async function aplicarImportacao(
    env: EnvOffshore, ator: AtorOffshore, importacaoId: string,
    base: BaseOffshore, decisoes: Record<string, string>,
  ) {
    const agora = new Date().toISOString();
    const [existentes, projetosExistentes, coberturaExistente] = await Promise.all([
      todasLinhas(env, "offshore_ativos"),
      todasLinhas(env, "offshore_projetos"),
      todasLinhas(env, "offshore_cobertura"),
    ]);
    const conferencia = conferir(base, existentes, projetosExistentes, coberturaExistente);
    const antes = await snapshot(env);
    const comandos: D1Statement[] = [];
    const porChave = new Map(existentes.map((linha) => [txt(linha.chave), linha]));
    const idPorChave = new Map<string, string>();

    for (const ativo of base.ativos) {
      const existente = porChave.get(ativo.chave);
      const id = existente ? txt(existente.id) : crypto.randomUUID();
      idPorChave.set(ativo.chave, id);
      const manuais = existente ? listaJson(existente.campos_manuais_json) : [];
      const manterHub = decisoes[ativo.chave] === "manter-hub";
      const valores: Record<string, unknown> = {};
      for (const [campo, coluna] of COLUNAS_ATIVO) {
        valores[coluna] = manterHub && manuais.includes(campo as string) && existente
          ? existente[coluna] : ativo[campo];
      }
      const manuaisDepois = manterHub
        ? manuais
        : manuais.filter((campo) => CAMPOS_COMERCIAIS.includes(campo));
      // Inativo manual só reativa se a decisão foi usar a planilha.
      const ativoDepois = existente && existente.ativo !== 1 &&
          manuais.includes("ativo") && manterHub
        ? 0 : 1;
      if (!existente) {
        const colunas = ["id", "chave", ...COLUNAS_ATIVO.map(([, c]) => c),
          "nome_norm", "operadora_norm", "tipo_norm", "status_grupo",
          "campos_manuais_json", "dados_originais_json", "ativo",
          "ultima_importacao_id", "criado_em", "atualizado_em"];
        comandos.push(env.DB.prepare(
          `INSERT INTO offshore_ativos (${colunas.join(", ")})
           VALUES (${colunas.map(() => "?").join(", ")})`,
        ).bind(id, ativo.chave,
          ...COLUNAS_ATIVO.map(([, coluna]) => valores[coluna]),
          normalizarOffshore(ativo.nome), normalizarOffshore(ativo.operadora),
          tipoNormalizado(ativo.tipo), statusGrupo(ativo.status),
          JSON.stringify(manuaisDepois), JSON.stringify(ativo.dadosOriginais),
          1, importacaoId, agora, agora));
        comandos.push(historicoStmt(env, "ativo", id, "importado-novo", ator,
          agora, { depois: ativo.nome, importacaoId }));
      } else {
        const atribuicoes = COLUNAS_ATIVO.map(([, coluna]) => `${coluna} = ?`);
        comandos.push(env.DB.prepare(
          `UPDATE offshore_ativos SET ${atribuicoes.join(", ")},
             nome_norm = ?, operadora_norm = ?, tipo_norm = ?,
             status_grupo = ?, campos_manuais_json = ?,
             dados_originais_json = ?,
             ativo = CASE WHEN mesclado_em_id IS NULL THEN ? ELSE ativo END,
             ultima_importacao_id = ?, atualizado_em = ?
           WHERE id = ?`,
        ).bind(...COLUNAS_ATIVO.map(([, coluna]) => valores[coluna]),
          normalizarOffshore(txt(valores.nome)),
          normalizarOffshore(txt(valores.operadora)),
          tipoNormalizado(txt(valores.tipo)), statusGrupo(txt(valores.status)),
          JSON.stringify(manuaisDepois), JSON.stringify(ativo.dadosOriginais),
          ativoDepois, importacaoId, agora, id));
        // Histórico só quando o valor efetivo muda: manter-Hub repetido
        // não gera "alterado" a cada importação.
        const camposMudados = COLUNAS_ATIVO
          .filter(([, coluna]) =>
            txt(existente[coluna]) !== txt(valores[coluna]))
          .map(([campo]) => campo as string);
        if (camposMudados.length > 0 || existente.ativo !== ativoDepois) {
          comandos.push(historicoStmt(env, "ativo", id, "importado-alterado",
            ator, agora, {
              depois: camposMudados.join(", ") ||
                "reativado pela planilha",
              importacaoId,
            }));
        }
      }
      const efetivo: AtivoPlanilha = { ...ativo };
      for (const [campo, coluna] of COLUNAS_ATIVO) {
        (efetivo as unknown as Record<string, unknown>)[campo] =
          valores[coluna];
      }
      comandos.push(...confiancaStmts(env, id, efetivo, agora));
      if (efetivo.fonteNome) {
        comandos.push(env.DB.prepare(
          `INSERT INTO offshore_fontes
             (id, nome, url, tipo, ultima_validacao, ativo, criado_em, atualizado_em)
           VALUES (?, ?, ?, ?, ?, 1, ?, ?)
           ON CONFLICT(nome, url) DO UPDATE SET
             tipo = excluded.tipo, ultima_validacao = excluded.ultima_validacao,
             ativo = 1, atualizado_em = excluded.atualizado_em`,
        ).bind(crypto.randomUUID(), efetivo.fonteNome, efetivo.fonteUrl,
          tipoFonte(efetivo.fonteNome, efetivo.fonteUrl),
          efetivo.ultimaValidacao, agora, agora));
      }
    }
    const chavesNovas = new Set(base.ativos.map((ativo) => ativo.chave));
    for (const linha of existentes) {
      const protegido = listaJson(linha.campos_manuais_json)
        .includes("ativo") &&
        decisoes[txt(linha.chave)] !== "usar-planilha";
      if (linha.ativo === 1 && !linha.mesclado_em_id && !protegido &&
          !chavesNovas.has(txt(linha.chave)) &&
          !txt(linha.chave).startsWith("manual:")) {
        comandos.push(env.DB.prepare(
          `UPDATE offshore_ativos SET ativo = 0, ultima_importacao_id = ?,
             atualizado_em = ? WHERE id = ?`,
        ).bind(importacaoId, agora, txt(linha.id)));
        comandos.push(historicoStmt(env, "ativo", txt(linha.id),
          "importado-removido-inativado", ator, agora,
          { antes: txt(linha.nome), importacaoId }));
      }
    }

    const projetoPorChave = new Map(
      projetosExistentes.map((linha) => [txt(linha.chave), linha]));
    const idProjetoPorChave = new Map<string, string>();
    const COLUNAS_PROJETO_APLICAR: [keyof ProjetoPlanilha, string][] = [
      ["nome", "nome"], ["pais", "pais"], ["tipo", "tipo"],
      ["campo", "campo"], ["operadora", "operadora"], ["epc", "epc"],
      ["status", "status"], ["primeiroOleo", "primeiro_oleo"],
      ["acaoSugerida", "acao_sugerida"],
    ];
    for (const projeto of base.projetos) {
      const existente = projetoPorChave.get(projeto.chave);
      const id = existente ? txt(existente.id) : crypto.randomUUID();
      idProjetoPorChave.set(projeto.chave, id);
      const manuais = existente ? listaJson(existente.campos_manuais_json) : [];
      const manterHub = decisoes[projeto.chave] === "manter-hub";
      const valores: Record<string, unknown> = {};
      for (const [campo, coluna] of COLUNAS_PROJETO_APLICAR) {
        valores[coluna] = manterHub && manuais.includes(campo) && existente
          ? existente[coluna] : projeto[campo];
      }
      const manuaisDepois = manterHub
        ? manuais
        : manuais.filter((campo) => CAMPOS_COMERCIAIS.includes(campo));
      const ativoDepois = existente && existente.ativo !== 1 &&
          manuais.includes("ativo") && manterHub ? 0 : 1;
      if (!existente) {
        comandos.push(env.DB.prepare(
          `INSERT INTO offshore_projetos
             (id, chave, nome, nome_norm, pais, tipo, tipo_norm, campo,
              operadora, operadora_norm, epc, status, status_grupo,
              primeiro_oleo, acao_sugerida, dados_originais_json, ativo,
              ultima_importacao_id, criado_em, atualizado_em)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?)`,
        ).bind(id, projeto.chave, valores.nome,
          normalizarOffshore(txt(valores.nome)), valores.pais, valores.tipo,
          tipoNormalizado(txt(valores.tipo)), valores.campo,
          valores.operadora, normalizarOffshore(txt(valores.operadora)),
          valores.epc, valores.status, statusGrupo(txt(valores.status)),
          valores.primeiro_oleo, valores.acao_sugerida,
          JSON.stringify(projeto.dadosOriginais),
          importacaoId, agora, agora));
        comandos.push(historicoStmt(env, "projeto", id, "importado-novo",
          ator, agora, { depois: projeto.nome, importacaoId }));
      } else {
        comandos.push(env.DB.prepare(
          `UPDATE offshore_projetos SET nome = ?, nome_norm = ?, pais = ?,
             tipo = ?, tipo_norm = ?, campo = ?, operadora = ?,
             operadora_norm = ?, epc = ?, status = ?, status_grupo = ?,
             primeiro_oleo = ?, acao_sugerida = ?, dados_originais_json = ?,
             campos_manuais_json = ?,
             ativo = CASE WHEN mesclado_em_id IS NULL THEN ? ELSE ativo END,
             ultima_importacao_id = ?, atualizado_em = ? WHERE id = ?`,
        ).bind(valores.nome, normalizarOffshore(txt(valores.nome)),
          valores.pais, valores.tipo, tipoNormalizado(txt(valores.tipo)),
          valores.campo, valores.operadora,
          normalizarOffshore(txt(valores.operadora)), valores.epc,
          valores.status, statusGrupo(txt(valores.status)),
          valores.primeiro_oleo, valores.acao_sugerida,
          JSON.stringify(projeto.dadosOriginais),
          JSON.stringify(manuaisDepois), ativoDepois,
          importacaoId, agora, id));
        const mudou = COLUNAS_PROJETO_APLICAR.some(([, coluna]) =>
          txt(existente[coluna]) !== txt(valores[coluna]));
        if (mudou || existente.ativo !== ativoDepois) {
          comandos.push(historicoStmt(env, "projeto", id,
            "importado-alterado", ator, agora,
            { depois: projeto.nome, importacaoId }));
        }
      }
    }
    const chavesProjeto = new Set(base.projetos.map((p) => p.chave));
    for (const linha of projetosExistentes) {
      const protegido = listaJson(linha.campos_manuais_json)
        .includes("ativo") &&
        decisoes[txt(linha.chave)] !== "usar-planilha";
      if (linha.ativo === 1 && !linha.mesclado_em_id && !protegido &&
          !chavesProjeto.has(txt(linha.chave)) &&
          !txt(linha.chave).startsWith("manual:")) {
        comandos.push(env.DB.prepare(
          `UPDATE offshore_projetos SET ativo = 0, ultima_importacao_id = ?,
             atualizado_em = ? WHERE id = ?`,
        ).bind(importacaoId, agora, txt(linha.id)));
        comandos.push(historicoStmt(env, "projeto", txt(linha.id),
          "importado-removido-inativado", ator, agora,
          { antes: txt(linha.nome), importacaoId }));
      }
    }

    const coberturaPorPais = new Map(
      coberturaExistente.map((linha) => [txt(linha.pais), linha]));
    for (const item of base.cobertura) {
      const existente = coberturaPorPais.get(item.pais);
      if (!existente) {
        comandos.push(env.DB.prepare(
          `INSERT INTO offshore_cobertura
             (id, pais, situacao, base_inicial, lacuna,
              prioridade_investigacao, dados_originais_json, ativo,
              ultima_importacao_id, criado_em, atualizado_em)
           VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?)`,
        ).bind(crypto.randomUUID(), item.pais, item.situacao, item.baseInicial,
          item.lacuna, item.prioridadeInvestigacao,
          JSON.stringify(item.dadosOriginais), importacaoId, agora, agora));
      } else {
        comandos.push(env.DB.prepare(
          `UPDATE offshore_cobertura SET situacao = ?, base_inicial = ?,
             lacuna = ?, prioridade_investigacao = ?,
             dados_originais_json = ?, ativo = 1,
             ultima_importacao_id = ?, atualizado_em = ? WHERE id = ?`,
        ).bind(item.situacao, item.baseInicial, item.lacuna,
          item.prioridadeInvestigacao, JSON.stringify(item.dadosOriginais),
          importacaoId, agora, txt(existente.id)));
      }
    }
    const paises = new Set(base.cobertura.map((item) => item.pais));
    for (const linha of coberturaExistente) {
      if (linha.ativo === 1 && !paises.has(txt(linha.pais))) {
        comandos.push(env.DB.prepare(
          `UPDATE offshore_cobertura SET ativo = 0, atualizado_em = ?
           WHERE id = ?`,
        ).bind(agora, txt(linha.id)));
      }
    }

    for (const par of duplicadosPotenciais(base.ativos)) {
      const principalId = idPorChave.get(par.chaveA);
      const secundarioId = idPorChave.get(par.chaveB);
      if (!principalId || !secundarioId) continue;
      const ativoA = base.ativos.find((a) => a.chave === par.chaveA);
      const ativoB = base.ativos.find((a) => a.chave === par.chaveB);
      comandos.push(env.DB.prepare(
        `INSERT INTO offshore_duplicados
           (id, entidade_tipo, principal_id, secundario_id, motivo, estado,
            snapshot_principal_json, snapshot_secundario_json,
            criado_em, atualizado_em)
         VALUES (?, 'ativo', ?, ?, ?, 'pendente', ?, ?, ?, ?)
         ON CONFLICT(entidade_tipo, principal_id, secundario_id) DO NOTHING`,
      ).bind(crypto.randomUUID(), principalId, secundarioId, par.motivo,
        JSON.stringify(ativoA ?? {}), JSON.stringify(ativoB ?? {}), agora, agora));
    }

    for (const par of duplicadosPotenciais(base.projetos)) {
      const principalId = idProjetoPorChave.get(par.chaveA);
      const secundarioId = idProjetoPorChave.get(par.chaveB);
      if (!principalId || !secundarioId) continue;
      comandos.push(env.DB.prepare(
        `INSERT INTO offshore_duplicados
           (id, entidade_tipo, principal_id, secundario_id, motivo, estado,
            snapshot_principal_json, snapshot_secundario_json,
            criado_em, atualizado_em)
         VALUES (?, 'projeto', ?, ?, ?, 'pendente', ?, ?, ?, ?)
         ON CONFLICT(entidade_tipo, principal_id, secundario_id) DO NOTHING`,
      ).bind(crypto.randomUUID(), principalId, secundarioId, par.motivo,
        JSON.stringify(base.projetos.find((p) => p.chave === par.chaveA) ?? {}),
        JSON.stringify(base.projetos.find((p) => p.chave === par.chaveB) ?? {}),
        agora, agora));
    }

    comandos.push(env.DB.prepare(
      `UPDATE offshore_importacoes SET estado = 'concluida',
         concluido_em = ?, data_referencia = ?, totais_json = ?,
         snapshot_antes_json = ? WHERE id = ?`,
    ).bind(agora, base.dataReferencia,
      JSON.stringify({ ...conferencia, metodologia: base.metodologia, decisoes }),
      JSON.stringify(antes), importacaoId));
    comandos.push(env.DB.prepare(
      "DELETE FROM offshore_importacao_partes WHERE importacao_id = ?",
    ).bind(importacaoId));
    await env.DB.batch(comandos);
    const depois = await snapshot(env);
    await env.DB.prepare(
      "UPDATE offshore_importacoes SET snapshot_depois_json = ? WHERE id = ?",
    ).bind(JSON.stringify(depois), importacaoId).run();
    return conferencia;
  }

  async function importar(
    request: Request, env: EnvOffshore, ator: AtorOffshore, resto: string,
  ) {
    if (nivel(ator) !== "admin") {
      return erro("Só o administrador importa a planilha offshore.", 403);
    }
    if (resto === "/importar/iniciar") {
      const corpo = await lerCorpo(request);
      if (corpo instanceof Response) return corpo;
      if (!Number.isInteger(corpo.totalPartes) ||
          (corpo.totalPartes as number) < 1 ||
          (corpo.totalPartes as number) > 100) {
        return erro("Planilha grande demais para importar em partes.", 400);
      }
      const importacaoId = crypto.randomUUID();
      const agora = new Date().toISOString();
      await env.DB.batch([
        env.DB.prepare(
          `UPDATE offshore_importacoes SET estado = 'cancelada'
           WHERE estado = 'preparando'`,
        ).bind(),
        env.DB.prepare("DELETE FROM offshore_importacao_partes").bind(),
        env.DB.prepare(
          `INSERT INTO offshore_importacoes
             (id, arquivo_nome, estado, iniciado_por, iniciado_em, totais_json)
           VALUES (?, ?, 'preparando', ?, ?, ?)`,
        ).bind(importacaoId, txt(corpo.arquivoNome).slice(0, 200), ator.id,
          agora, JSON.stringify({ totalPartes: corpo.totalPartes })),
      ]);
      return json({ importacaoId });
    }
    const corpo = await lerCorpo(request, LIMITE_PARTE);
    if (corpo instanceof Response) return corpo;
    const importacaoId = txt(corpo.importacaoId);
    const importacao = await env.DB.prepare(
      "SELECT * FROM offshore_importacoes WHERE id = ?",
    ).bind(importacaoId).first<Linha>();
    if (!importacao) return erro("Importação não encontrada. Comece de novo.", 404);

    if (resto === "/importar/partes") {
      if (txt(importacao.estado) !== "preparando") {
        return erro("Esta importação já foi encerrada.", 409);
      }
      const totalPartes = Number(
        objetoJson(importacao.totais_json).totalPartes ?? 0);
      if (!Number.isInteger(corpo.numero) || (corpo.numero as number) < 0 ||
          (totalPartes > 0 && (corpo.numero as number) >= totalPartes) ||
          (corpo.numero as number) > 100 ||
          typeof corpo.bloco !== "object" || corpo.bloco === null ||
          Array.isArray(corpo.bloco)) {
        return erro("Parte da planilha inválida.", 400);
      }
      await env.DB.prepare(
        `INSERT INTO offshore_importacao_partes (importacao_id, numero, bloco)
         VALUES (?, ?, ?)
         ON CONFLICT(importacao_id, numero) DO UPDATE SET bloco = excluded.bloco`,
      ).bind(importacaoId, corpo.numero, JSON.stringify(corpo.bloco)).run();
      return json({ recebida: corpo.numero });
    }
    if (resto === "/importar/cancelar") {
      if (txt(importacao.estado) === "concluida") {
        return json({ jaConcluida: true });
      }
      await env.DB.batch([
        env.DB.prepare(
          "DELETE FROM offshore_importacao_partes WHERE importacao_id = ?",
        ).bind(importacaoId),
        env.DB.prepare(
          `UPDATE offshore_importacoes SET estado = 'cancelada' WHERE id = ?`,
        ).bind(importacaoId),
      ]);
      return json({ cancelada: true });
    }
    if (resto === "/importar/confirmar" &&
        txt(importacao.estado) === "concluida") {
      return json({ jaConcluida: true });
    }
    const totalPartes = Number(
      objetoJson(importacao.totais_json).totalPartes ?? 0);
    if (totalPartes > 0) {
      const { results: numeros } = await env.DB.prepare(
        `SELECT numero FROM offshore_importacao_partes
         WHERE importacao_id = ? ORDER BY numero`,
      ).bind(importacaoId).all<Linha>();
      const completo = numeros.length === totalPartes &&
        numeros.every((linha, indice) => Number(linha.numero) === indice);
      if (!completo) {
        return erro(
          `Faltam partes da planilha (${numeros.length} de ` +
          `${totalPartes} recebidas). Envie o arquivo inteiro de novo; ` +
          "nada foi importado.",
          409,
        );
      }
    }
    const base = await lerBaseEmPreparo(env, importacaoId);
    if (!base) return erro("Nenhuma parte recebida. Envie a planilha de novo.", 409);
    const problema = validarBaseOffshore(base);
    if (problema) return erro(`${problema} Nada foi importado.`, 400);
    const [existentes, projetosExistentes, coberturaExistente] = await Promise.all([
      todasLinhas(env, "offshore_ativos"),
      todasLinhas(env, "offshore_projetos"),
      todasLinhas(env, "offshore_cobertura"),
    ]);
    const conferencia = conferir(
      base, existentes, projetosExistentes, coberturaExistente);
    if (resto === "/importar/conferir") {
      return json({
        conferencia,
        conferenciaHash: await hashConferencia(base, conferencia),
      });
    }
    if (resto === "/importar/confirmar") {
      if (txt(importacao.estado) === "concluida") {
        return json({ jaConcluida: true });
      }
      if (txt(importacao.estado) !== "preparando") {
        return erro("Esta importação já foi encerrada. Comece de novo.", 409);
      }
      if (corpo.confirmado !== true) {
        return erro(
          "Confirme explicitamente a conferência para gravar. Nada foi importado.",
          400,
        );
      }
      if (txt(corpo.conferenciaHash) !==
          await hashConferencia(base, conferencia)) {
        return erro(
          "A planilha ou o banco mudou depois da conferência. " +
          "Confira de novo antes de confirmar; nada foi importado.",
          409,
        );
      }
      if (conferencia.exigeConfirmacaoRemocao &&
          corpo.confirmacaoRemocao !== true) {
        return erro(
          `A planilha remove ${conferencia.percentualRemocao}% dos ativos ` +
          "ativos (acima de 20%). Confirme a remoção separadamente; " +
          "nada foi importado.",
          409,
        );
      }
      const decisoes = (typeof corpo.decisoesConflito === "object" &&
        corpo.decisoesConflito !== null
        ? corpo.decisoesConflito : {}) as Record<string, string>;
      const semDecisao = conferencia.conflitos.filter((item) =>
        decisoes[item.chave] !== "manter-hub" &&
        decisoes[item.chave] !== "usar-planilha");
      if (semDecisao.length > 0) {
        return erro(
          `Há ${semDecisao.length} conflito(s) com edição manual sem decisão ` +
          "(manter Hub ou usar planilha). Nada foi importado.",
          409,
        );
      }
      const aplicada = await aplicarImportacao(
        env, ator, importacaoId, base, decisoes);
      return json({
        aviso: "Base offshore atualizada a partir da planilha conferida.",
        conferencia: aplicada,
      });
    }
    return erro("Rota de API não encontrada.", 404);
  }

  async function reverter(
    request: Request, env: EnvOffshore, ator: AtorOffshore,
  ) {
    if (nivel(ator) !== "admin") {
      return erro("Só o administrador reverte importação.", 403);
    }
    const corpo = await lerCorpo(request);
    if (corpo instanceof Response) return corpo;
    if (corpo.confirmado !== true) {
      return erro("Confirme explicitamente a reversão.", 400);
    }
    const importacao = await env.DB.prepare(
      "SELECT * FROM offshore_importacoes WHERE id = ?",
    ).bind(txt(corpo.importacaoId)).first<Linha>();
    if (!importacao || txt(importacao.estado) !== "concluida") {
      return erro("Importação concluída não encontrada para reverter.", 404);
    }
    const ultima = await env.DB.prepare(
      `SELECT id FROM offshore_importacoes WHERE estado = 'concluida'
       ORDER BY concluido_em DESC LIMIT 1`,
    ).bind().first<Linha>();
    if (!ultima || txt(ultima.id) !== txt(importacao.id)) {
      return erro("Só a última importação concluída pode ser revertida.", 409);
    }
    // Snapshot ausente/corrompido (ex.: importação vinda de backup, que
    // não carrega snapshot) nunca vira "apagar tudo": bloqueia.
    let antesBruto: unknown = null;
    let depoisBruto: unknown = null;
    try {
      antesBruto = JSON.parse(txt(importacao.snapshot_antes_json) || "null");
    } catch { antesBruto = null; }
    try {
      depoisBruto = JSON.parse(txt(importacao.snapshot_depois_json) || "null");
    } catch { depoisBruto = null; }
    const antes = snapshotValido(antesBruto);
    const depois = snapshotValido(depoisBruto);
    if (!antes || !depois) {
      return erro(
        "Esta importação não tem snapshot íntegro para reverter " +
        "(importação restaurada de backup não carrega snapshot). " +
        "Nada foi revertido.",
        409,
      );
    }
    // Qualquer mudança posterior — edição, mesclagem, restauração de
    // backup, outra importação — diverge do snapshot_depois e bloqueia,
    // mesmo sem linha nova no histórico.
    const atual = await snapshot(env);
    if (snapshotCanonico(atual) !== snapshotCanonico(depois)) {
      return erro(
        "Houve mudança depois desta importação; reverter apagaria esse " +
        "trabalho. Nada foi revertido.",
        409,
      );
    }
    const comandos: D1Statement[] = [];
    for (const tabela of [...TABELAS_SNAPSHOT].reverse()) {
      comandos.push(env.DB.prepare(`DELETE FROM ${tabela}`).bind());
    }
    for (const tabela of TABELAS_SNAPSHOT) {
      for (const linha of antes[tabela] ?? []) {
        const colunas = Object.keys(linha);
        comandos.push(env.DB.prepare(
          `INSERT INTO ${tabela} (${colunas.join(", ")})
           VALUES (${colunas.map(() => "?").join(", ")})`,
        ).bind(...colunas.map((coluna) => linha[coluna])));
      }
    }
    const agora = new Date().toISOString();
    comandos.push(env.DB.prepare(
      `UPDATE offshore_importacoes SET estado = 'revertida',
         revertido_por = ?, revertido_em = ? WHERE id = ?`,
    ).bind(ator.id, agora, txt(importacao.id)));
    comandos.push(historicoStmt(env, "importacao", txt(importacao.id),
      "importacao-revertida", ator, agora,
      { importacaoId: txt(importacao.id) }));
    await env.DB.batch(comandos);
    return json({ aviso: "Importação revertida para o estado anterior." });
  }

  async function decidirDuplicado(
    request: Request, env: EnvOffshore, ator: AtorOffshore,
    id: string, acao: "mesclar" | "rejeitar",
  ) {
    if (nivel(ator) !== "admin") {
      return erro("Só o administrador decide duplicados.", 403);
    }
    const corpo = await lerCorpo(request);
    if (corpo instanceof Response) return corpo;
    const justificativa = txt(corpo.justificativa).trim();
    if (justificativa.length < 3) {
      return erro("Justificativa é obrigatória para decidir o duplicado.", 400);
    }
    const duplicado = await env.DB.prepare(
      "SELECT * FROM offshore_duplicados WHERE id = ?",
    ).bind(id).first<Linha>();
    if (!duplicado) return erro("Duplicado não encontrado.", 404);
    if (txt(duplicado.estado) !== "pendente") {
      return erro("Este duplicado já foi decidido.", 409);
    }
    const agora = new Date().toISOString();
    if (acao === "rejeitar") {
      await env.DB.batch([
        env.DB.prepare(
          `UPDATE offshore_duplicados SET estado = 'rejeitado',
             justificativa = ?, decidido_por = ?, decidido_em = ?,
             atualizado_em = ? WHERE id = ?`,
        ).bind(justificativa, ator.id, agora, agora, id),
        historicoStmt(env, txt(duplicado.entidade_tipo),
          txt(duplicado.principal_id), "duplicado-rejeitado", ator, agora,
          { depois: justificativa }),
      ]);
      return json({ aviso: "Duplicado rejeitado; os dois registros ficam." });
    }
    const entidade = txt(duplicado.entidade_tipo) === "projeto"
      ? "projeto" : "ativo";
    const tabela = entidade === "ativo" ? "offshore_ativos" : "offshore_projetos";
    const principalEscolhido = txt(corpo.principalId) ||
      txt(duplicado.principal_id);
    const ids = [txt(duplicado.principal_id), txt(duplicado.secundario_id)];
    if (!ids.includes(principalEscolhido)) {
      return erro("Principal escolhido não faz parte deste par.", 400);
    }
    const secundarioId = ids.find((item) => item !== principalEscolhido) ?? "";
    const [principal, secundario] = await Promise.all([
      env.DB.prepare(`SELECT * FROM ${tabela} WHERE id = ?`)
        .bind(principalEscolhido).first<Linha>(),
      env.DB.prepare(`SELECT * FROM ${tabela} WHERE id = ?`)
        .bind(secundarioId).first<Linha>(),
    ]);
    if (!principal || !secundario) return erro("Registro do par não encontrado.", 404);
    if (principalEscolhido === secundarioId) {
      return erro("Principal e secundário são o mesmo registro.", 400);
    }
    if (principal.mesclado_em_id || secundario.mesclado_em_id) {
      return erro(
        "Um dos registros já foi mesclado em outro; rejeite este par " +
        "ou decida o par do principal atual.",
        409,
      );
    }
    if (principal.ativo !== 1) {
      return erro(
        "O principal escolhido está inativo; reative-o antes de mesclar " +
        "ou escolha o outro como principal.",
        409,
      );
    }
    const campos = (typeof corpo.campos === "object" && corpo.campos !== null
      ? corpo.campos : {}) as Record<string, string>;
    const colunasPermitidas = entidade === "ativo"
      ? COLUNAS_ATIVO.map(([, coluna]) => coluna)
      : ["nome", "pais", "tipo", "campo", "operadora", "epc", "status",
        "primeiro_oleo", "acao_sugerida", "fonte_nome", "fonte_url"];
    const campoDaColuna: Record<string, string> = entidade === "ativo"
      ? Object.fromEntries(COLUNAS_ATIVO.map(([campo, coluna]) =>
        [coluna, campo as string]))
      : { nome: "nome", pais: "pais", tipo: "tipo", campo: "campo",
        operadora: "operadora", epc: "epc", status: "status",
        primeiro_oleo: "primeiroOleo", acao_sugerida: "acaoSugerida",
        fonte_nome: "fonteNome", fonte_url: "fonteUrl" };
    for (const coluna of Object.keys(campos)) {
      if (!colunasPermitidas.includes(coluna)) {
        return erro(`Campo não permitido na mesclagem: ${coluna}.`, 400);
      }
    }
    // Fonte anda junta: escolher nome do secundário sem a URL dele
    // deixaria nome de um com link do outro.
    if (campos.fonte_nome === "secundario" &&
        campos.fonte_url === undefined &&
        colunasPermitidas.includes("fonte_url")) {
      campos.fonte_url = "secundario";
    }
    const comandos: D1Statement[] = [];
    const atribuicoes: string[] = [];
    const valores: unknown[] = [];
    const copiados: string[] = [];
    const resultado: Record<string, unknown> = { ...principal };
    for (const coluna of colunasPermitidas) {
      const escolha = campos[coluna];
      if (escolha === "secundario" &&
          txt(principal[coluna]) !== txt(secundario[coluna])) {
        atribuicoes.push(`${coluna} = ?`);
        valores.push(secundario[coluna]);
        copiados.push(campoDaColuna[coluna]);
        resultado[coluna] = secundario[coluna];
      } else if (escolha !== undefined && escolha !== "principal" &&
          escolha !== "secundario") {
        return erro(`Escolha inválida para ${coluna}.`, 400);
      }
    }
    // Normas derivadas acompanham o campo copiado (lista/filtro certos).
    if (copiados.includes("nome")) {
      atribuicoes.push("nome_norm = ?");
      valores.push(normalizarOffshore(txt(resultado.nome)));
    }
    if (copiados.includes("operadora")) {
      atribuicoes.push("operadora_norm = ?");
      valores.push(normalizarOffshore(txt(resultado.operadora)));
    }
    if (copiados.includes("tipo")) {
      atribuicoes.push("tipo_norm = ?");
      valores.push(tipoNormalizado(txt(resultado.tipo)));
    }
    if (copiados.includes("status")) {
      atribuicoes.push("status_grupo = ?");
      valores.push(statusGrupo(txt(resultado.status)));
    }
    // Comercial campo a campo: só preenche o que o principal não tem,
    // sem apagar próxima ação/observação já registradas nele.
    const comercial: [string, string][] = [
      ["prioridade_manual", "prioridadeManual"],
      ["justificativa_manual", "justificativaManual"],
      ["proxima_acao", "proximaAcao"], ["observacoes", "observacoes"],
    ];
    const manuaisPrincipal = new Set(
      listaJson(principal.campos_manuais_json));
    const manuaisSecundario = listaJson(secundario.campos_manuais_json);
    for (const [coluna, campo] of comercial) {
      const vazioPrincipal = coluna === "prioridade_manual"
        ? txt(principal[coluna]) === "Não avaliada"
        : !txt(principal[coluna]).trim();
      const temSecundario = coluna === "prioridade_manual"
        ? txt(secundario[coluna]) !== "Não avaliada"
        : Boolean(txt(secundario[coluna]).trim());
      if (vazioPrincipal && temSecundario) {
        atribuicoes.push(`${coluna} = ?`);
        valores.push(secundario[coluna]);
        if (manuaisSecundario.includes(campo)) manuaisPrincipal.add(campo);
      }
    }
    // Campo manual copiado continua manual no principal.
    for (const campo of copiados) {
      if (manuaisSecundario.includes(campo)) manuaisPrincipal.add(campo);
    }
    atribuicoes.push("campos_manuais_json = ?");
    valores.push(JSON.stringify([...manuaisPrincipal]));
    comandos.push(env.DB.prepare(
      `UPDATE ${tabela} SET ${atribuicoes.join(", ")}, atualizado_em = ?
       WHERE id = ?`,
    ).bind(...valores, agora, principalEscolhido));
    // Confiança de campo copiado vem do secundário (a do principal
    // descrevia o valor antigo); demais campos preservam o que falta.
    for (const campo of copiados) {
      comandos.push(env.DB.prepare(
        `DELETE FROM offshore_campo_confianca
         WHERE entidade_tipo = ? AND entidade_id = ? AND campo = ?`,
      ).bind(entidade, principalEscolhido, campo));
      comandos.push(env.DB.prepare(
        `INSERT INTO offshore_campo_confianca
           (id, entidade_tipo, entidade_id, campo, nivel, fonte_id,
            fonte_nome, fonte_url, data_validacao, observacao, criado_em,
            atualizado_em)
         SELECT lower(hex(randomblob(16))), entidade_tipo, ?, campo, nivel,
                fonte_id, fonte_nome, fonte_url, data_validacao,
                observacao || ' (preservado da mesclagem)', ?, ?
         FROM offshore_campo_confianca
         WHERE entidade_tipo = ? AND entidade_id = ? AND campo = ?`,
      ).bind(principalEscolhido, agora, agora, entidade, secundarioId,
        campo));
    }
    comandos.push(env.DB.prepare(
      `UPDATE ${tabela} SET ativo = 0, mesclado_em_id = ?, atualizado_em = ?
       WHERE id = ?`,
    ).bind(principalEscolhido, agora, secundarioId));
    // Fontes/confiança do secundário são preservadas no principal quando
    // o campo ainda não existe lá; nada é apagado fisicamente.
    comandos.push(env.DB.prepare(
      `INSERT INTO offshore_campo_confianca
         (id, entidade_tipo, entidade_id, campo, nivel, fonte_id, fonte_nome,
          fonte_url, data_validacao, observacao, criado_em, atualizado_em)
       SELECT lower(hex(randomblob(16))), entidade_tipo, ?, campo, nivel,
              fonte_id, fonte_nome, fonte_url, data_validacao,
              observacao || ' (preservado da mesclagem)', ?, ?
       FROM offshore_campo_confianca
       WHERE entidade_tipo = ? AND entidade_id = ?
         AND campo NOT IN (
           SELECT campo FROM offshore_campo_confianca
           WHERE entidade_tipo = ? AND entidade_id = ?)`,
    ).bind(principalEscolhido, agora, agora, entidade, secundarioId,
      entidade, principalEscolhido));
    comandos.push(env.DB.prepare(
      `UPDATE offshore_duplicados SET estado = 'mesclado',
         principal_id = ?, secundario_id = ?, decisao_json = ?,
         justificativa = ?, decidido_por = ?, decidido_em = ?,
         atualizado_em = ? WHERE id = ?`,
    ).bind(principalEscolhido, secundarioId,
      JSON.stringify({ campos }), justificativa, ator.id, agora, agora, id));
    comandos.push(historicoStmt(env, entidade, principalEscolhido,
      "duplicado-mesclado-principal", ator, agora, { depois: justificativa }));
    comandos.push(historicoStmt(env, entidade, secundarioId,
      "duplicado-mesclado-secundario", ator, agora,
      { depois: `Mesclado em ${txt(principal.nome)}. ${justificativa}` }));
    await env.DB.batch(comandos);
    return json({
      aviso: "Mesclagem concluída; o secundário saiu das listas e " +
        "continua rastreável no histórico.",
    });
  }

  return async function atenderInteligencia(
    request: Request, env: EnvOffshore, ator: AtorOffshore, resto: string,
  ): Promise<Response> {
    if (nivel(ator) === "nenhum") {
      return erro("Seu papel não acessa a Inteligência Offshore.", 403);
    }
    if (resto === "" && request.method === "GET") return listar(env, ator);
    if (resto === "/importar/reverter" && request.method === "POST") {
      return reverter(request, env, ator);
    }
    if (resto.startsWith("/importar/") && request.method === "POST") {
      return importar(request, env, ator, resto);
    }
    const duplicado = resto.match(/^\/duplicados\/([^/]+)\/(mesclar|rejeitar)$/);
    if (duplicado && request.method === "POST") {
      return decidirDuplicado(request, env, ator,
        decodeURIComponent(duplicado[1]),
        duplicado[2] as "mesclar" | "rejeitar");
    }
    const item = resto.match(/^\/(ativos|projetos)(?:\/([^/]+))?$/);
    if (item) {
      const entidade = item[1] === "ativos" ? "ativo" : "projeto";
      const id = item[2] ? decodeURIComponent(item[2]) : "";
      if (!id && request.method === "POST") {
        return criarManual(request, env, ator, entidade);
      }
      if (id && request.method === "GET") return detalhe(env, entidade, id);
      if (id && request.method === "PATCH") {
        return editar(request, env, ator, entidade, id);
      }
      if (id && request.method === "DELETE") {
        if (nivel(ator) !== "admin") {
          return erro("Só o administrador inativa registro.", 403);
        }
        const corpo = await lerCorpo(request);
        if (corpo instanceof Response) return corpo;
        const tabela = entidade === "ativo"
          ? "offshore_ativos" : "offshore_projetos";
        const agora = new Date().toISOString();
        const existente = await env.DB.prepare(
          `SELECT campos_manuais_json, ativo, mesclado_em_id
           FROM ${tabela} WHERE id = ?`,
        ).bind(id).first<Linha>();
        if (!existente) return erro("Registro não encontrado.", 404);
        if (existente.mesclado_em_id) {
          return erro("Registro mesclado já está fora das listas.", 409);
        }
        const manuais = new Set(listaJson(existente.campos_manuais_json));
        manuais.add("ativo");
        await env.DB.batch([
          env.DB.prepare(
            `UPDATE ${tabela} SET ativo = 0, campos_manuais_json = ?,
               atualizado_em = ? WHERE id = ?`,
          ).bind(JSON.stringify([...manuais]), agora, id),
          ...(existente.ativo === 1
            ? [historicoStmt(env, entidade, id, "inativado", ator, agora)]
            : []),
        ]);
        return json({ aviso: "Registro inativado (sem apagar o histórico)." });
      }
    }
    return erro("Rota de API não encontrada.", 404);
  };
}
