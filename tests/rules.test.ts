import { describe, expect, it } from "vitest";
import {
  classifyRfqText,
  forecast,
  huntableCandidates,
  modalityForAccount,
} from "../src/domain/rules";
import type { Opportunity, RfqCandidate } from "../src/domain/types";

describe("modalidade de compra", () => {
  it("afirma modalidade só onde há evidência", () => {
    expect(modalityForAccount("PRIO").modality).toBe("rfq-competitiva-avl");
    expect(modalityForAccount("Equinor Brasil").modality).toBe("via-epcista-capex");
    expect(modalityForAccount("Petrobras").modality).toBe("licitacao-lpu-guarda-chuva");
    expect(modalityForAccount("MODEC").modality).toBe("single-source-exclusividade");
  });

  it("cai no fallback explícito sem evidência, sem chutar", () => {
    const info = modalityForAccount("Conta Sem Evidência");
    expect(info.modality).toBe("a-confirmar");
    expect(info.label).toBe("Modalidade a confirmar");
  });
});

describe("regra dura: exclusiva Frictape não se caça", () => {
  const candidates: RfqCandidate[] = [
    { id: "1", accountName: "MODEC", product: "Frictape", exclusiveFrictape: true, source: "inbound" },
    { id: "2", accountName: "Equinor Brasil", product: "Frictape", exclusiveFrictape: false, source: "manual" },
    { id: "3", accountName: "Petrobras", product: "Wolf Safety", exclusiveFrictape: false, source: "fonte-publica" },
  ];

  it("exclui exclusiva da caça e mantém contexto não exclusivo", () => {
    expect(huntableCandidates(candidates).map((c) => c.id)).toEqual(["2", "3"]);
  });
});

describe("forecast do pipeline", () => {
  it("calcula bruto e ponderado só sobre valores informados", () => {
    const opportunities: Opportunity[] = [
      { id: "a", accountName: "PRIO", title: "x", stage: "proposta", valueBrl: 100_000, probability: 0.5, exclusiveFrictape: false },
      { id: "b", accountName: "MODEC", title: "y", stage: "negociacao", valueBrl: 200_000, probability: 0.25, exclusiveFrictape: true },
      { id: "c", accountName: "Equinor Brasil", title: "z", stage: "qualificacao", valueBrl: null, probability: 0.9, exclusiveFrictape: false },
    ];
    expect(forecast(opportunities)).toEqual({ grossBrl: 300_000, weightedBrl: 100_000, counted: 2 });
  });

  it("limita probabilidade ao intervalo 0..1", () => {
    const opportunities: Opportunity[] = [
      { id: "a", accountName: "PRIO", title: "x", stage: "proposta", valueBrl: 10_000, probability: 2, exclusiveFrictape: false },
    ];
    expect(forecast(opportunities).weightedBrl).toBe(10_000);
  });
});

describe("classificação assistiva de RFQ manual", () => {
  it("iluminação em área classificada é Wolf, não Frictape", () => {
    expect(classifyRfqText("Aquisição de iluminação industrial para área classificada")).toEqual([
      "Wolf Safety",
    ]);
  });

  it("helideck é Frictape", () => {
    expect(classifyRfqText("Rede antiderrapante de helideck para FPSO")).toContain("Frictape");
  });

  it("texto sem aderência não força produto", () => {
    expect(classifyRfqText("Contratação de serviço de limpeza predial")).toEqual([]);
  });
});
