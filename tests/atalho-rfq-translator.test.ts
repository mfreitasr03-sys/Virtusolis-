import { describe, expect, it } from "vitest";
import { translatorHrefFromRfq } from "../src/domain/pipelineLink";
import { clientDraftPt, factoryEmailEn } from "../src/domain/translator";

const base = {
  accountName: "Petróleo & Gás 100%",
  title: "Rede #1 antiderrapante",
  processRef: "7004/2027 & cia",
  deadline: "04/01/2027",
};

describe("atalho da RFQ para o Translator", () => {
  it("leva conta, título, referência e prazo com acento, &, % e # sem quebrar os parâmetros", () => {
    const href = translatorHrefFromRfq({ ...base, products: ["Frictape"] });
    const params = new URLSearchParams(href.split("?")[1]);
    expect(href.startsWith("/tradutor?")).toBe(true);
    expect(params.get("conta")).toBe("Petróleo & Gás 100%");
    expect(params.get("titulo")).toBe("Rede #1 antiderrapante");
    expect(params.get("referencia")).toBe("7004/2027 & cia");
    expect(params.get("prazo")).toBe("04/01/2027");
    expect(params.get("produto")).toBe("Frictape");
  });

  it("RFQ sem conta chega com a conta vazia", () => {
    const href = translatorHrefFromRfq({ ...base, accountName: "Conta a confirmar", products: ["Wolf Safety"] });
    const params = new URLSearchParams(href.split("?")[1]);
    expect(params.get("conta")).toBeNull();
  });

  it("vários produtos ou nenhum não escolhem produto pelo usuário", () => {
    for (const products of [["Frictape", "Wolf Safety"], []]) {
      const params = new URLSearchParams(translatorHrefFromRfq({ ...base, products }).split("?")[1]);
      expect(params.get("produto")).toBe("escolher");
    }
  });
});

describe("minuta sem produto escolhido", () => {
  const input = {
    accountName: "",
    product: "",
    rfqTitle: "Iluminação",
    processRef: "7004707427",
    deadline: "04/01/2027",
    scopeNotes: "",
  };

  it("indica produto a confirmar nas duas minutas, sem conta fantasma", () => {
    expect(factoryEmailEn(input)).toContain("[product to be confirmed]");
    expect(factoryEmailEn(input)).not.toContain("Conta a confirmar");
    expect(clientDraftPt(input)).toContain("[produto a confirmar]");
    expect(clientDraftPt(input)).not.toContain("Conta a confirmar");
  });

  it("conta gravada como a confirmar nunca aparece na minuta", () => {
    const en = factoryEmailEn({ ...input, accountName: "Conta a confirmar", product: "Wolf Safety" });
    expect(en).not.toContain("Conta a confirmar");
    expect(en).toContain("[client to be confirmed]");
  });
});
