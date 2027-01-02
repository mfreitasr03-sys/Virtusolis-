import { foldText } from "./text";

/**
 * Inteligência Offshore: conversão e regras da planilha de ativos.
 * A planilha é uma base de trabalho, não um censo validado: placeholder
 * ("A confirmar", "Não verificado"...) nunca vira fato, agregado nunca
 * conta como ativo individual e duplicado nunca é mesclado sozinho.
 * A mesma conversão roda no navegador (leitura do .xlsx) e a validação
 * roda de novo no servidor antes de qualquer gravação.
 */

export const ABA_ATIVOS = "Ativos em operação";
export const ABA_PROJETOS = "Projetos e novas unidades";
export const ABA_COBERTURA = "Cobertura por país";
export const ABA_LEIA_ME = "Leia-me e metodologia";
const ABA_INTELIGENCIA = "Inteligência comercial";

export const CABECALHOS_ATIVOS = [
  "País", "Unidade / nome comercial", "Tipo de unidade",
  "Campo / desenvolvimento", "Operador do campo / ativo",
  "Operador O&M / proprietário da unidade", "Bacia / região",
  "Início da operação (ano)", "Anos em operação (estimativa)",
  "Status em 01/01/2027", "Capacidade nominal (bpd)", "Construtor / EPC",
  "Comprador / canal de fornecimento", "Frictape instalada?",
  "Produto Frictape", "Ano de instalação Frictape",
  "Próxima ação comercial", "Fonte principal", "URL fonte",
  "Confiança do registro", "Sigla ANP / ID regulatório",
  "Lâmina d'água (m)", "Latitude", "Longitude",
  "Capacidade petróleo (bpd)", "Capacidade gás (mil m³/d)",
  "Sistema de escoamento", "Proprietário / lessor da unidade",
  "Operador O&M da unidade", "Operador do campo (participação)",
  "Helideck?", "Tipo / fabricante de rede no helideck",
  "Responsável por integridade / manutenção", "Comprador técnico provável",
  "Comprador contratual provável", "EPC / estaleiro / integrador",
  "Vida operacional estimada até (ano)",
  "Status de descomissionamento / extensão",
  "Prioridade comercial sugerida", "Justificativa da prioridade",
  "Data da última validação",
] as const;

export const CABECALHOS_PROJETOS = [
  "País", "Projeto / unidade", "Tipo", "Campo / bloco", "Operador",
  "Construtor / EPC / integrador", "Status", "Primeiro óleo / previsão",
  "Ação comercial sugerida",
] as const;

export const CABECALHOS_COBERTURA = [
  "País", "Situação offshore considerada", "Base inicial nesta versão",
  "Lacuna / validação necessária", "Prioridade de investigação",
] as const;

export const PRIORIDADES_MANUAIS = [
  "Alta", "Média", "Baixa", "Não avaliada",
] as const;

export const NIVEIS_CONFIANCA = [
  "Confirmado", "Parcialmente confirmado", "Não verificado",
] as const;
type NivelConfianca = (typeof NIVEIS_CONFIANCA)[number];

export interface AtivoPlanilha {
  chave: string;
  tipoRegistro: "ativo" | "agregado";
  nome: string;
  pais: string;
  campo: string;
  operadora: string;
  om: string;
  proprietario: string;
  tipo: string;
  status: string;
  bacia: string;
  anoInicio: number | null;
  anosOperacao: number | null;
  sigla: string;
  capacidadeNominal: string;
  capacidadePetroleo: string;
  capacidadeGas: string;
  laminaAgua: string;
  latitude: string;
  longitude: string;
  escoamento: string;
  construtorEpc: string;
  compradorCanal: string;
  compradorTecnico: string;
  compradorContratual: string;
  responsavelIntegridade: string;
  frictapeInstalada: string;
  frictapeProduto: string;
  frictapeAno: string;
  helideck: string;
  helideckRede: string;
  vidaEstimadaAte: string;
  descomissionamento: string;
  fonteNome: string;
  fonteUrl: string;
  confiancaRegistro: string;
  ultimaValidacao: string;
  prioridadeSugerida: string;
  justificativaSugerida: string;
  proximaAcaoSugerida: string;
  dadosOriginais: Record<string, string>;
}

export interface ProjetoPlanilha {
  chave: string;
  nome: string;
  pais: string;
  tipo: string;
  campo: string;
  operadora: string;
  epc: string;
  status: string;
  primeiroOleo: string;
  acaoSugerida: string;
  dadosOriginais: Record<string, string>;
}

export interface CoberturaPlanilha {
  pais: string;
  situacao: string;
  baseInicial: string;
  lacuna: string;
  prioridadeInvestigacao: string;
  dadosOriginais: Record<string, string>;
}

export interface BaseOffshore {
  dataReferencia: string;
  metodologia: { chave: string; valor: string }[];
  ativos: AtivoPlanilha[];
  projetos: ProjetoPlanilha[];
  cobertura: CoberturaPlanilha[];
}

type ResultadoConversaoOffshore =
  | { ok: true; base: BaseOffshore }
  | { ok: false; erro: string };

type Celula = string | number | boolean | Date | null | undefined;

function texto(valor: unknown): string {
  if (valor === null || valor === undefined) return "";
  if (valor instanceof Date) return valor.toISOString().slice(0, 10);
  return String(valor).trim();
}

/** Nome comparável: sem acento, caixa baixa, espaços colapsados. */
export function normalizarOffshore(valor: string): string {
  return foldText(valor).replace(/\s+/g, " ").trim();
}

const PAISES_CANONICOS: Record<string, string> = {
  brasil: "brasil", brazil: "brasil", br: "brasil",
  argentina: "argentina", ar: "argentina",
  peru: "peru", pe: "peru",
  equador: "equador", ecuador: "equador", ec: "equador",
  colombia: "colombia", co: "colombia",
  guiana: "guiana", guyana: "guiana", gy: "guiana",
  suriname: "suriname", sr: "suriname",
  venezuela: "venezuela", ve: "venezuela",
  mexico: "mexico", mx: "mexico",
  "estados unidos": "estados unidos", usa: "estados unidos",
  eua: "estados unidos", us: "estados unidos",
  noruega: "noruega", norway: "noruega", no: "noruega",
  "reino unido": "reino unido", uk: "reino unido",
  angola: "angola", ao: "angola", nigeria: "nigeria", ng: "nigeria",
};

/** País comparável entre grafias (BR/Brazil/Brasil): só p/ detecção. */
export function paisCanonicoOffshore(pais: string): string {
  const norm = normalizarOffshore(pais);
  return PAISES_CANONICOS[norm] ?? norm;
}

/**
 * Identidade comparável sem pontuação (P-74 = P74, ABC-1 = ABC1):
 * serve para detectar candidato a duplicado/reconciliação, nunca
 * para fundir registros sozinho nem trocar a chave gravada.
 */
export function identidadeCanonicaOffshore(valor: string): string {
  return normalizarOffshore(valor).replace(/[^a-z0-9]/g, "");
}

const INICIOS_PLACEHOLDER = [
  "a confirmar", "a levantar", "a verificar", "a identificar", "a definir",
  "a apurar", "por confirmar", "por verificar", "por levantar",
  "a ser confirmado", "a ser confirmada", "a ser validado",
  "a ser validada", "nao confirmado", "nao confirmada",
  "nao validado", "nao validada",
  "nao verificado", "nao verificada", "nao informado", "nao informada",
  "nao consta", "nao identificado", "nao identificada",
  "nao disponivel", "nao ha informacao", "nao localizado",
  "nao localizada", "nao encontrado", "nao encontrada",
  "nao registrado", "nao registrada", "nao foi possivel",
  "sem informacao", "sem dados", "sem confirmacao", "sem registro",
  "em verificacao", "em levantamento", "em apuracao",
  "aguardando confirmacao", "aguardando verificacao",
  "incerto", "incerta", "desconhecido", "desconhecida",
  "indefinido", "indefinida", "pendente",
  "nao inferir", "consultar ", "ver ficha",
  "confirmar ", "validar ", "mapear ", "identificar ",
];
const TRECHOS_PLACEHOLDER = [
  "a confirmar", "a ser confirmad", "a ser validad", "nao confirmad",
  "nao validad", "nao verificad", "nao informad", "sem informacao",
  "sem dados", "sem confirmacao", "indefinid", "nao consta",
  "nao identificad", "nao disponivel", "nao ha informacao",
  "nao localizad", "nao encontrad", "nao registrad",
  "em verificacao", "em levantamento", "por confirmar",
  "aguardando confirmacao", "aguardando verificacao",
];
const PLACEHOLDERS_EXATOS = new Set([
  "—", "-", "–", "n/a", "na", "tbd", "?", "??", "nao avaliada",
  "nao avaliado", "sem informacao", "desconhecido", "desconhecida",
  "pendente", "nao informado", "nao informada", "nao verificado",
  "nao verificada", "nao confirmado", "nao confirmada", "nao validado",
  "nao validada", "sem dados", "indefinido", "indefinida",
  "nao consta", "nao identificado", "nao identificada", "nao disponivel",
  "nao ha informacao", "sem confirmacao", "em verificacao",
  "em levantamento", "por confirmar", "incerto", "incerta",
  "nao localizado", "nao localizada", "nao encontrado", "nao encontrada",
]);

/**
 * Placeholder da planilha é pendência, nunca fato confirmado. No
 * contexto de ação/justificativa, verbo de ação com destinatário
 * ("Confirmar com a operadora se há helideck") é plano registrado,
 * não placeholder; a incerteza declarada continua placeholder.
 */
export function ehPlaceholder(
  valor: string, contexto?: "acao",
): boolean {
  const norm = normalizarOffshore(valor);
  if (norm === "") return false;
  if (PLACEHOLDERS_EXATOS.has(norm)) return true;
  const incerteza = TRECHOS_PLACEHOLDER.some((trecho) =>
    norm.includes(trecho)) || /\bincert[oa]s?\b/.test(norm);
  if (contexto === "acao" && !incerteza &&
      /^(confirmar|validar|mapear|identificar|consultar|levantar|verificar|apurar)\b/
        .test(norm)) {
    return false;
  }
  return INICIOS_PLACEHOLDER.some((inicio) => norm.startsWith(inicio)) ||
    incerteza;
}

/** Vazio ou placeholder: nos dois casos não há fato registrado. */
export function ehAusente(valor: string, contexto?: "acao"): boolean {
  return !valor.trim() || ehPlaceholder(valor, contexto);
}

/** Campos do ativo que ainda são placeholder (pendência visível). */
export function placeholdersDoAtivo(ativo: AtivoPlanilha): string[] {
  const campos: [string, string][] = [
    ["Operador O&M", ativo.om], ["Proprietário", ativo.proprietario],
    ["Construtor / EPC", ativo.construtorEpc],
    ["Comprador / canal", ativo.compradorCanal],
    ["Frictape instalada", ativo.frictapeInstalada],
    ["Produto Frictape", ativo.frictapeProduto],
    ["Helideck", ativo.helideck], ["Rede do helideck", ativo.helideckRede],
    ["Responsável por integridade", ativo.responsavelIntegridade],
    ["Capacidade nominal", ativo.capacidadeNominal],
  ];
  return campos.filter(([, valor]) => ehAusente(valor)).map(([campo]) => campo);
}

export function ehAgregado(nome: string, tipo: string): boolean {
  const textoNorm = normalizarOffshore(`${nome} ${tipo}`);
  return /\bconjunto\b/.test(textoNorm) ||
    /\bgrupo\b/.test(textoNorm) ||
    /\bcomplexo\b/.test(textoNorm) ||
    textoNorm.includes("agregado") ||
    /\b(mais de )?\d+\s+(plataformas|fpsos|unidades|instalacoes)\b/
      .test(textoNorm) ||
    /\b(varias|multiplas|diversas)\s+(plataformas|fpsos|unidades)\b/
      .test(textoNorm) ||
    /\b(lote|frota) de\b/.test(textoNorm) ||
    textoNorm.includes("cadastro nominal pendente");
}

export function tipoNormalizado(tipo: string): string {
  const norm = normalizarOffshore(tipo);
  if (norm.includes("conjunto")) return "Conjunto (agregado)";
  if (norm.includes("fpso")) return "FPSO";
  if (norm.includes("semissubmersivel") || norm === "ss") return "Semissubmersível";
  if (norm.includes("tlp") || norm.includes("tension")) return "TLP";
  if (norm.includes("fixa") || norm.includes("jaqueta") || norm.includes("caisson")) {
    return "Plataforma fixa";
  }
  if (norm.includes("gas")) return "Plataforma de gás";
  if (norm.includes("producao")) return "Plataforma de produção";
  return ehAusente(tipo) ? "Não informado" : tipo.trim();
}

export function statusGrupo(status: string): string {
  const norm = normalizarOffshore(status);
  if (!norm || ehAusente(status)) {
    // Placeholder puro é ausência; placeholder com termo de estado
    // ("em operação, a confirmar") é incerteza, não fato nem ausência.
    return /operacao|producao|construcao|sancionad|comissionamento/
      .test(norm) ? "A confirmar" : "Não informado";
  }
  // Incerteza declarada em qualquer ponto derruba o fato.
  if (/\b(possivelmente|provavelmente|aparentemente|supostamente|incert[oa]s?)\b/
        .test(norm) ||
      norm.includes("a confirmar") || norm.includes("nao confirmad") ||
      norm.includes("sem confirmacao") || norm.includes("em verificacao") ||
      norm.includes("em levantamento") || norm.includes("por confirmar") ||
      norm.includes("nao verificad") || norm.includes("atividade reportada")) {
    return "A confirmar";
  }
  // Negação vale só na cláusula dela: "não em operação; em
  // construção" é construção, "em operação, não em produção" opera.
  const clausulas = norm.split(/[;.,]|\bmas\b|\bporem\b|\bcontudo\b/)
    .map((parte) => parte.trim()).filter(Boolean);
  const grupos: string[] = [];
  for (const clausula of clausulas) {
    const negacao = /\b(nao|nunca|sem|fora de|ainda nao)\b/.test(clausula);
    const negacaoInativo =
      /\b(nao|nunca)\b[^()]*\b(inativ\w*|desativad\w*|paralisad\w*|descomissionad\w*)\b/
        .test(clausula);
    if (/comissionamento|comissionando/.test(clausula) && !negacao) {
      grupos.push("Comissionamento");
    } else if (/pre[- ]?producao|pre[- ]?operacional|testes? de producao/
        .test(clausula) && !negacao) {
      grupos.push("Pré-produção");
    } else if (!negacaoInativo &&
        ((/\b(nao|sem|fora de|nunca)\b[^()]*\b(operacao|producao|operacional|ativo)\b/
          .test(clausula)) ||
          clausula.includes("inativ") || clausula.includes("desativad") ||
          clausula.includes("paralisad") ||
          clausula.includes("descomissionad") ||
          clausula.includes("fora de operacao"))) {
      grupos.push("Fora de operação");
    } else if (/\b(nao|sem|ainda nao)\b[^()]*\b(sancionad\w*|fid|construcao)\b/
          .test(clausula) ||
        clausula.includes("pre-construcao") ||
        clausula.includes("pre construcao")) {
      grupos.push("Projeto");
    } else if (clausula.includes("em operacao") && !negacao) {
      grupos.push("Em operação");
    } else if (clausula.includes("construcao") && !negacao) {
      grupos.push("Em construção");
    } else if ((clausula.includes("sancionad") ||
        /\bfid\b/.test(clausula)) && !negacao) {
      grupos.push("Projeto sancionado");
    } else if (clausula.includes("producao") && !negacao) {
      grupos.push("Em produção");
    } else if (clausula.includes("projeto") ||
        clausula.includes("desenvolvimento")) {
      grupos.push("Projeto");
    }
  }
  // Estado específico e atual vence negação genérica de outra cláusula.
  for (const grupo of ["Comissionamento", "Pré-produção", "Em construção",
    "Em operação", "Em produção", "Projeto sancionado", "Projeto",
    "Fora de operação"]) {
    if (grupos.includes(grupo)) return grupo;
  }
  return status.split("(")[0].trim();
}

const HOSTS_OFICIAIS = [
  "gov.br", "gob.ar", "gob.pe", "gob.ec", "gob.co", "anp.gov.br",
  "argentina.gob.ar", "anla.gov.co",
];
const HOSTS_OPERADORA = [
  "exxonmobil.com", "totalenergies.com", "totalenergies.com.ar",
  "totalenergies.sr", "sbmoffshore.com", "modec.com", "petroperu.com.pe",
  "eppetroecuador.ec", "petrobras.com.br",
];

export function tipoFonte(fonteNome: string, fonteUrl: string): string {
  let host = "";
  try {
    host = new URL(fonteUrl).hostname.toLowerCase();
  } catch {
    host = "";
  }
  // Nome da fonte sozinho não prova origem: "ANP" digitado sem URL
  // oficial é só um rótulo. Oficial/operadora exigem o host da URL.
  if (ehAusente(fonteNome)) return "desconhecida";
  if (HOSTS_OFICIAIS.some((h) => host === h || host.endsWith(`.${h}`))) {
    return "oficial";
  }
  if (HOSTS_OPERADORA.some((h) => host === h || host.endsWith(`.${h}`))) {
    return "operadora";
  }
  return fonteNome.trim() ? "setorial" : "desconhecida";
}

interface ConfiancaCampo {
  campo: string;
  nivel: NivelConfianca;
  fonteNome: string;
  fonteUrl: string;
  dataValidacao: string;
  observacao: string;
}

/**
 * Confiança por campo derivada da fonte e dos placeholders. Presença e
 * status vindos de lista oficial são confirmados; complemento sem
 * evidência própria (O&M, proprietário, helideck, Frictape) fica no
 * máximo Parcialmente confirmado. Prioridade sugerida é sugestão.
 */
export function confiancasDoAtivo(
  ativo: AtivoPlanilha,
  opcoes: { camposSemFontePropria?: string[] } = {},
): ConfiancaCampo[] {
  const tipo = tipoFonte(ativo.fonteNome, ativo.fonteUrl);
  const base = {
    fonteNome: ativo.fonteNome,
    fonteUrl: ativo.fonteUrl,
    dataValidacao: ativo.ultimaValidacao,
  };
  // Nome de fonte sem URL não eleva: sem endereço conferível, a
  // presença fica Não verificado mesmo com "ANP" digitado na célula.
  const temUrl = urlFonteValida(ativo.fonteUrl) &&
    Boolean((ativo.fonteUrl ?? "").trim()) &&
    !ehAusente(ativo.fonteNome ?? "") &&
    !ehPlaceholder(ativo.fonteUrl);
  // Fonte oficial confirma presença (nome) e status; campo, operadora,
  // tipo, sigla e todo o resto exigem evidência própria e ficam no
  // máximo Parcialmente confirmado com a fonte da linha.
  const nivelPresenca: NivelConfianca = tipo === "oficial" && temUrl
    ? "Confirmado"
    : temUrl
      ? "Parcialmente confirmado"
      : "Não verificado";
  const doComplemento = (valor: string, contexto?: "acao"): NivelConfianca =>
    ehAusente(valor ?? "", contexto) || !temUrl
      ? "Não verificado"
      : "Parcialmente confirmado";
  const doValor = (valor: string): NivelConfianca =>
    ehAusente(valor ?? "") ? "Não verificado" : nivelPresenca;
  // A confiança declarada na planilha é teto, nunca piso.
  const declarada = normalizarOffshore(ativo.confiancaRegistro ?? "");
  const teto: NivelConfianca =
    declarada.includes("parcial") || declarada.includes("media") ||
        declarada.includes("medio") || declarada.includes("preliminar") ||
        declarada.includes("nao totalmente")
      ? "Parcialmente confirmado"
      : ehPlaceholder(ativo.confiancaRegistro ?? "") ||
          declarada.includes("nao verificad") ||
          declarada.includes("nao confirmad") ||
          declarada.includes("nao validad") || declarada.includes("baixa") ||
          declarada.includes("baixo") || declarada.includes("fraca") ||
          declarada.includes("fraco") || declarada.includes("incerta") ||
          declarada.includes("incerto") ||
          declarada.includes("sem verificacao")
        ? "Não verificado"
        : "Confirmado";
  const ordem: Record<NivelConfianca, number> = {
    "Não verificado": 0, "Parcialmente confirmado": 1, "Confirmado": 2,
  };
  const semFonte = new Set(opcoes.camposSemFontePropria ?? []);
  const limitar = (campo: string, nivel: NivelConfianca): NivelConfianca => {
    // Campo copiado/mantido sem a fonte dele não herda o nível da
    // fonte do outro registro: rebaixa para no máximo parcial.
    const rebaixado = semFonte.has(campo) && nivel === "Confirmado"
      ? "Parcialmente confirmado" as NivelConfianca
      : nivel;
    return ordem[rebaixado] <= ordem[teto] ? rebaixado : teto;
  };
  const comp = (valor: string) => doComplemento(valor);
  // Todo campo exibido tem linha de confiança: campo sem linha não
  // pode aparecer como fato selado por omissão.
  const campos: [string, NivelConfianca, string][] = [
    ["nome", doValor(ativo.nome), "Presença na fonte da linha."],
    ["status", doValor(ativo.status), ativo.status],
    ["pais", comp(ativo.pais), ""],
    ["campo", comp(ativo.campo), ""],
    ["operadora", comp(ativo.operadora),
      "Operador do campo; não confundir com O&M da unidade."],
    ["tipo", comp(ativo.tipo), ""],
    ["sigla", comp(ativo.sigla), ""],
    ["bacia", comp(ativo.bacia), ""],
    ["anoInicio", ativo.anoInicio == null
      ? "Não verificado" : doComplemento(String(ativo.anoInicio)), ""],
    ["anosOperacao", ativo.anosOperacao == null
      ? "Não verificado" : doComplemento(String(ativo.anosOperacao)), ""],
    ["om", comp(ativo.om), "Exige contrato vigente da unidade."],
    ["proprietario", comp(ativo.proprietario),
      "Exige evidência própria de propriedade/locação."],
    ["capacidadeNominal", comp(ativo.capacidadeNominal), ""],
    ["capacidadePetroleo", comp(ativo.capacidadePetroleo), ""],
    ["capacidadeGas", comp(ativo.capacidadeGas), ""],
    ["laminaAgua", comp(ativo.laminaAgua), ""],
    ["latitude", comp(ativo.latitude), ""],
    ["longitude", comp(ativo.longitude), ""],
    ["escoamento", comp(ativo.escoamento), ""],
    ["construtorEpc", comp(ativo.construtorEpc), ""],
    ["compradorCanal", comp(ativo.compradorCanal), ""],
    ["compradorTecnico", comp(ativo.compradorTecnico), ""],
    ["compradorContratual", comp(ativo.compradorContratual), ""],
    ["responsavelIntegridade", comp(ativo.responsavelIntegridade), ""],
    ["frictapeInstalada", comp(ativo.frictapeInstalada),
      "Nenhuma instalação presumida sem evidência de fornecimento."],
    ["frictapeProduto", comp(ativo.frictapeProduto), ""],
    ["frictapeAno", comp(ativo.frictapeAno), ""],
    ["helideck", comp(ativo.helideck),
      "Sem evidência própria; não presumir helideck."],
    ["helideckRede", comp(ativo.helideckRede), ""],
    ["vidaEstimadaAte", comp(ativo.vidaEstimadaAte), ""],
    ["descomissionamento", comp(ativo.descomissionamento), ""],
    ["fonteNome", ehAusente(ativo.fonteNome) || !temUrl
      ? "Não verificado" : "Parcialmente confirmado", ""],
    ["confiancaRegistro", comp(ativo.confiancaRegistro), ""],
    ["ultimaValidacao", comp(ativo.ultimaValidacao), ""],
    ["prioridadeSugerida", comp(ativo.prioridadeSugerida),
      "Sugestão da planilha; a prioridade manual é da equipe."],
    ["justificativaSugerida",
      doComplemento(ativo.justificativaSugerida, "acao"),
      "Sugestão da planilha; a prioridade manual é da equipe."],
    ["proximaAcaoSugerida",
      doComplemento(ativo.proximaAcaoSugerida, "acao"),
      "Sugestão da planilha; a próxima ação manual é da equipe."],
  ];
  return campos.map(([campo, nivel, observacao]) => ({
    campo, nivel: limitar(campo, nivel), observacao, ...base,
  }));
}

/** Confiança dos campos exibidos do projeto (mesma regra do ativo). */
export function confiancasDoProjeto(projeto: {
  nome: string; pais: string; tipo: string; campo: string;
  operadora: string; epc: string; status: string; primeiroOleo: string;
  acaoSugerida: string; fonteNome: string; fonteUrl: string;
}): ConfiancaCampo[] {
  const tipo = tipoFonte(projeto.fonteNome, projeto.fonteUrl);
  const temUrl = urlFonteValida(projeto.fonteUrl) &&
    Boolean((projeto.fonteUrl ?? "").trim()) &&
    !ehAusente(projeto.fonteNome ?? "") &&
    !ehPlaceholder(projeto.fonteUrl ?? "");
  const presenca: NivelConfianca = tipo === "oficial" && temUrl
    ? "Confirmado"
    : temUrl ? "Parcialmente confirmado" : "Não verificado";
  const comp = (valor: string, contexto?: "acao"): NivelConfianca =>
    ehAusente(valor ?? "", contexto) || !temUrl
      ? "Não verificado" : "Parcialmente confirmado";
  const base = { fonteNome: projeto.fonteNome, fonteUrl: projeto.fonteUrl,
    dataValidacao: "" };
  const campos: [string, NivelConfianca][] = [
    ["nome", ehAusente(projeto.nome) ? "Não verificado" : presenca],
    ["status", ehAusente(projeto.status) ? "Não verificado" : presenca],
    ["pais", comp(projeto.pais)], ["tipo", comp(projeto.tipo)],
    ["campo", comp(projeto.campo)], ["operadora", comp(projeto.operadora)],
    ["epc", comp(projeto.epc)], ["primeiroOleo", comp(projeto.primeiroOleo)],
    ["acaoSugerida", comp(projeto.acaoSugerida, "acao")],
    ["fonteNome", ehAusente(projeto.fonteNome) || !temUrl
      ? "Não verificado" : "Parcialmente confirmado"],
  ];
  return campos.map(([campo, nivel]) => ({
    campo, nivel, observacao: "", ...base,
  }));
}

function registros(
  linhas: unknown[][],
  cabecalhos: readonly string[],
  aba: string,
): Record<string, string>[] | string {
  const cabecalho = (linhas[0] ?? []).map((celula) => texto(celula as Celula));
  const faltando = cabecalhos.filter((esperado) => !cabecalho.includes(esperado));
  if (faltando.length > 0) {
    return `A aba "${aba}" não tem os cabeçalhos esperados (faltam: ${faltando.slice(0, 4).join(", ")}). Nada foi importado.`;
  }
  const indices = cabecalhos.map((esperado) => cabecalho.indexOf(esperado));
  const saida: Record<string, string>[] = [];
  for (const linha of linhas.slice(1)) {
    const registro: Record<string, string> = {};
    cabecalhos.forEach((cabecalhoNome, posicao) => {
      registro[cabecalhoNome] = texto(linha[indices[posicao]] as Celula);
    });
    if (Object.values(registro).some((valor) => valor !== "")) {
      saida.push(registro);
    }
  }
  return saida;
}

function inteiro(valor: string): number | null {
  // Placeholder é ausência, não zero; "2024.5" não vira 20245 nem é
  // arredondado em silêncio: só inteiro escrito como inteiro entra.
  const limpo = valor.trim();
  if (ehAusente(limpo) || !/^-?\d+$/.test(limpo)) return null;
  const numero = Number(limpo);
  return Number.isInteger(numero) ? numero : null;
}

/** Ano em campo textual: vazio/placeholder ou ano de 4 dígitos na faixa. */
export function anoTextualValido(valor: string): boolean {
  const limpo = valor.trim();
  if (ehAusente(limpo)) return true;
  if (!/^\d{4}$/.test(limpo)) return false;
  const ano = Number(limpo);
  return ano >= 1900 && ano <= 2200;
}

/**
 * Chave estável do ativo entre importações: sigla regulatória válida
 * (placeholder não é sigla) dentro do país; senão país + nome. Operadora
 * e tipo ficam fora de propósito: corrigir operadora/tipo na planilha
 * não pode trocar a identidade e perder classificação manual. Duplicado
 * de verdade (mesmo nome no mesmo país) recebe sufixo determinístico
 * pelo conteúdo que o distingue e entra na fila — nunca é fundido.
 */
export function chaveAtivo(ativo: {
  sigla: string; pais: string; nome: string; operadora: string; tipo: string;
}): string {
  const sigla = ativo.sigla.trim();
  if (sigla && !ehPlaceholder(sigla)) {
    return `sigla:${normalizarOffshore(ativo.pais)}|${normalizarOffshore(sigla)}`;
  }
  return `nome:${normalizarOffshore(ativo.pais)}|${normalizarOffshore(ativo.nome)}`;
}

export function chaveProjeto(projeto: { pais: string; nome: string }): string {
  return `projeto:${normalizarOffshore(projeto.pais)}|${normalizarOffshore(projeto.nome)}`;
}

/** Sufixo estável (não depende da ordem das linhas) p/ chave repetida. */
function sufixoDistincao(partes: string[]): string {
  const textoBase = partes.map(normalizarOffshore).join("|");
  let hash = 0x811c9dc5;
  for (let i = 0; i < textoBase.length; i++) {
    hash ^= textoBase.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash.toString(16).padStart(8, "0");
}

type IdentidadeAtivoChave = {
  sigla: string; pais: string; nome: string; operadora: string;
  tipo: string; campo: string; status: string;
} & Record<string, unknown>;

/** Conteúdo completo (sem chave/dadosOriginais) em ordem estável. */
function conteudoCompleto(item: Record<string, unknown>): string {
  return JSON.stringify(Object.keys(item)
    .filter((campo) => campo !== "chave" && campo !== "dadosOriginais")
    .sort()
    .map((campo) => [campo, item[campo] ?? null]));
}

/**
 * Chaves que a conversão atribui à base inteira, na ordem das linhas:
 * grupo com a mesma chave base recebe sufixo pelo conteúdo completo
 * que o distingue (não só operadora/tipo/campo: corrigir qualquer
 * outro campo não troca a identidade entre os gêmeos). Linhas de
 * conteúdo idêntico recebem contador de ocorrência; o conjunto de
 * chaves é o mesmo em qualquer ordem. O servidor recomputa isto na
 * validação — sufixo trocado ou inventado não casa com alheio.
 */
export function chavesEsperadasAtivos(
  itens: IdentidadeAtivoChave[],
): string[] {
  const contagem = new Map<string, number>();
  for (const item of itens) {
    const baseChave = chaveAtivo(item);
    contagem.set(baseChave, (contagem.get(baseChave) ?? 0) + 1);
  }
  const ocorrencias = new Map<string, number>();
  return itens.map((item) => {
    const baseChave = chaveAtivo(item);
    if ((contagem.get(baseChave) ?? 0) <= 1) return baseChave;
    const comSufixo = `${baseChave}#${sufixoDistincao(
      [conteudoCompleto(item)])}`;
    const ocorrencia = (ocorrencias.get(comSufixo) ?? 0) + 1;
    ocorrencias.set(comSufixo, ocorrencia);
    return ocorrencia === 1 ? comSufixo : `${comSufixo}-${ocorrencia}`;
  });
}

function chavesEsperadasProjetos(
  itens: ({ pais: string; nome: string; operadora: string; campo: string;
    tipo: string; status: string } & Record<string, unknown>)[],
): string[] {
  const contagem = new Map<string, number>();
  for (const item of itens) {
    const baseChave = chaveProjeto(item);
    contagem.set(baseChave, (contagem.get(baseChave) ?? 0) + 1);
  }
  const ocorrencias = new Map<string, number>();
  return itens.map((item) => {
    const baseChave = chaveProjeto(item);
    if ((contagem.get(baseChave) ?? 0) <= 1) return baseChave;
    const comSufixo = `${baseChave}#${sufixoDistincao(
      [conteudoCompleto(item)])}`;
    const ocorrencia = (ocorrencias.get(comSufixo) ?? 0) + 1;
    ocorrencias.set(comSufixo, ocorrencia);
    return ocorrencia === 1 ? comSufixo : `${comSufixo}-${ocorrencia}`;
  });
}

function urlFonteValida(url: string): boolean {
  if (!url.trim()) return true;
  try {
    const parsed = new URL(url.trim());
    return parsed.protocol === "http:" || parsed.protocol === "https:";
  } catch {
    return false;
  }
}

export function converterPlanilhaOffshore(
  abas: Record<string, unknown[][]>,
): ResultadoConversaoOffshore {
  for (const aba of [ABA_ATIVOS, ABA_PROJETOS, ABA_COBERTURA]) {
    if (!abas[aba]) {
      return {
        ok: false,
        erro: `A planilha não tem a aba "${aba}". Confira o arquivo; nada foi importado.`,
      };
    }
  }
  const ativosBrutos = registros(abas[ABA_ATIVOS], CABECALHOS_ATIVOS, ABA_ATIVOS);
  if (typeof ativosBrutos === "string") return { ok: false, erro: ativosBrutos };
  const projetosBrutos = registros(abas[ABA_PROJETOS], CABECALHOS_PROJETOS, ABA_PROJETOS);
  if (typeof projetosBrutos === "string") return { ok: false, erro: projetosBrutos };
  const coberturaBruta = registros(abas[ABA_COBERTURA], CABECALHOS_COBERTURA, ABA_COBERTURA);
  if (typeof coberturaBruta === "string") return { ok: false, erro: coberturaBruta };

  const problemas: string[] = [];
  // Grupo duplicado inteiro recebe sufixo (chavesEsperadasAtivos):
  // se só o segundo recebesse, reordenar a planilha trocaria quem
  // fica com a chave base (e com a classificação manual dela).
  const ativosSemChave: Omit<AtivoPlanilha, "chave">[] =
    ativosBrutos.map((r, indice) => {
      const nome = r["Unidade / nome comercial"];
      if (ehAusente(nome) || ehAusente(r["País"])) {
        problemas.push(
          `Ativos, linha ${indice + 2}: país e nome reais são obrigatórios ` +
          "(placeholder não é nome nem país).");
      }
      // Ano inválido é erro de conferência, nunca ausência silenciosa:
      // placeholder vira null, texto fora da faixa/formato bloqueia.
      const anoInicioBruto = r["Início da operação (ano)"];
      const anoInicio = inteiro(anoInicioBruto);
      if (!ehAusente(anoInicioBruto) &&
          (anoInicio === null || anoInicio < 1900 || anoInicio > 2200)) {
        problemas.push(
          `Ativos, linha ${indice + 2}: ano de início inválido ` +
          `("${anoInicioBruto}"); use ano entre 1900 e 2200 ou placeholder.`);
      }
      const anosBruto = r["Anos em operação (estimativa)"];
      const anosOperacao = inteiro(anosBruto);
      if (!ehAusente(anosBruto) &&
          (anosOperacao === null || anosOperacao < 0 || anosOperacao > 200)) {
        problemas.push(
          `Ativos, linha ${indice + 2}: anos de operação inválidos ` +
          `("${anosBruto}"); use inteiro entre 0 e 200 ou placeholder.`);
      }
      for (const [rotulo, valor] of [
        ["ano de instalação Frictape", r["Ano de instalação Frictape"]],
        ["vida operacional estimada até",
          r["Vida operacional estimada até (ano)"]],
      ] as const) {
        if (!anoTextualValido(valor)) {
          problemas.push(
            `Ativos, linha ${indice + 2}: ${rotulo} inválido ("${valor}"); ` +
            "use ano de 4 dígitos entre 1900 e 2200 ou placeholder.");
        }
      }
      if (!urlFonteValida(r["URL fonte"])) {
        problemas.push(
          `Ativos, linha ${indice + 2}: URL da fonte deve ser http(s).`);
      }
      const omPlanilha = r["Operador O&M da unidade"] ||
        r["Operador O&M / proprietário da unidade"];
      return {
        tipoRegistro: ehAgregado(nome, r["Tipo de unidade"]) ? "agregado" : "ativo",
        nome,
        pais: r["País"],
        campo: r["Campo / desenvolvimento"],
        operadora: r["Operador do campo / ativo"],
        om: omPlanilha,
        proprietario: r["Proprietário / lessor da unidade"],
        tipo: r["Tipo de unidade"],
        status: r["Status em 01/01/2027"],
        bacia: r["Bacia / região"],
        anoInicio,
        anosOperacao,
        sigla: r["Sigla ANP / ID regulatório"],
        capacidadeNominal: r["Capacidade nominal (bpd)"],
        capacidadePetroleo: r["Capacidade petróleo (bpd)"],
        capacidadeGas: r["Capacidade gás (mil m³/d)"],
        laminaAgua: r["Lâmina d'água (m)"],
        latitude: r["Latitude"],
        longitude: r["Longitude"],
        escoamento: r["Sistema de escoamento"],
        construtorEpc: r["EPC / estaleiro / integrador"] || r["Construtor / EPC"],
        compradorCanal: r["Comprador / canal de fornecimento"],
        compradorTecnico: r["Comprador técnico provável"],
        compradorContratual: r["Comprador contratual provável"],
        responsavelIntegridade: r["Responsável por integridade / manutenção"],
        frictapeInstalada: r["Frictape instalada?"],
        frictapeProduto: r["Produto Frictape"],
        frictapeAno: r["Ano de instalação Frictape"],
        helideck: r["Helideck?"],
        helideckRede: r["Tipo / fabricante de rede no helideck"],
        vidaEstimadaAte: r["Vida operacional estimada até (ano)"],
        descomissionamento: r["Status de descomissionamento / extensão"],
        fonteNome: r["Fonte principal"],
        fonteUrl: r["URL fonte"],
        confiancaRegistro: r["Confiança do registro"],
        ultimaValidacao: r["Data da última validação"],
        prioridadeSugerida: r["Prioridade comercial sugerida"],
        justificativaSugerida: r["Justificativa da prioridade"],
        proximaAcaoSugerida: r["Próxima ação comercial"],
        dadosOriginais: r,
      };
    });

  const chavesAtivos = chavesEsperadasAtivos(
    ativosSemChave as IdentidadeAtivoChave[]);
  const ativos: AtivoPlanilha[] = ativosSemChave.map((ativo, indice) => ({
    ...ativo, chave: chavesAtivos[indice],
  }));
  const projetosSemChave: Omit<ProjetoPlanilha, "chave">[] =
    projetosBrutos.map((r, indice) => {
      if (ehAusente(r["Projeto / unidade"]) || ehAusente(r["País"])) {
        problemas.push(
          `Projetos, linha ${indice + 2}: país e projeto reais são ` +
          "obrigatórios (placeholder não é nome nem país).");
      }
      return {
        nome: r["Projeto / unidade"],
        pais: r["País"],
        tipo: r["Tipo"],
        campo: r["Campo / bloco"],
        operadora: r["Operador"],
        epc: r["Construtor / EPC / integrador"],
        status: r["Status"],
        primeiroOleo: r["Primeiro óleo / previsão"],
        acaoSugerida: r["Ação comercial sugerida"],
        dadosOriginais: r,
      };
    });

  const chavesProjetos = chavesEsperadasProjetos(
    projetosSemChave as ({ pais: string; nome: string; operadora: string;
      campo: string; tipo: string; status: string } &
      Record<string, unknown>)[]);
  const projetos: ProjetoPlanilha[] = projetosSemChave.map(
    (projeto, indice) => ({ ...projeto, chave: chavesProjetos[indice] }));
  const cobertura: CoberturaPlanilha[] = coberturaBruta.map((r) => ({
    pais: r["País"],
    situacao: r["Situação offshore considerada"],
    baseInicial: r["Base inicial nesta versão"],
    lacuna: r["Lacuna / validação necessária"],
    prioridadeInvestigacao: r["Prioridade de investigação"],
    dadosOriginais: r,
  }));
  for (const item of cobertura) {
    if (ehAusente(item.pais)) {
      problemas.push("Cobertura: país real é obrigatório (placeholder não é país).");
    }
  }
  const paisesCobertura = new Set<string>();
  for (const item of cobertura) {
    const paisNorm = paisCanonicoOffshore(item.pais);
    if (paisesCobertura.has(paisNorm)) {
      problemas.push(`Cobertura: país repetido (${item.pais}).`);
    }
    paisesCobertura.add(paisNorm);
  }

  if (problemas.length > 0) {
    return { ok: false, erro: `${problemas.slice(0, 5).join(" ")} Nada foi importado.` };
  }
  if (ativos.length === 0) {
    return { ok: false, erro: "A aba de ativos está vazia. Nada foi importado." };
  }

  const metodologia: { chave: string; valor: string }[] = [];
  for (const aba of [ABA_LEIA_ME, ABA_INTELIGENCIA]) {
    for (const linha of abas[aba] ?? []) {
      const chave = texto(linha[0] as Celula);
      const valor = texto(linha[1] as Celula);
      if (chave && valor) metodologia.push({ chave, valor });
    }
  }
  const dataReferencia =
    metodologia.find((item) => normalizarOffshore(item.chave) === "data de referencia")
      ?.valor ?? "";

  return {
    ok: true,
    base: { dataReferencia, metodologia, ativos, projetos, cobertura },
  };
}

interface ParDuplicado {
  chaveA: string;
  chaveB: string;
  motivo: string;
}

/** Mesmo nome normalizado no mesmo país (ou mesma sigla) é candidato. */
export function duplicadosPotenciais(
  itens: { chave: string; nome: string; pais: string; sigla?: string }[],
): ParDuplicado[] {
  const pares: ParDuplicado[] = [];
  for (let i = 0; i < itens.length; i++) {
    for (let j = i + 1; j < itens.length; j++) {
      const a = itens[i];
      const b = itens[j];
      // Sigla placeholder não identifica ninguém, e sigla igual em
      // países diferentes são registros de reguladores diferentes.
      const mesmoPais = paisCanonicoOffshore(a.pais) ===
        paisCanonicoOffshore(b.pais);
      const mesmaSigla = Boolean(a.sigla && b.sigla &&
        !ehAusente(a.sigla) && !ehAusente(b.sigla) &&
        identidadeCanonicaOffshore(a.sigla) ===
          identidadeCanonicaOffshore(b.sigla) &&
        mesmoPais);
      const mesmoNome = !ehAusente(a.nome) && !ehAusente(b.nome) &&
        identidadeCanonicaOffshore(a.nome) ===
          identidadeCanonicaOffshore(b.nome) &&
        mesmoPais;
      if (mesmaSigla || mesmoNome) {
        pares.push({
          chaveA: a.chave,
          chaveB: b.chave,
          motivo: mesmaSigla
            ? `Mesma sigla regulatória (${a.sigla}).`
            : `Mesmo nome no mesmo país (${a.nome}, ${a.pais}).`,
        });
      }
    }
  }
  return pares;
}

/** Classificar prioridade manual exige justificativa registrada. */
export function validarComercial(
  prioridade: string,
  justificativa: string,
): string | null {
  if (!(PRIORIDADES_MANUAIS as readonly string[]).includes(prioridade)) {
    return "Prioridade deve ser Alta, Média, Baixa ou Não avaliada.";
  }
  if (prioridade !== "Não avaliada" &&
      (justificativa.trim().length < 3 ||
        ehAusente(justificativa, "acao"))) {
    return "Justificativa é obrigatória ao classificar a prioridade.";
  }
  return null;
}

function textoLimitado(valor: unknown, limite: number): boolean {
  return typeof valor === "string" && valor.length <= limite;
}

/**
 * Validação do payload já convertido, refeita no servidor: o navegador
 * não é fonte de verdade sobre formato, tamanho ou chave. A chave tem
 * de ser a derivada do próprio registro (com sufixo de duplicado): o
 * cliente não inventa chave para casar com registro manual ou alheio.
 */
const CAMPOS_TEXTO_ATIVO = [
  "nome", "pais", "campo", "operadora", "om", "proprietario", "tipo",
  "status", "bacia", "sigla", "capacidadeNominal", "capacidadePetroleo",
  "capacidadeGas", "laminaAgua", "latitude", "longitude", "escoamento",
  "construtorEpc", "compradorCanal", "compradorTecnico",
  "compradorContratual", "responsavelIntegridade", "frictapeInstalada",
  "frictapeProduto", "frictapeAno", "helideck", "helideckRede",
  "vidaEstimadaAte", "descomissionamento", "fonteNome", "fonteUrl",
  "confiancaRegistro", "ultimaValidacao", "prioridadeSugerida",
  "justificativaSugerida", "proximaAcaoSugerida",
] as const;
const CAMPOS_TEXTO_PROJETO = [
  "nome", "pais", "tipo", "campo", "operadora", "epc", "status",
  "primeiroOleo", "acaoSugerida",
] as const;

function dadosOriginaisValidos(valor: unknown): boolean {
  if (typeof valor !== "object" || valor === null || Array.isArray(valor)) {
    return false;
  }
  const entradas = Object.entries(valor as Record<string, unknown>);
  return entradas.length <= 80 && entradas.every(([chave, item]) =>
    chave.length <= 200 && typeof item === "string" && item.length <= 5000);
}

export function validarBaseOffshore(base: unknown): string | null {
  if (typeof base !== "object" || base === null || Array.isArray(base)) {
    return "Base inválida.";
  }
  const registro = base as Record<string, unknown>;
  for (const campo of ["ativos", "projetos", "cobertura"] as const) {
    if (!Array.isArray(registro[campo])) return `Base sem ${campo}.`;
  }
  if (registro.dataReferencia !== undefined &&
      !textoLimitado(registro.dataReferencia, 200)) {
    return "Data de referência inválida na base enviada.";
  }
  if (registro.metodologia !== undefined &&
      (!Array.isArray(registro.metodologia) ||
        registro.metodologia.length > 200 ||
        registro.metodologia.some((item) =>
          typeof item !== "object" || item === null ||
          !textoLimitado((item as Record<string, unknown>).chave, 300) ||
          !textoLimitado((item as Record<string, unknown>).valor, 5000)))) {
    return "Metodologia inválida na base enviada.";
  }
  const ativos = registro.ativos as Record<string, unknown>[];
  const projetos = registro.projetos as Record<string, unknown>[];
  const cobertura = registro.cobertura as Record<string, unknown>[];
  if (ativos.length === 0 || ativos.length > 2000 ||
      projetos.length > 1000 || cobertura.length > 100) {
    return "Quantidade de linhas fora do esperado para esta base.";
  }
  const ehObjeto = (valor: unknown): valor is Record<string, unknown> =>
    typeof valor === "object" && valor !== null && !Array.isArray(valor);
  if (ativos.some((ativo) => !ehObjeto(ativo)) ||
      projetos.some((projeto) => !ehObjeto(projeto)) ||
      cobertura.some((item) => !ehObjeto(item))) {
    return "Base com elemento inválido (nulo ou não-objeto).";
  }
  const chavesEsperadas = chavesEsperadasAtivos(
    ativos as IdentidadeAtivoChave[]);
  const chaves = new Set<string>();
  for (const [indice, ativo] of ativos.entries()) {
    if (ativo.tipoRegistro !==
          (ehAgregado(String(ativo.nome ?? ""), String(ativo.tipo ?? ""))
            ? "agregado" : "ativo") ||
        !dadosOriginaisValidos(ativo.dadosOriginais) ||
        CAMPOS_TEXTO_ATIVO.some((campo) => !textoLimitado(ativo[campo], 3000)) ||
        ehAusente(ativo.nome as string) || ehAusente(ativo.pais as string) ||
        !urlFonteValida(ativo.fonteUrl as string)) {
      return "Ativo inválido na base enviada.";
    }
    const anoInicio = ativo.anoInicio;
    if (anoInicio === undefined ||
        (anoInicio !== null &&
        (!Number.isInteger(anoInicio) || (anoInicio as number) < 1900 ||
          (anoInicio as number) > 2200))) {
      return "Ano de início inválido na base enviada.";
    }
    const anosOperacao = ativo.anosOperacao;
    if (anosOperacao === undefined ||
        (anosOperacao !== null &&
        (!Number.isInteger(anosOperacao) || (anosOperacao as number) < 0 ||
          (anosOperacao as number) > 200))) {
      return "Anos de operação inválidos na base enviada.";
    }
    if (!anoTextualValido(ativo.frictapeAno as string) ||
        !anoTextualValido(ativo.vidaEstimadaAte as string)) {
      return "Ano textual inválido na base enviada.";
    }
    if (ativo.chave !== chavesEsperadas[indice]) {
      return "Chave de ativo não corresponde ao registro na base enviada.";
    }
    if (chaves.has(ativo.chave as string)) {
      return "Chave de ativo repetida na base enviada.";
    }
    chaves.add(ativo.chave as string);
  }
  const chavesProjetoEsperadas = chavesEsperadasProjetos(
    projetos as ({ pais: string; nome: string; operadora: string;
      campo: string; tipo: string; status: string } &
      Record<string, unknown>)[]);
  const chavesProjeto = new Set<string>();
  for (const [indice, projeto] of projetos.entries()) {
    if (!dadosOriginaisValidos(projeto.dadosOriginais) ||
        CAMPOS_TEXTO_PROJETO.some((campo) =>
          !textoLimitado(projeto[campo], 3000)) ||
        ehAusente(projeto.nome as string) ||
        ehAusente(projeto.pais as string)) {
      return "Projeto inválido na base enviada.";
    }
    if (projeto.chave !== chavesProjetoEsperadas[indice]) {
      return "Chave de projeto não corresponde ao registro na base enviada.";
    }
    if (chavesProjeto.has(projeto.chave as string)) {
      return "Chave de projeto repetida na base enviada.";
    }
    chavesProjeto.add(projeto.chave as string);
  }
  const paisesCobertura = new Set<string>();
  for (const item of cobertura) {
    if (!dadosOriginaisValidos(item.dadosOriginais) ||
        ["pais", "situacao", "baseInicial", "lacuna",
          "prioridadeInvestigacao"].some((campo) =>
          !textoLimitado(item[campo], 5000)) ||
        ehAusente(item.pais as string)) {
      return "Cobertura inválida na base enviada.";
    }
    const paisNorm = paisCanonicoOffshore(item.pais as string);
    if (paisesCobertura.has(paisNorm)) {
      return "País repetido na cobertura da base enviada.";
    }
    paisesCobertura.add(paisNorm);
  }
  return null;
}
