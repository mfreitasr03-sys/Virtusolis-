import { foldText } from "./text";

/** Conta gravada quando a RFQ/oportunidade nasce sem conta informada. */
const UNCONFIRMED_ACCOUNT = "Conta a confirmar";

/**
 * Link do atalho RFQ → Pipeline: só pré-preenche conta, título e a
 * marcação de exclusiva. Valor e probabilidade nunca são inventados.
 */
export function pipelineHrefFromRfq(input: {
  accountName: string;
  title: string;
  exclusive: boolean;
}): string {
  const params = new URLSearchParams();
  if (input.accountName && input.accountName !== UNCONFIRMED_ACCOUNT) {
    params.set("conta", input.accountName);
  }
  if (input.title) params.set("titulo", input.title);
  if (input.exclusive) params.set("exclusiva", "1");
  const query = params.toString();
  return query ? `/pipeline?${query}` : "/pipeline";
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
