import type { SeedData } from "./types";

type Account = SeedData["accounts"][number];
type Offer = SeedData["offers"][number];

/**
 * Card da conta para #bd-operadoras: só os campos combinados, sem contato
 * e sem estratégia de margem. A observação do portal fica fora.
 */
export function buildAccountCard(account: Account, offer: Offer) {
  const portal = account.portal.identified
    ? `${account.portal.name} (confiança ${account.portal.confidence.toLowerCase()})`
    : account.portal.name;
  return {
    title: `Conta: ${account.name}`,
    body: [
      `Nome: ${account.name}`,
      `Prioridade: ${account.priority}`,
      `Segmento: ${account.segment}`,
      `Maior aderência: ${offer.strongestFit}`,
      `Oferta de abertura: ${offer.openingOffer}`,
      `Cross-sell: ${offer.crossSell}`,
      `Portal: ${portal}`,
      `Próxima ação de lista: ${offer.nextListAction}`,
    ].join("\n"),
  };
}
