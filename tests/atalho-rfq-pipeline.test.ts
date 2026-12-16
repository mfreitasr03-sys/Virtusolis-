import { describe, expect, it } from "vitest";
import { hasSameAccountAndTitle, pipelineHrefFromRfq } from "../src/domain/pipelineLink";

describe("atalho da RFQ para o Pipeline", () => {
  it("leva conta e título com acento, &, % e # sem quebrar os parâmetros", () => {
    const href = pipelineHrefFromRfq({
      accountName: "Petróleo & Gás 100%",
      title: "Rede #1 antiderrapante",
      exclusive: false,
    });
    const params = new URLSearchParams(href.split("?")[1]);
    expect(href.startsWith("/pipeline?")).toBe(true);
    expect(params.get("conta")).toBe("Petróleo & Gás 100%");
    expect(params.get("titulo")).toBe("Rede #1 antiderrapante");
    expect(params.get("exclusiva")).toBeNull();
  });

  it("RFQ sem conta chega com o campo Conta vazio", () => {
    const href = pipelineHrefFromRfq({ accountName: "Conta a confirmar", title: "Iluminação", exclusive: false });
    const params = new URLSearchParams(href.split("?")[1]);
    expect(params.get("conta")).toBeNull();
    expect(params.get("titulo")).toBe("Iluminação");
  });

  it("exclusiva bloqueada leva a marcação ligada, mesmo com título vazio", () => {
    const href = pipelineHrefFromRfq({ accountName: "MODEC", title: "", exclusive: true });
    const params = new URLSearchParams(href.split("?")[1]);
    expect(params.get("conta")).toBe("MODEC");
    expect(params.get("titulo")).toBeNull();
    expect(params.get("exclusiva")).toBe("1");
  });
});

describe("aviso de oportunidade duplicada", () => {
  const existing = [{ accountName: "Petrobras", title: "Iluminação de área classificada" }];

  it("reconhece mesma conta e título ignorando acento, maiúscula e espaços nas pontas", () => {
    expect(hasSameAccountAndTitle(existing, " petrobras ", "ILUMINACAO DE AREA CLASSIFICADA ")).toBe(true);
  });

  it("conta ou título diferentes não avisam", () => {
    expect(hasSameAccountAndTitle(existing, "PRIO", "Iluminação de área classificada")).toBe(false);
    expect(hasSameAccountAndTitle(existing, "Petrobras", "Rede de helideque")).toBe(false);
    expect(hasSameAccountAndTitle(existing, "Petrobras", "")).toBe(false);
  });

  it("oportunidade salva sem conta conta como mesma conta do campo vazio", () => {
    const semConta = [{ accountName: "Conta a confirmar", title: "Iluminação" }];
    expect(hasSameAccountAndTitle(semConta, "", "iluminação")).toBe(true);
  });
});
