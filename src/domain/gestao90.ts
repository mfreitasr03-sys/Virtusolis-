/** Gestão dos 90 dias: meta individual do Coordenador Comercial.
 * Só administrador e diretora acessam; a tarefa pessoal Frictape é
 * separada e só o administrador dono a vê. CRM, ERP e tributário
 * continuam donos dos dados deles: aqui ficam scorecard, plano,
 * baseline, handoff e rotina, sem integração nem cadastro duplicado. */

export const CRITERIOS_90 = [
  { id: "estruturacao", rotulo: "Estruturação do departamento comercial", peso: 20 },
  { id: "novos-negocios", rotulo: "Desenvolvimento de novos negócios", peso: 20 },
  { id: "lideranca", rotulo: "Liderança e desenvolvimento da equipe", peso: 15 },
  { id: "indicadores", rotulo: "Melhoria dos indicadores comerciais", peso: 15 },
  { id: "crm", rotulo: "Gestão do CRM e das oportunidades", peso: 10 },
  { id: "frictape", rotulo: "Treinamento e conhecimento técnico Frictape", peso: 10 },
  { id: "integracao", rotulo: "Integração entre Comercial e Compras", peso: 5 },
  { id: "autonomia", rotulo: "Autonomia e capacidade de decisão", peso: 5 },
] as const;
type Criterio90Id = (typeof CRITERIOS_90)[number]["id"];
const META_90 = 80;

interface NotaCriterio { nota: number | null; evidencia: string }
interface Entrega90 {
  id: string; marco: 30 | 60 | 90; titulo: string; responsavel: string;
  prazo: string; status: "pendente" | "em-andamento" | "concluida"; evidencia: string;
}
interface Handoff90 {
  id: string; demanda: string; responsavelComercial: string; responsavelCompras: string;
  etapa: "solicitada" | "em-cotacao" | "devolvida" | "concluida";
  slaHoras: number | null; prazo: string; devolucaoMotivo: string;
}
export interface Gestao90 {
  criterios: Record<Criterio90Id, NotaCriterio>;
  entregas: Entrega90[];
  baseline: { prazoPropostaDias: number | null; taxaConversaoPct: number | null; fonteUnica: string; periodo: string };
  handoffs: Handoff90[];
  rotina: { diaReuniao: string; pauta: string; qualidadeCrm: string };
}
export interface TarefaPessoal90 {
  titulo: string; percentual: number | null; prazo: string; certificado: string; anotacao: string;
}

const entrega = (marco: 30|60|90, titulo: string): Entrega90 => ({
  id: `entrega-${marco}-${titulo.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, "-").slice(0, 48)}`,
  marco, titulo, responsavel: "", prazo: "", status: "pendente", evidencia: "",
});

export function gestao90Padrao(): Gestao90 {
  return {
    criterios: Object.fromEntries(CRITERIOS_90.map((c) => [c.id, { nota: null, evidencia: "" }])) as Gestao90["criterios"],
    entregas: [
      entrega(30, "Diagnóstico do departamento comercial, equipe, processos e responsabilidades"),
      entrega(30, "Análise da carteira, oportunidades, indicadores de 2026 e causas da baixa conversão"),
      entrega(30, "Plano de ação com prioridades, indicadores de referência, metas e responsáveis"),
      entrega(60, "Atribuições da equipe comercial e fluxo de trabalho Comercial-Compras"),
      entrega(60, "Indicadores de desempenho, rotinas de follow-up e reunião semanal"),
      entrega(60, "Clientes e categorias de fornecimento estratégicos"),
      entrega(60, "CRM organizado: registros, responsáveis e próximos passos"),
      entrega(60, "Plano de desenvolvimento de negócios e prospecção iniciado"),
      entrega(90, "Evolução mensurável em prazo de propostas e taxa de conversão"),
      entrega(90, "Novas oportunidades estratégicas e reativação de clientes inativos"),
      entrega(90, "Autonomia da equipe e integração entre departamentos"),
      entrega(90, "CRM confiável e atualizado, com pipeline acompanhado"),
      entrega(90, "Resultados do período e planejamento dos seis meses seguintes"),
      entrega(90, "Plano de Desenvolvimento Comercial Frictape 2027"),
    ],
    baseline: { prazoPropostaDias: null, taxaConversaoPct: null, fonteUnica: "", periodo: "" },
    handoffs: [],
    rotina: {
      diaReuniao: "",
      pauta: "RFQs vencendo, propostas paradas, próximos passos vencidos e handoffs Comercial-Compras.",
      qualidadeCrm: "Alertar oportunidade sem responsável, sem próximo passo ou parada. O CRM continua oficial; aqui não se edita o CRM.",
    },
  };
}

export function tarefaPessoalPadrao(): TarefaPessoal90 {
  return { titulo: "Treinamento on-line Frictape (100%)", percentual: null, prazo: "", certificado: "", anotacao: "" };
}

/** Score ponderado só com notas registradas; sem nota, não pontua nem inventa. */
export function score90(gestao: Gestao90): { score: number | null; pesoAvaliado: number; meta: number; atingiuMeta: boolean } {
  let soma = 0; let pesoAvaliado = 0;
  for (const criterio of CRITERIOS_90) {
    const nota = gestao.criterios[criterio.id]?.nota;
    if (typeof nota === "number") { soma += nota * criterio.peso / 100; pesoAvaliado += criterio.peso; }
  }
  const score = pesoAvaliado === 100 ? Math.round(soma * 10) / 10 : null;
  return { score, pesoAvaliado, meta: META_90, atingiuMeta: pesoAvaliado === 100 && soma >= META_90 };
}

const texto = (v: unknown, max: number) => typeof v === "string" && v.length <= max;
const numeroOuNulo = (v: unknown, min: number, max: number) =>
  v === null || (typeof v === "number" && Number.isFinite(v) && v >= min && v <= max);
const dataOuVazia = (v: unknown) => {
  if (typeof v !== "string") return false;
  if (v === "") return true;
  const partes = v.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!partes) return false;
  const data = new Date(Date.UTC(Number(partes[1]), Number(partes[2]) - 1, Number(partes[3])));
  return data.getUTCFullYear() === Number(partes[1]) &&
    data.getUTCMonth() === Number(partes[2]) - 1 && data.getUTCDate() === Number(partes[3]);
};
const objeto = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);
const chavesExatas = (v: Record<string, unknown>, chaves: string[]) =>
  Object.keys(v).length === chaves.length && chaves.every((c) => c in v);

/** Validação fechada do documento; campo desconhecido ou nota fora de 0-100 recusa tudo. */
export function validarGestao90(valor: unknown): valor is Gestao90 {
  if (!objeto(valor) || !chavesExatas(valor, ["criterios", "entregas", "baseline", "handoffs", "rotina"])) return false;
  if (!objeto(valor.criterios) || !chavesExatas(valor.criterios, CRITERIOS_90.map((c) => c.id))) return false;
  for (const criterio of CRITERIOS_90) {
    const nota = valor.criterios[criterio.id];
    if (!objeto(nota) || !chavesExatas(nota, ["nota", "evidencia"]) ||
        !numeroOuNulo(nota.nota, 0, 100) || !texto(nota.evidencia, 1000)) return false;
  }
  if (!Array.isArray(valor.entregas) || valor.entregas.length > 100) return false;
  const ids = new Set<string>();
  for (const item of valor.entregas) {
    if (!objeto(item) || !chavesExatas(item, ["id", "marco", "titulo", "responsavel", "prazo", "status", "evidencia"]) ||
        !texto(item.id, 100) || !(item.id as string) || ids.has(item.id as string) ||
        ![30, 60, 90].includes(item.marco as number) || !texto(item.titulo, 300) || !(item.titulo as string).trim() ||
        !texto(item.responsavel, 120) || !dataOuVazia(item.prazo) ||
        !["pendente", "em-andamento", "concluida"].includes(item.status as string) ||
        !texto(item.evidencia, 1000)) return false;
    ids.add(item.id as string);
  }
  if (!objeto(valor.baseline) || !chavesExatas(valor.baseline, ["prazoPropostaDias", "taxaConversaoPct", "fonteUnica", "periodo"]) ||
      !numeroOuNulo(valor.baseline.prazoPropostaDias, 0, 3650) ||
      !numeroOuNulo(valor.baseline.taxaConversaoPct, 0, 100) ||
      !texto(valor.baseline.fonteUnica, 200) || !texto(valor.baseline.periodo, 120)) return false;
  if (!Array.isArray(valor.handoffs) || valor.handoffs.length > 200) return false;
  const handoffIds = new Set<string>();
  for (const item of valor.handoffs) {
    if (!objeto(item) || !chavesExatas(item, ["id", "demanda", "responsavelComercial", "responsavelCompras", "etapa", "slaHoras", "prazo", "devolucaoMotivo"]) ||
        !texto(item.id, 100) || !(item.id as string) || handoffIds.has(item.id as string) ||
        !texto(item.demanda, 300) || !(item.demanda as string).trim() ||
        !texto(item.responsavelComercial, 120) || !texto(item.responsavelCompras, 120) ||
        !["solicitada", "em-cotacao", "devolvida", "concluida"].includes(item.etapa as string) ||
        !numeroOuNulo(item.slaHoras, 0, 8760) || !dataOuVazia(item.prazo) ||
        !texto(item.devolucaoMotivo, 1000) ||
        (item.etapa === "devolvida" && !(item.devolucaoMotivo as string).trim())) return false;
    handoffIds.add(item.id as string);
  }
  return objeto(valor.rotina) && chavesExatas(valor.rotina, ["diaReuniao", "pauta", "qualidadeCrm"]) &&
    texto(valor.rotina.diaReuniao, 60) && texto(valor.rotina.pauta, 1000) && texto(valor.rotina.qualidadeCrm, 1000);
}

export function validarTarefaPessoal90(valor: unknown): valor is TarefaPessoal90 {
  return objeto(valor) && chavesExatas(valor, ["titulo", "percentual", "prazo", "certificado", "anotacao"]) &&
    texto(valor.titulo, 200) && Boolean((valor.titulo as string).trim()) &&
    numeroOuNulo(valor.percentual, 0, 100) && dataOuVazia(valor.prazo) &&
    texto(valor.certificado, 500) && texto(valor.anotacao, 1000);
}
