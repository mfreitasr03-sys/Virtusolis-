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
export const ABA_INTELIGENCIA = "Inteligência comercial";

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
export type PrioridadeManual = (typeof PRIORIDADES_MANUAIS)[number];

export const NIVEIS_CONFIANCA = [
  "Confirmado", "Parcialmente confirmado", "Não verificado",
] as const;
export type NivelConfianca = (typeof NIVEIS_CONFIANCA)[number];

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

export type ResultadoConversaoOffshore =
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

const INICIOS_PLACEHOLDER = [
  "a confirmar", "a levantar", "a verificar", "a identificar", "a definir",
  "nao verificado", "nao inferir", "consultar ", "ver ficha",
  "confirmar ", "validar ", "mapear ", "identificar ",
];

/** Placeholder da planilha é pendência, nunca fato confirmado. */
export function ehPlaceholder(valor: string): boolean {
  const norm = normalizarOffshore(valor);
  if (norm === "" || norm === "—" || norm === "-" || norm === "n/a") {
    return norm !== "";
  }
  return INICIOS_PLACEHOLDER.some((inicio) => norm.startsWith(inicio)) ||
    norm.includes("a confirmar") || norm.includes("nao verificado");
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
  return campos.filter(([, valor]) => ehPlaceholder(valor)).map(([campo]) => campo);
}

export function ehAgregado(nome: string, tipo: string): boolean {
  const textoNorm = normalizarOffshore(`${nome} ${tipo}`);
  return textoNorm.includes("conjunto de plataformas") ||
    textoNorm.includes("agregado") ||
    /mais de \d+ plataformas/.test(textoNorm) ||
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
  return tipo.trim() || "Não informado";
}

export function statusGrupo(status: string): string {
  const norm = normalizarOffshore(status);
  if (norm.includes("em operacao")) return "Em operação";
  if (norm.includes("em construcao")) return "Em construção";
  if (norm.includes("sancionado") || norm.includes("fid")) return "Projeto sancionado";
  if (norm.includes("producao")) return "Em produção";
  if (norm.includes("atividade reportada")) return "A confirmar";
  if (norm.includes("projeto") || norm.includes("desenvolvimento")) return "Projeto";
  return status.split("(")[0].trim() || "Não informado";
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
  if (HOSTS_OFICIAIS.some((h) => host === h || host.endsWith(`.${h}`)) ||
      normalizarOffshore(fonteNome).startsWith("anp")) {
    return "oficial";
  }
  if (HOSTS_OPERADORA.some((h) => host === h || host.endsWith(`.${h}`))) {
    return "operadora";
  }
  return fonteNome.trim() ? "setorial" : "desconhecida";
}

export interface ConfiancaCampo {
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
 * evidência (O&M, helideck, Frictape) fica Não verificado, mesmo que a
 * linha exista. Prioridade sugerida é sugestão, não classificação.
 */
export function confiancasDoAtivo(ativo: AtivoPlanilha): ConfiancaCampo[] {
  const oficial = tipoFonte(ativo.fonteNome, ativo.fonteUrl) === "oficial";
  const base = {
    fonteNome: ativo.fonteNome,
    fonteUrl: ativo.fonteUrl,
    dataValidacao: ativo.ultimaValidacao,
  };
  const nivelPresenca: NivelConfianca = oficial
    ? "Confirmado"
    : "Parcialmente confirmado";
  const doValor = (valor: string): NivelConfianca =>
    !valor || ehPlaceholder(valor) ? "Não verificado" : nivelPresenca;
  const campos: [string, NivelConfianca, string][] = [
    ["nome", nivelPresenca, "Presença na fonte da linha."],
    ["pais", nivelPresenca, ""],
    ["campo", doValor(ativo.campo), ""],
    ["operadora", doValor(ativo.operadora),
      "Operador do campo; não confundir com O&M da unidade."],
    ["tipo", doValor(ativo.tipo), ""],
    ["status", nivelPresenca, ativo.status],
    ["sigla", doValor(ativo.sigla), ""],
    ["om", doValor(ativo.om), "Exige contrato vigente da unidade."],
    ["proprietario", doValor(ativo.proprietario), ""],
    ["helideck", doValor(ativo.helideck),
      "Sem evidência na planilha; não presumir helideck."],
    ["frictapeInstalada", doValor(ativo.frictapeInstalada),
      "Nenhuma instalação presumida sem evidência de fornecimento."],
    ["prioridadeSugerida",
      ativo.prioridadeSugerida ? "Parcialmente confirmado" : "Não verificado",
      "Sugestão da planilha; a prioridade manual é da equipe."],
  ];
  return campos.map(([campo, nivel, observacao]) => ({
    campo, nivel, observacao, ...base,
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
  const numero = Number(valor.replace(/[^\d-]/g, ""));
  return valor.trim() && Number.isInteger(numero) ? numero : null;
}

/**
 * Chave estável do ativo entre importações: sigla regulatória quando
 * existe; senão país + nome + operadora + tipo normalizados. Duplicado
 * de verdade (mesmo nome, operadora parecida) gera chaves distintas e
 * entra na fila de duplicados — nunca é fundido na conversão.
 */
export function chaveAtivo(ativo: {
  sigla: string; pais: string; nome: string; operadora: string; tipo: string;
}): string {
  if (ativo.sigla.trim()) return `sigla:${normalizarOffshore(ativo.sigla)}`;
  return [
    "nome", normalizarOffshore(ativo.pais), normalizarOffshore(ativo.nome),
    normalizarOffshore(ativo.operadora), normalizarOffshore(ativo.tipo),
  ].join("|");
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
  const chavesVistas = new Map<string, number>();
  const ativos: AtivoPlanilha[] = ativosBrutos.map((r, indice) => {
    const nome = r["Unidade / nome comercial"];
    if (!nome || !r["País"]) {
      problemas.push(`Ativos, linha ${indice + 2}: país e nome são obrigatórios.`);
    }
    const parcial = {
      sigla: r["Sigla ANP / ID regulatório"], pais: r["País"], nome,
      operadora: r["Operador do campo / ativo"], tipo: r["Tipo de unidade"],
    };
    let chave = chaveAtivo(parcial);
    const repeticoes = chavesVistas.get(chave) ?? 0;
    chavesVistas.set(chave, repeticoes + 1);
    if (repeticoes > 0) chave = `${chave}#${repeticoes + 1}`;
    const omPlanilha = r["Operador O&M da unidade"] ||
      r["Operador O&M / proprietário da unidade"];
    return {
      chave,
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
      anoInicio: inteiro(r["Início da operação (ano)"]),
      anosOperacao: inteiro(r["Anos em operação (estimativa)"]),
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

  const projetos: ProjetoPlanilha[] = projetosBrutos.map((r, indice) => {
    if (!r["Projeto / unidade"] || !r["País"]) {
      problemas.push(`Projetos, linha ${indice + 2}: país e projeto são obrigatórios.`);
    }
    return {
      chave: ["projeto", normalizarOffshore(r["País"]),
        normalizarOffshore(r["Projeto / unidade"])].join("|"),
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

  const cobertura: CoberturaPlanilha[] = coberturaBruta.map((r) => ({
    pais: r["País"],
    situacao: r["Situação offshore considerada"],
    baseInicial: r["Base inicial nesta versão"],
    lacuna: r["Lacuna / validação necessária"],
    prioridadeInvestigacao: r["Prioridade de investigação"],
    dadosOriginais: r,
  })).filter((item) => item.pais);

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

export interface ParDuplicado {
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
      const mesmaSigla = Boolean(a.sigla && b.sigla &&
        normalizarOffshore(a.sigla) === normalizarOffshore(b.sigla));
      const mesmoNome = normalizarOffshore(a.nome) === normalizarOffshore(b.nome) &&
        normalizarOffshore(a.pais) === normalizarOffshore(b.pais);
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
  if (prioridade !== "Não avaliada" && justificativa.trim().length < 3) {
    return "Justificativa é obrigatória ao classificar a prioridade.";
  }
  return null;
}

function textoLimitado(valor: unknown, limite: number): boolean {
  return typeof valor === "string" && valor.length <= limite;
}

/**
 * Validação do payload já convertido, refeita no servidor: o navegador
 * não é fonte de verdade sobre formato, tamanho ou chave repetida.
 */
export function validarBaseOffshore(base: unknown): string | null {
  if (typeof base !== "object" || base === null || Array.isArray(base)) {
    return "Base inválida.";
  }
  const registro = base as Record<string, unknown>;
  for (const campo of ["ativos", "projetos", "cobertura"] as const) {
    if (!Array.isArray(registro[campo])) return `Base sem ${campo}.`;
  }
  const ativos = registro.ativos as Record<string, unknown>[];
  const projetos = registro.projetos as Record<string, unknown>[];
  const cobertura = registro.cobertura as Record<string, unknown>[];
  if (ativos.length === 0 || ativos.length > 2000 ||
      projetos.length > 1000 || cobertura.length > 100) {
    return "Quantidade de linhas fora do esperado para esta base.";
  }
  const chaves = new Set<string>();
  for (const ativo of ativos) {
    if (!textoLimitado(ativo.chave, 400) || !textoLimitado(ativo.nome, 300) ||
        !(ativo.nome as string).trim() || !textoLimitado(ativo.pais, 120) ||
        (ativo.tipoRegistro !== "ativo" && ativo.tipoRegistro !== "agregado") ||
        typeof ativo.dadosOriginais !== "object" || ativo.dadosOriginais === null) {
      return "Ativo inválido na base enviada.";
    }
    if (chaves.has(ativo.chave as string)) {
      return "Chave de ativo repetida na base enviada.";
    }
    chaves.add(ativo.chave as string);
    for (const valor of Object.values(ativo)) {
      if (typeof valor === "string" && valor.length > 5000) {
        return "Campo longo demais na base enviada.";
      }
    }
  }
  const chavesProjeto = new Set<string>();
  for (const projeto of projetos) {
    if (!textoLimitado(projeto.chave, 400) ||
        !textoLimitado(projeto.nome, 300) || !(projeto.nome as string).trim()) {
      return "Projeto inválido na base enviada.";
    }
    if (chavesProjeto.has(projeto.chave as string)) {
      return "Chave de projeto repetida na base enviada.";
    }
    chavesProjeto.add(projeto.chave as string);
  }
  for (const item of cobertura) {
    if (!textoLimitado(item.pais, 120) || !(item.pais as string).trim()) {
      return "Cobertura inválida na base enviada.";
    }
  }
  return null;
}
