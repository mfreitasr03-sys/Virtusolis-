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
    const answers = answerKnowledge("Frictape em embarcação de apoio com helideck?");
    expect(answers).toHaveLength(1);
    expect(answers[0].product).toBe("Frictape");
    expect(answers[0].answer).toContain("condicional");
  });

  it("Wolf é cross-sell, não abre conta", () => {
    const answers = answerKnowledge("Wolf Safety abre conta?");
    expect(answers[0].product).toBe("Wolf Safety");
    expect(answers[0].answer).toContain("Não abre conta");
  });

  it("pergunta sem base declara lacuna em vez de inventar", () => {
    const answers = answerKnowledge("Qual o torque do parafuso X-9?");
    expect(answers).toHaveLength(1);
    expect(answers[0].product).toBeNull();
    expect(answers[0].answer).toContain("Não tenho base aprovada");
  });
});

describe("guia rápido do portfólio: palavra inteira e múltiplos produtos", () => {
  it("cabotagem não é Roxtec", () => {
    expect(answerKnowledge("cabotagem no litoral").map((a) => a.product)).toEqual([null]);
  });
  it("altura ou objeto sozinhos não bastam para Dropsafe", () => {
    expect(answerKnowledge("altura").map((a) => a.product)).not.toContain("Dropsafe");
    expect(answerKnowledge("um objeto qualquer").map((a) => a.product)).toEqual([null]);
  });
  it.each([
    "Como evitar queda de ferramentas?",
    "prevenção de quedas",
    "quedas de objetos",
    "trabalhos em altura",
  ])("regressão Dropsafe: %s", (question) => {
    expect(answerKnowledge(question).map((a) => a.product)).toContain("Dropsafe");
  });
  it("plural em todas as palavras: áreas classificadas é Wolf Safety", () => {
    expect(answerKnowledge("áreas classificadas").map((a) => a.product)).toContain("Wolf Safety");
  });
  it("plural em todas as palavras: redes antiderrapantes é Frictape", () => {
    expect(answerKnowledge("redes antiderrapantes").map((a) => a.product)).toContain("Frictape");
  });
  it("pergunta com dois produtos mostra os dois", () => {
    const products = answerKnowledge("Frictape no helideck e Wolf Safety em área classificada?").map((a) => a.product);
    expect(products).toEqual(expect.arrayContaining(["Frictape", "Wolf Safety"]));
    expect(products).toHaveLength(2);
  });
});
