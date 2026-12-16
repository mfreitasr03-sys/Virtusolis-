import { describe, expect, it } from "vitest";
import { answerKnowledge } from "../src/domain/knowledge";
import { clientDraftPt, factoryEmailEn } from "../src/domain/translator";

const input = {
  accountName: "Petrobras",
  product: "Wolf Safety",
  rfqTitle: "Iluminação industrial para área classificada",
  processRef: "7004707427",
  deadline: "04/01/2027",
  scopeNotes: "",
};

describe("Technical Translator", () => {
  it("minuta para a fábrica não vaza estratégia de margem nem inventa condição", () => {
    const en = factoryEmailEn(input).toLowerCase();
    expect(en).not.toContain("margin");
    expect(en).not.toContain("desconto");
    expect(en).toContain("will not commit price or delivery");
    expect(en).toContain("[scope details to be confirmed]");
  });

  it("minuta PT declara confirmação posterior de preço/prazo", () => {
    const pt = clientDraftPt(input);
    expect(pt).toContain("serão confirmados na proposta formal");
    expect(pt).toContain("7004707427");
  });

  it("campo vazio vira lacuna explícita, não chute", () => {
    const en = factoryEmailEn({ ...input, processRef: "", deadline: "" });
    expect(en).toContain("[process reference to be confirmed]");
    expect(en).toContain("[deadline to be confirmed]");
  });
});

describe("Technical Knowledge", () => {
  it("Frictape condicional e exclusiva fora da caça", () => {
    const answer = answerKnowledge("Frictape em embarcação de apoio com helideck?");
    expect(answer.product).toBe("Frictape");
    expect(answer.answer).toContain("condicional");
    expect(answer.needsOfficialManual).toBe(true);
  });

  it("Wolf é cross-sell, não abre conta", () => {
    const answer = answerKnowledge("Wolf Safety abre conta?");
    expect(answer.product).toBe("Wolf Safety");
    expect(answer.answer).toContain("Não abre conta");
  });

  it("pergunta sem base declara lacuna em vez de inventar", () => {
    const answer = answerKnowledge("Qual o torque do parafuso X-9?");
    expect(answer.product).toBeNull();
    expect(answer.answer).toContain("Não tenho base aprovada");
  });
});
