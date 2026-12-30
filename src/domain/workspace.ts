import { featuredRfqSuggestion } from "./featuredRfq";
import { evaluateRfqExclusivity, modalityForAccount } from "./rules";
import { hasMarginLeak } from "./translator";
import type { Product } from "./types";
import { buildAccountCardFromFields, type AccountCardFields } from "./radarCard";

export const CHANNELS = [
  "#geral-virtusolis",
  "#cotacoes-rfq",
  "#comex-importacao",
  "#bd-operadoras",
] as const;

/** Canais que o procurement pode ler e usar; o resto é negado no servidor. */
export const CANAIS_PROCUREMENT = ["#cotacoes-rfq", "#comex-importacao"] as const;

type CanalWorkspace = (typeof CHANNELS)[number];

export interface DicaTela {
  id: string;
  texto: string;
}

/**
 * Dicas fixas do próprio código. O servidor aceita só estes ids: texto
 * livre não entra como card de Dicas.
 */
const DICAS: Record<string, DicaTela[]> = {
  "/": [
    {
      id: "dashboard-contas-a-sem-portal",
      texto:
        "Comece pelas contas A sem portal identificado: confirmar canal de compra é a próxima ação de lista.",
    },
  ],
  "/radar": [
    {
      id: "radar-primeira-onda",
      texto: "Filtre por prioridade A e maior aderência para montar a primeira onda.",
    },
    {
      id: "radar-papeis-compra",
      texto:
        "Contato comprador executa a compra; especificador aprova tecnicamente. Leia os dois papéis nesta ordem. Lista não é autorização de contato: ninguém é abordado sem palavra de Marlon.",
    },
  ],
  "/rfq": [
    {
      id: "rfq-classificacao-assistiva",
      texto:
        "Cole a RFQ que você caçou: a classificação é assistiva e não afirma preço nem prazo.",
    },
    {
      id: "rfq-exclusiva-pipeline",
      texto: "Exclusiva Frictape não entra aqui: ela chega inbound e vive no Pipeline.",
    },
  ],
  "/tradutor": [
    {
      id: "tradutor-sem-margem",
      texto: "A minuta para a fábrica nunca leva estratégia de margem.",
    },
    {
      id: "tradutor-lacuna-explicita",
      texto: "Campo vazio vira [a confirmar]: melhor lacuna explícita que chute.",
    },
  ],
  "/pipeline": [
    {
      id: "pipeline-forecast-valor",
      texto: "Forecast ponderado só conta oportunidade com valor informado.",
    },
    {
      id: "pipeline-single-source",
      texto: "Single-source Frictape fica aqui, com defesa de margem e lead time.",
    },
  ],
  "/conhecimento": [
    {
      id: "conhecimento-manual-oficial",
      texto:
        "Especificação fina depende de manual oficial: a resposta assistiva sinaliza a lacuna.",
    },
  ],
  "/workspace": [
    {
      id: "workspace-canais-compartilhados",
      texto:
        "Mensagens e cards dos canais são compartilhados com a equipe; nada é enviado para fora do sistema.",
    },
  ],
  "/pessoas": [
    {
      id: "pessoas-papeis-servidor",
      texto: "Pessoas e papéis são gerenciados pelo administrador e valem no servidor.",
    },
  ],
};

export function telaDasDicas(pathname: string): string {
  return Object.hasOwn(DICAS, pathname) ? pathname : "/";
}

export function dicasDaTela(tela: string, agora = new Date()): DicaTela[] {
  const dicas = [...(DICAS[tela] ?? DICAS["/"])];
  if (tela === "/") {
    const destaque = featuredRfqSuggestion(agora);
    if (destaque) dicas.push({ id: "dashboard-rfq-destaque", texto: destaque });
  }
  return dicas;
}


export interface CardMontado {
  canal: CanalWorkspace;
  titulo: string;
  texto: string;
  aviso: string | null;
}

function registro(valor: unknown): Record<string, unknown> | null {
  return typeof valor === "object" && valor !== null && !Array.isArray(valor)
    ? (valor as Record<string, unknown>)
    : null;
}

function camposFechados(
  campos: Record<string, unknown>,
  permitidos: readonly string[],
): string | null {
  const desconhecido = Object.keys(campos).find((campo) => !permitidos.includes(campo));
  return desconhecido
    ? `Campo não permitido neste card: ${desconhecido}. Nada foi compartilhado.`
    : null;
}

function textoCampo(
  campos: Record<string, unknown>,
  campo: string,
  limite: number,
  obrigatorio = false,
): string | null {
  const valor = campos[campo];
  if (typeof valor !== "string" || Array.from(valor).length > limite) return null;
  if (obrigatorio && !valor.trim()) return null;
  return valor;
}

const PRODUTOS: Product[] = ["Frictape", "Roxtec", "Dropsafe", "Wolf Safety"];

/**
 * Monta card automático no servidor a partir de tipo e lista fechada de
 * campos. Campo desconhecido (contato, margem ou qualquer outro) recusa o
 * card inteiro; título e texto nascem aqui, não no navegador.
 */
export function montarCardWorkspace(
  origem: unknown,
  canalPedido: unknown,
  camposBrutos: unknown,
  agora = new Date(),
): CardMontado | { erro: string; status: number } {
  const campos = registro(camposBrutos);
  if (!campos) return { erro: "Dados do card inválidos. Nada foi compartilhado.", status: 400 };
  if (!(CHANNELS as readonly string[]).includes(canalPedido as string)) {
    return { erro: "Canal inválido. Nada foi compartilhado.", status: 400 };
  }
  const canal = canalPedido as CanalWorkspace;

  if (origem === "radar") {
    if (canal !== "#bd-operadoras") {
      return { erro: "Card do Radar vai para #bd-operadoras. Nada foi compartilhado.", status: 400 };
    }
    const permitidos = [
      "nome", "prioridade", "segmento", "maiorAderencia", "ofertaAbertura",
      "crossSell", "portal", "proximaAcao",
    ] as const;
    const desconhecido = camposFechados(campos, permitidos);
    if (desconhecido) return { erro: desconhecido, status: 400 };
    const valores = Object.fromEntries(
      permitidos.map((campo) => [campo, textoCampo(campos, campo, 1000, campo === "nome")]),
    ) as Record<(typeof permitidos)[number], string | null>;
    if (Object.values(valores).some((valor) => valor === null)) {
      return { erro: "Dados da conta inválidos ou longos demais. Nada foi compartilhado.", status: 400 };
    }
    if (!["A", "B", "C"].includes(valores.prioridade as string)) {
      return { erro: "Prioridade da conta inválida. Nada foi compartilhado.", status: 400 };
    }
    const card = buildAccountCardFromFields(valores as AccountCardFields);
    if (hasMarginLeak(`${card.title}\n${card.body}`)) {
      return { erro: "Card recusado: o conteúdo cita margem/desconto. Nada foi compartilhado.", status: 422 };
    }
    return { canal, titulo: card.title, texto: card.body, aviso: null };
  }

  if (origem === "rfq") {
    if (canal !== "#cotacoes-rfq") {
      return { erro: "Card de RFQ vai para #cotacoes-rfq. Nada foi compartilhado.", status: 400 };
    }
    const permitidos = ["conta", "titulo", "referencia", "prazo", "exclusiva", "produtos"] as const;
    const desconhecido = camposFechados(campos, permitidos);
    if (desconhecido) return { erro: desconhecido, status: 400 };
    const conta = textoCampo(campos, "conta", 300);
    const titulo = textoCampo(campos, "titulo", 500);
    const referencia = textoCampo(campos, "referencia", 200);
    const prazo = textoCampo(campos, "prazo", 100);
    if (conta === null || titulo === null || referencia === null || prazo === null ||
        typeof campos.exclusiva !== "boolean" || !Array.isArray(campos.produtos) ||
        campos.produtos.some((produto) => !PRODUTOS.includes(produto as Product)) ||
        new Set(campos.produtos).size !== campos.produtos.length) {
      return { erro: "Dados da RFQ inválidos. Nada foi compartilhado.", status: 400 };
    }
    const exclusividade = evaluateRfqExclusivity({
      exclusiveChecked: campos.exclusiva,
      singleSourceAccount: modalityForAccount(conta).modality === "single-source-exclusividade",
      products: campos.produtos as Product[],
    });
    if (exclusividade.blocked) {
      return {
        erro: "Exclusiva Frictape não vai para #cotacoes-rfq como caça: ela vive no Pipeline.",
        status: 422,
      };
    }
    const tituloCard = `RFQ: ${titulo.trim() || "sem título"}`;
    const texto = `${conta} · ${referencia} · prazo ${prazo} · produtos: ${exclusividade.productsToSave.join(", ") || "a validar"}`;
    if (hasMarginLeak(`${tituloCard}\n${texto}`)) {
      return { erro: "Card recusado: o conteúdo cita margem/desconto. Nada foi compartilhado.", status: 422 };
    }
    return { canal, titulo: tituloCard, texto, aviso: exclusividade.warning };
  }

  if (origem === "translator") {
    if (canal !== "#comex-importacao") {
      return { erro: "Minuta vai para #comex-importacao. Nada foi compartilhado.", status: 400 };
    }
    const permitidos = ["produto", "conta", "minuta"] as const;
    const desconhecido = camposFechados(campos, permitidos);
    if (desconhecido) return { erro: desconhecido, status: 400 };
    const produto = textoCampo(campos, "produto", 100);
    const conta = textoCampo(campos, "conta", 300);
    const minuta = textoCampo(campos, "minuta", Number.MAX_SAFE_INTEGER, true);
    if (produto === null || conta === null || minuta === null) {
      return { erro: "Dados da minuta inválidos. Nada foi compartilhado.", status: 400 };
    }
    if (Array.from(minuta).length > 20_000) {
      return {
        erro: "Minuta longa demais: o limite é 20000 caracteres e nada foi cortado nem compartilhado. Encurte a minuta e tente de novo.",
        status: 413,
      };
    }
    if (produto.trim() && !PRODUTOS.includes(produto.trim() as Product)) {
      return { erro: "Produto da minuta inválido. Nada foi compartilhado.", status: 400 };
    }
    const titulo = `Minuta fábrica: ${produto.trim() || "produto a confirmar"}${conta.trim() ? ` — ${conta.trim()}` : ""}`;
    if (hasMarginLeak(minuta) || hasMarginLeak(titulo)) {
      return {
        erro: "Bloqueado: a minuta contém margem/desconto. Remova antes de compartilhar.",
        status: 422,
      };
    }
    return { canal, titulo, texto: minuta, aviso: null };
  }

  if (origem === "dicas") {
    const permitidos = ["tela", "dicas"] as const;
    const desconhecido = camposFechados(campos, permitidos);
    if (desconhecido) return { erro: desconhecido, status: 400 };
    if (typeof campos.tela !== "string" || !Object.hasOwn(DICAS, campos.tela) ||
        !Array.isArray(campos.dicas) || campos.dicas.length === 0 ||
        campos.dicas.some((dica) => typeof dica !== "string") ||
        new Set(campos.dicas).size !== campos.dicas.length) {
      return { erro: "Dicas inválidas. Nada foi compartilhado.", status: 400 };
    }
    const conhecidas = new Map(dicasDaTela(campos.tela, agora).map((dica) => [dica.id, dica.texto]));
    const textos: string[] = [];
    for (const id of campos.dicas as string[]) {
      const texto = conhecidas.get(id);
      if (!texto) {
        return { erro: "Dica desconhecida ou não mais disponível. Nada foi compartilhado.", status: 400 };
      }
      textos.push(texto);
    }
    return { canal, titulo: "Dicas da tela", texto: textos.join("\n"), aviso: null };
  }

  return { erro: "Origem do card inválida. Nada foi compartilhado.", status: 400 };
}
