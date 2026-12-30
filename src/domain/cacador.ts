/**
 * Caçador de RFQs agente: regras puras compartilhadas pela tela, pelo
 * Worker e pelo serviço do agente (pasta agente/).
 *
 * Até o e-mail corporativo e os termos do portal piloto serem
 * aprovados, só o portal simulado busca. Portal real entra como
 * conector próprio, desligado, sem credencial e sem promessa de busca.
 */

export const PORTAIS_CACADOR = [
  { id: "simulado", rotulo: "Portal simulado (teste)", ativo: true },
  { id: "petronect", rotulo: "Petronect (desligado: aguarda e-mail corporativo e termos)", ativo: false },
] as const;
type PortalCacador = (typeof PORTAIS_CACADOR)[number]["id"];

export interface CriteriosCacador {
  portal: PortalCacador;
  termos: string[];
  janelaDias: number;
  limite: number;
}

export const TERMOS_PORTFOLIO = [
  "Roxtec", "Dropsafe", "Wolf Safety", "Frictape não exclusivo",
] as const;

export function criteriosPadrao(): CriteriosCacador {
  return { portal: "simulado", termos: [...TERMOS_PORTFOLIO], janelaDias: 7, limite: 50 };
}

/** Critério inválido não vira busca: aviso claro, nada por adivinhação. */
export function validarCriterios(valor: unknown): CriteriosCacador | string {
  if (!valor || typeof valor !== "object") return "Critérios da busca inválidos.";
  const c = valor as Record<string, unknown>;
  const portal = PORTAIS_CACADOR.find((p) => p.id === c.portal);
  if (!portal) return "Escolha um portal válido.";
  if (!portal.ativo) {
    return "Portal real desligado: aguarda e-mail corporativo, termos revisados e custo confirmado. Use o portal simulado.";
  }
  if (!Array.isArray(c.termos) || c.termos.length === 0 ||
      c.termos.some((t) => !(TERMOS_PORTFOLIO as readonly string[]).includes(t as string))) {
    return "Escolha ao menos um termo do portfólio.";
  }
  if (!Number.isInteger(c.janelaDias) || (c.janelaDias as number) < 1 || (c.janelaDias as number) > 90) {
    return "Janela de publicação deve ser de 1 a 90 dias.";
  }
  if (!Number.isInteger(c.limite) || (c.limite as number) < 1 || (c.limite as number) > 50) {
    return "Limite por execução deve ser de 1 a 50 resultados.";
  }
  return {
    portal: portal.id,
    termos: [...new Set((c.termos as string[]).map((t) => t.trim()))],
    janelaDias: c.janelaDias as number,
    limite: c.limite as number,
  };
}

export type EstadoTarefaCacador =
  | "aguardando_login" | "buscando" | "aguardando_revisao" | "concluida"
  | "cancelada" | "erro";

export interface CandidatoBruto {
  numero: string;
  comprador: string;
  titulo: string;
  descricao: string;
  prazo: string;
  link: string;
  termo: string;
  exclusivaFrictape: boolean;
  onshore: boolean;
  evidencia: string;
  diasPublicacao: number;
}

/** Mesmo portal e número é o mesmo achado; sem número, a combinação identifica. */
export function chaveDedupe(portal: string, c: Pick<CandidatoBruto, "numero" | "comprador" | "titulo" | "prazo">): string {
  const norm = (s: string) => s.trim().toLowerCase().replace(/\s+/g, " ");
  return c.numero.trim()
    ? `${portal}|${norm(c.numero)}`
    : `${portal}|${norm(c.comprador)}|${norm(c.titulo)}|${norm(c.prazo)}`;
}

/** Exclusiva Frictape e onshore nunca viram candidato válido. */
export function motivoFiltro(c: CandidatoBruto): string | null {
  if (c.exclusivaFrictape) return "Frictape exclusiva fica fora do Caçador";
  if (c.onshore) return "Onshore fora do escopo Virtusolis";
  return null;
}

/**
 * Conector do portal simulado local: dados fictícios rotulados, com
 * duplicado e exclusiva de propósito para provar dedupe e filtro.
 * Nenhum dado real de portal entra aqui.
 */
export function buscarPortalSimulado(criterios: CriteriosCacador): CandidatoBruto[] {
  const todos: CandidatoBruto[] = [
    {
      numero: "SIM-001", comprador: "Conta simulada offshore",
      titulo: "Luminária para área classificada",
      descricao: "Item simulado Wolf Safety para teste do agente.",
      prazo: "", link: "simulado://rfq/SIM-001", termo: "Wolf Safety",
      exclusivaFrictape: false, onshore: false,
      evidencia: "Portal simulado, termo Wolf Safety, item SIM-001 visível na busca de teste.", diasPublicacao: 2,
    },
    {
      numero: "SIM-002", comprador: "Estaleiro simulado",
      titulo: "Vedação de cabos offshore",
      descricao: "Item simulado Roxtec para teste do agente.",
      prazo: "", link: "simulado://rfq/SIM-002", termo: "Roxtec",
      exclusivaFrictape: false, onshore: false,
      evidencia: "Portal simulado, termo Roxtec, item SIM-002 visível na busca de teste.", diasPublicacao: 2,
    },
    {
      numero: "SIM-001", comprador: "Conta simulada offshore",
      titulo: "Luminária para área classificada",
      descricao: "Repetição simulada do mesmo item.",
      prazo: "", link: "simulado://rfq/SIM-001", termo: "Wolf Safety",
      exclusivaFrictape: false, onshore: false,
      evidencia: "Portal simulado, repetição de SIM-001 para provar deduplicação.", diasPublicacao: 2,
    },
    {
      numero: "SIM-003", comprador: "Conta simulada exclusiva",
      titulo: "Proposta exclusiva Frictape simulada",
      descricao: "Exclusiva simulada: deve ser filtrada, nunca caçada.",
      prazo: "", link: "simulado://rfq/SIM-003", termo: "Frictape não exclusivo",
      exclusivaFrictape: true, onshore: false,
      evidencia: "Portal simulado, exclusiva marcada na origem para provar o filtro.", diasPublicacao: 2,
    },
    {
      numero: "SIM-004", comprador: "Plataforma simulada",
      titulo: "Rede de proteção Dropsafe simulada",
      descricao: "Item simulado Dropsafe para teste do agente.",
      prazo: "", link: "simulado://rfq/SIM-004", termo: "Dropsafe",
      exclusivaFrictape: false, onshore: false,
      evidencia: "Portal simulado, termo Dropsafe, item SIM-004 visível na busca de teste.", diasPublicacao: 3,
    },
    {
      numero: "SIM-005", comprador: "EPCista simulado",
      titulo: "Frictape via EPCista simulado, não exclusivo",
      descricao: "Contexto Frictape não exclusivo simulado: pode ser caçado.",
      prazo: "", link: "simulado://rfq/SIM-005", termo: "Frictape não exclusivo",
      exclusivaFrictape: false, onshore: false,
      evidencia: "Portal simulado, Frictape não exclusivo, item SIM-005 visível na busca de teste.", diasPublicacao: 1,
    },
  ];
  const termos = criterios.termos.map((t) => t.toLowerCase());
  return todos.filter((c) =>
    termos.includes(c.termo.toLowerCase()) && c.diasPublicacao <= criterios.janelaDias);
}

/**
 * Adaptador Petronect: esqueleto desligado. Sem credencial, sem termos
 * revisados e sem e-mail corporativo ele recusa; não promete busca real.
 */
export function buscarPetronect(): never {
  throw new Error(
    "Petronect desligado: aguarda e-mail corporativo, termos do portal revisados, hospedagem e custo confirmados.",
  );
}
