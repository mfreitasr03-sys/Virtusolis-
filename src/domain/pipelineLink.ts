import { foldText } from "./text";

/** Conta gravada quando a RFQ/oportunidade nasce sem conta informada. */
export const UNCONFIRMED_ACCOUNT = "Conta a confirmar";

function rfqHref(path: string, entries: [string, string][]): string {
  const params = new URLSearchParams();
  for (const [key, value] of entries) {
    if (value) params.set(key, value);
  }
  const query = params.toString();
  return query ? `${path}?${query}` : path;
}

function accountParam(accountName: string): string {
  return accountName && accountName !== UNCONFIRMED_ACCOUNT ? accountName : "";
}

/**
 * Link do atalho RFQ → Pipeline: só pré-preenche conta, título e a
 * marcação de exclusiva. Valor e probabilidade nunca são inventados.
 */
export function pipelineHrefFromRfq(input: {
  accountName: string;
  title: string;
  exclusive: boolean;
}): string {
  return rfqHref("/pipeline", [
    ["conta", accountParam(input.accountName)],
    ["titulo", input.title],
    ["exclusiva", input.exclusive ? "1" : ""],
  ]);
}

/**
 * Link do atalho RFQ → Translator: pré-preenche conta, título, referência
 * e prazo. Produto único chega selecionado; vários ou nenhum chegam como
 * "escolher", para o sistema não escolher pelo usuário. O texto colado da
 * RFQ nunca vai: as notas de escopo chegam vazias.
 */
export function translatorHrefFromRfq(input: {
  accountName: string;
  title: string;
  processRef: string;
  deadline: string;
  products: string[];
}): string {
  return rfqHref("/tradutor", [
    ["conta", accountParam(input.accountName)],
    ["titulo", input.title],
    ["referencia", input.processRef],
    ["prazo", input.deadline],
    ["produto", input.products.length === 1 ? input.products[0] : "escolher"],
  ]);
}

function comparable(text: string): string {
  return foldText(text).trim();
}

function comparableAccount(accountName: string): string {
  const folded = comparable(accountName);
  return folded === comparable(UNCONFIRMED_ACCOUNT) ? "" : folded;
}

/** Mesma conta e mesmo título, ignorando acento, caixa e pontas. */
export function hasSameAccountAndTitle(
  opportunities: { accountName: string; title: string }[],
  accountName: string,
  title: string,
): boolean {
  if (!comparable(title)) return false;
  return opportunities.some(
    (opp) =>
      comparableAccount(opp.accountName) === comparableAccount(accountName) &&
      comparable(opp.title) === comparable(title),
  );
}
