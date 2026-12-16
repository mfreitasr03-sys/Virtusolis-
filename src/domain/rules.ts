import type { ModalityInfo, Opportunity, Product, RfqCandidate } from "./types";

/**
 * Modalidade de compra e estratégia de margem por conta.
 * Só há modalidade afirmada onde há evidência registrada; o resto cai no
 * fallback explícito "Modalidade a confirmar" — nunca chute.
 */
const KNOWN_MODALITIES: Record<string, ModalityInfo> = {
  PRIO: {
    modality: "rfq-competitiva-avl",
    label: "RFQ Competitiva (AVL)",
    marginStrategy:
      "Competitividade seletiva: defender margem nos itens de maior aderência, sem desconto linear em todo o pacote.",
  },
  "Equinor Brasil": {
    modality: "via-epcista-capex",
    label: "Compra via EPCista / CAPEX",
    marginStrategy:
      "Spec-in na engenharia da operadora e suprimentos de quem efetivamente compra; margem defendida por especificação.",
  },
  Petrobras: {
    modality: "licitacao-lpu-guarda-chuva",
    label: "Licitação LPU / Guarda-Chuva (Petronect)",
    marginStrategy:
      "Margem por volume e recorrência, defendida por certificação, garantia e conformidade; sem desconto linear.",
  },
  MODEC: {
    modality: "single-source-exclusividade",
    label: "Single Source / Exclusividade Frictape",
    marginStrategy:
      "Defesa de margem, disponibilidade e lead time; proposta exclusiva chega inbound, não se caça.",
  },
};

export const MODALITY_FALLBACK: ModalityInfo = {
  modality: "a-confirmar",
  label: "Modalidade a confirmar",
  marginStrategy:
    "Sem evidência de modalidade: confirmar canal de compra antes de definir estratégia de margem.",
};

const MODALITY_ALIASES: Record<string, string> = {
  prio: "PRIO",
  equinor: "Equinor Brasil",
  "equinor brasil": "Equinor Brasil",
  petrobras: "Petrobras",
  "petrobras s.a.": "Petrobras",
  modec: "MODEC",
  "modec brasil": "MODEC",
};

export function modalityForAccount(accountName: string): ModalityInfo {
  const normalized = accountName.trim().toLowerCase();
  const canonical = MODALITY_ALIASES[normalized] ?? accountName.trim();
  return KNOWN_MODALITIES[canonical] ?? MODALITY_FALLBACK;
}

/**
 * Regra dura: proposta exclusiva Frictape não se caça.
 * Ela chega inbound e vive só no Pipeline/propostas; nunca entra em
 * resultado, filtro, KPI ou contador de caça.
 */
export function isHuntable(candidate: RfqCandidate): boolean {
  return !candidate.exclusiveFrictape;
}

export function huntableCandidates(candidates: RfqCandidate[]): RfqCandidate[] {
  return candidates.filter(isHuntable);
}

/** Forecast do pipeline: bruto e ponderado, só sobre valores informados. */
export function forecast(opportunities: Opportunity[]): {
  grossBrl: number;
  weightedBrl: number;
  counted: number;
} {
  let grossBrl = 0;
  let weightedBrl = 0;
  let counted = 0;
  for (const opp of opportunities) {
    // Forecast é de oportunidades abertas: ganha/perdida não entra.
    if (opp.stage === "ganha" || opp.stage === "perdida") continue;
    if (opp.valueBrl === null || opp.valueBrl < 0) continue;
    const probability = Math.min(1, Math.max(0, opp.probability ?? 0));
    grossBrl += opp.valueBrl;
    weightedBrl += opp.valueBrl * probability;
    counted += 1;
  }
  return { grossBrl, weightedBrl, counted };
}

/**
 * Classificação assistiva determinística de RFQ manual por palavras-chave
 * do portfólio. Assistiva: não afirma especificação, preço ou prazo.
 * Iluminação genérica não implica Frictape; helideck sim.
 */
const PRODUCT_KEYWORDS: Record<Product, string[]> = {
  Frictape: ["helideck", "helideque", "rede antiderrapante", "circle and h", "circulo de toque"],
  Roxtec: ["vedacao", "passagem de cabos", "passagem de tubulacoes", "antepara"],
  Dropsafe: ["queda de objetos", "dropped object", "protecao contra queda", "trabalho em altura"],
  "Wolf Safety": ["area classificada", "atmosfera explosiva", "luminaria", "iluminacao industrial"],
};

export function classifyRfqText(text: string): Product[] {
  const normalized = text
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
  return (Object.keys(PRODUCT_KEYWORDS) as Product[]).filter((product) =>
    PRODUCT_KEYWORDS[product].some((keyword) => normalized.includes(keyword)),
  );
}

/** Parse de valor em R$ digitado: aceita 1500.50, 1.500,50 e R$ 100.000. */
export function parseBrl(raw: string): number | null {
  const cleaned = raw.replace(/R\$/gi, "").trim();
  if (!cleaned) return null;
  const normalized = cleaned.includes(",")
    ? cleaned.replace(/\./g, "").replace(",", ".")
    : /^\d{1,3}(\.\d{3})+$/.test(cleaned)
      ? cleaned.replace(/\./g, "")
      : cleaned;
  const value = Number(normalized);
  return Number.isFinite(value) && value >= 0 ? value : null;
}
