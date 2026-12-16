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
function isHuntable(candidate: RfqCandidate): boolean {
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
  Frictape: [
    "frictape", "helideck", "helideque", "rede antiderrapante", "circle and h",
    "circulo de toque", "landing net", "perimeter safety net",
  ],
  Roxtec: [
    "roxtec", "vedacao", "vedacoes", "passagem de cabos", "passagens de cabos",
    "passagem de tubulacoes", "passagens de tubulacoes", "antepara",
    "cable transit", "bulkhead",
  ],
  Dropsafe: [
    "dropsafe", "queda de objetos", "dropped object", "protecao contra queda",
    "trabalho em altura",
  ],
  "Wolf Safety": [
    "wolf safety", "area classificada", "atmosfera explosiva", "luminaria",
    "iluminacao industrial", "hazardous area", "explosion proof",
  ],
};

function normalizeText(text: string): string {
  return text
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/-/g, " ");
}

/** Casa a frase por palavra inteira, aceitando plural simples (s/es). */
function keywordPattern(keyword: string): RegExp {
  const words = keyword.split(" ").map((word) => {
    const escaped = word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const pluralizable = word.length >= 3 && !["de", "and"].includes(word) && !word.endsWith("s");
    return pluralizable ? `${escaped}(?:e?s)?` : escaped;
  });
  return new RegExp(`(?<![a-z0-9])${words.join("\\s+")}(?![a-z0-9])`);
}

export function classifyRfqText(text: string): Product[] {
  const normalized = normalizeText(text);
  return (Object.keys(PRODUCT_KEYWORDS) as Product[]).filter((product) =>
    PRODUCT_KEYWORDS[product].some((keyword) => keywordPattern(keyword).test(normalized)),
  );
}

/**
 * Exclusividade na RFQ manual: checkbox bloqueia sempre; conta
 * single-source bloqueia sozinha só quando Frictape é o único produto e,
 * com outros produtos, retira Frictape salvando só os outros; nas demais
 * contas todos os produtos salvam; nenhum produto salva com aviso.
 */
export function evaluateRfqExclusivity(input: {
  exclusiveChecked: boolean;
  singleSourceAccount: boolean;
  products: Product[];
}): { blocked: boolean; productsToSave: Product[]; warning: string | null } {
  const others = input.products.filter((product) => product !== "Frictape");
  const hasFrictape = input.products.includes("Frictape");
  const exclusiveFrictape =
    input.exclusiveChecked ||
    (input.singleSourceAccount && hasFrictape && others.length === 0);
  if (!isHuntable({ id: "draft", accountName: "", product: "Frictape", exclusiveFrictape, source: "manual" })) {
    return { blocked: true, productsToSave: [], warning: null };
  }
  if (input.singleSourceAccount && hasFrictape && others.length > 0) {
    return {
      blocked: false,
      productsToSave: others,
      warning: "Frictape ficou fora desta RFQ: registre a parte Frictape no Pipeline/propostas.",
    };
  }
  if (input.products.length === 0) {
    return {
      blocked: false,
      productsToSave: [],
      warning: "Nenhum produto do portfólio detectado: validar manualmente.",
    };
  }
  return { blocked: false, productsToSave: input.products, warning: null };
}

/**
 * Parse de valor em R$ digitado, só formatos brasileiros claros:
 * "1500", "1500.50", "1.500,50", "150.000", "R$ 100.000".
 * Formato ambíguo/americano ("1,500.50", "150,000", "1e5", "0x10")
 * é rejeitado (null), nunca interpretado no chute.
 */
export function parseBrl(raw: string): number | null {
  const cleaned = raw.replace(/R\$/gi, "").trim();
  if (!cleaned) return null;
  let normalized: string;
  if (/^\d+$/.test(cleaned)) {
    normalized = cleaned;
  } else if (/^\d{1,3}(\.\d{3})+(,\d{1,2})?$/.test(cleaned)) {
    normalized = cleaned.replace(/\./g, "").replace(",", ".");
  } else if (/^\d+,\d{1,2}$/.test(cleaned)) {
    normalized = cleaned.replace(",", ".");
  } else if (/^\d+\.\d{1,2}$/.test(cleaned)) {
    normalized = cleaned;
  } else {
    return null;
  }
  const value = Number(normalized);
  return Number.isFinite(value) && value >= 0 ? value : null;
}

export type ParsedInput =
  | { ok: true; value: number | null }
  | { ok: false };

/** Probabilidade digitada: "50", "50%", "12,5", "12,5%"; vazio é null. */
export function parseProbabilityInput(raw: string): ParsedInput {
  const cleaned = raw.trim().replace(/%$/, "").trim();
  if (!cleaned) return { ok: true, value: null };
  if (!/^\d+(?:[.,]\d+)?$/.test(cleaned)) return { ok: false };
  const percent = Number(cleaned.replace(",", "."));
  if (!Number.isFinite(percent) || percent < 0 || percent > 100) return { ok: false };
  return { ok: true, value: percent / 100 };
}

/** Valor digitado: vazio é null; inválido é erro, nunca 0 disfarçado. */
export function parseValueInput(raw: string): ParsedInput {
  if (!raw.trim()) return { ok: true, value: null };
  const value = parseBrl(raw);
  return value === null ? { ok: false } : { ok: true, value };
}
