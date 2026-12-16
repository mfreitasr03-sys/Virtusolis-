import { foldText } from "./text";
import type { Product } from "./types";

export interface KnowledgeAnswer {
  product: Product | null;
  answer: string;
  crossSell: string;
}

const KNOWLEDGE: { keywords: string[]; product: Product; answer: string; crossSell: string }[] = [
  {
    keywords: ["helideck", "helideque", "rede antiderrapante", "frictape"],
    product: "Frictape",
    answer:
      "Frictape é a oferta de abertura em ativos com helideck confirmado (FPSO, plataforma, sonda, PLSV). Em embarcação de apoio, a aderência é condicional: confirmar helideck ativo a ativo antes de propor. Proposta exclusiva/single-source chega inbound e vive no Pipeline — não se caça.",
    crossSell: "Dropsafe em convés/altura e Wolf Safety em área classificada do mesmo ativo.",
  },
  {
    keywords: ["vedacao", "cabo", "antepara", "roxtec"],
    product: "Roxtec",
    answer:
      "Roxtec abre conta em estaleiro, retrofit e projeto novo, onde há passagem de cabos/tubulações por anteparas e conveses. A entrada é por especificação em projeto (engenharia/EPCista), não por RFQ pública.",
    crossSell: "Frictape se o ativo tiver helideck; Wolf Safety nas áreas classificadas do projeto.",
  },
  {
    keywords: ["queda", "dropsafe", "trabalho em altura", "dropped objects", "dropped object"],
    product: "Dropsafe",
    answer:
      "Dropsafe trata de prevenção de queda de objetos em trabalho em altura offshore. Abre conta onde há operação/manutenção em altura estruturada; nos demais casos entra como cross-sell de segurança.",
    crossSell: "Wolf Safety para iluminação em área classificada nas mesmas frentes de manutenção.",
  },
  {
    keywords: ["wolf", "iluminacao", "luminaria", "area classificada", "explosiva"],
    product: "Wolf Safety",
    answer:
      "Wolf Safety é cross-sell de segurança em área classificada (iluminação industrial/portátil Ex). Não abre conta sozinho; na Petrobras o jogo é licitação via Petronect, com certificação Inmetro/OCP e conformidade Ex como defesa de margem.",
    crossSell: "Frictape no helideck do ativo e Dropsafe nas frentes em altura.",
  },
];

function keywordPattern(keyword: string): RegExp {
  // Plural aceito em cada palavra da expressão, não só na última
  // ("trabalhos em altura", "áreas classificadas", "redes antiderrapantes").
  const words = keyword
    .split(" ")
    .map((word) => `${word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?:e?s)?`);
  return new RegExp(`\\b${words.join("\\s+")}\\b`);
}

/**
 * Guia rápido do portfólio: resposta assistiva determinística, por palavra
 * inteira (plural aceito). Pergunta com mais de um produto mostra todos.
 * Especificação fina exige manual oficial (aviso fixo na tela).
 */
export function answerKnowledge(question: string): KnowledgeAnswer[] {
  const normalized = foldText(question);
  const hits = KNOWLEDGE.filter((entry) =>
    entry.keywords.some((keyword) => keywordPattern(keyword).test(normalized)),
  );
  if (hits.length === 0) {
    return [
      {
        product: null,
        answer:
          "Não tenho base aprovada para responder isso com segurança. Reformule citando o produto (Frictape, Roxtec, Dropsafe, Wolf Safety) ou consulte o manual oficial do fabricante.",
        crossSell: "",
      },
    ];
  }
  return hits.map((hit) => ({
    product: hit.product,
    answer: hit.answer,
    crossSell: hit.crossSell,
  }));
}
