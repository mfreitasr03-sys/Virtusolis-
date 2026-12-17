import type { SeedData } from "./types";

type Account = SeedData["accounts"][number];
type Offer = SeedData["offers"][number];

/** Campos fechados do card da conta: sem contato e sem margem. */
export interface AccountCardFields {
  nome: string;
  prioridade: string;
  segmento: string;
  maiorAderencia: string;
  ofertaAbertura: string;
  crossSell: string;
  portal: string;
  proximaAcao: string;
}

export function accountCardFields(account: Account, offer: Offer): AccountCardFields {
  return {
    nome: account.name,
    prioridade: account.priority,
    segmento: account.segment,
    maiorAderencia: offer.strongestFit,
    ofertaAbertura: offer.openingOffer,
    crossSell: offer.crossSell,
    portal: account.portal.identified
      ? `${account.portal.name} (confiança ${account.portal.confidence.toLowerCase()})`
      : account.portal.name,
    proximaAcao: offer.nextListAction,
  };
}

/**
 * Card da conta para #bd-operadoras: só os campos combinados, sem contato
 * e sem estratégia de margem. A observação do portal fica fora. O servidor
 * monta o mesmo card a partir dos campos fechados.
 */
export function buildAccountCardFromFields(fields: AccountCardFields) {
  return {
    title: `Conta: ${fields.nome}`,
    body: [
      `Nome: ${fields.nome}`,
      `Prioridade: ${fields.prioridade}`,
      `Segmento: ${fields.segmento}`,
      `Maior aderência: ${fields.maiorAderencia}`,
      `Oferta de abertura: ${fields.ofertaAbertura}`,
      `Cross-sell: ${fields.crossSell}`,
      `Portal: ${fields.portal}`,
      `Próxima ação de lista: ${fields.proximaAcao}`,
    ].join("\n"),
  };
}

export function buildAccountCard(account: Account, offer: Offer) {
  return buildAccountCardFromFields(accountCardFields(account, offer));
}
