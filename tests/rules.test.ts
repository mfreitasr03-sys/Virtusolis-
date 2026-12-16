import { describe, expect, it } from "vitest";
import {
  classifyRfqText,
  evaluateRfqExclusivity,
  forecast,
  modalityForAccount,
  parseBrl,
} from "../src/domain/rules";
import type { Opportunity } from "../src/domain/types";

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
  it("exclui exclusiva da caça e mantém contexto não exclusivo", () => {
    expect(
      evaluateRfqExclusivity({
        exclusiveChecked: true, singleSourceAccount: false, products: ["Frictape"],
      }).blocked,
    ).toBe(true);
    expect(
      evaluateRfqExclusivity({
        exclusiveChecked: false, singleSourceAccount: false, products: ["Frictape"],
      }).blocked,
    ).toBe(false);
    expect(
      evaluateRfqExclusivity({
        exclusiveChecked: false, singleSourceAccount: false, products: ["Wolf Safety"],
      }).blocked,
    ).toBe(false);
  });
});

describe("forecast do pipeline", () => {
  it("calcula bruto e ponderado só sobre valores informados", () => {
    const opportunities: Opportunity[] = [
      { id: "a", accountName: "PRIO", title: "x", stage: "proposta", valueBrl: 100_000, probability: 0.5, exclusiveFrictape: false },
      { id: "b", accountName: "MODEC", title: "y", stage: "negociacao", valueBrl: 200_000, probability: 0.25, exclusiveFrictape: true },
      { id: "c", accountName: "Equinor Brasil", title: "z", stage: "qualificacao", valueBrl: null, probability: 0.9, exclusiveFrictape: false },
      { id: "d", accountName: "X", title: "w", stage: "proposta", valueBrl: 50_000, probability: null, exclusiveFrictape: false },
    ];
    expect(forecast(opportunities)).toEqual({ grossBrl: 350_000, weightedBrl: 100_000, counted: 3 });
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

describe("forecast, modalidade, classificação e parseBrl em casos-limite", () => {
  it("forecast exclui ganha/perdida e valor negativo", () => {
    const opportunities: Opportunity[] = [
      { id: "a", accountName: "X", title: "x", stage: "perdida", valueBrl: 500_000, probability: 0.9, exclusiveFrictape: false },
      { id: "b", accountName: "X", title: "y", stage: "ganha", valueBrl: 100_000, probability: 1, exclusiveFrictape: false },
      { id: "c", accountName: "X", title: "z", stage: "proposta", valueBrl: -50_000, probability: 0.5, exclusiveFrictape: false },
      { id: "d", accountName: "X", title: "w", stage: "proposta", valueBrl: 10_000, probability: 0.5, exclusiveFrictape: false },
    ];
    expect(forecast(opportunities)).toEqual({ grossBrl: 10_000, weightedBrl: 5_000, counted: 1 });
  });

  it("modalidade tolera caixa, espaço e alias", () => {
    expect(modalityForAccount("equinor").modality).toBe("via-epcista-capex");
    expect(modalityForAccount("PRIO ").modality).toBe("rfq-competitiva-avl");
    expect(modalityForAccount("MODEC Brasil").modality).toBe("single-source-exclusividade");
    expect(modalityForAccount("Petrobras S.A.").modality).toBe("licitacao-lpu-guarda-chuva");
  });

  it("classificação sem acento e sem falso positivo de trânsito", () => {
    expect(classifyRfqText("Iluminacao industrial para area classificada")).toEqual(["Wolf Safety"]);
    expect(classifyRfqText("Servico de transito e transporte")).toEqual([]);
  });

  it("parseBrl aceita formatos brasileiros e rejeita inválido", () => {
    expect(parseBrl("1500.50")).toBe(1500.5);
    expect(parseBrl("1.500,50")).toBe(1500.5);
    expect(parseBrl("R$ 100.000")).toBe(100000);
    expect(parseBrl("abc")).toBeNull();
    expect(parseBrl("-10")).toBeNull();
  });
});
