/**
 * Único registro da RFQ real em destaque (fonte pública consultada em
 * 16/12/2026), usado no Dashboard, na tela de RFQ e no Copilot.
 * Participação da Virtusolis não afirmada; sem valor, quantidade ou
 * vencedor inventados.
 */
export const FEATURED_RFQ = {
  processRef: "7004707427",
  accountName: "Petrobras",
  portal: "Petronect",
  product: "Wolf Safety",
  title: "Iluminação industrial para área classificada",
  publishedLabel: "11/12/2026",
  sourceCheckedLabel: "16/12/2026",
  deadlineLabel: "04/01/2027",
  // Prazo inclusivo até o fim de 04/01/2027 em São Paulo.
  deadlineEndIso: "2027-01-04T23:59:59.999-03:00",
} as const;

export function isFeaturedRfqOpen(now: Date): boolean {
  return now.getTime() <= new Date(FEATURED_RFQ.deadlineEndIso).getTime();
}

/** Sugestão do Copilot: some depois do prazo, sem afirmar participação. */
export function featuredRfqSuggestion(now: Date): string | null {
  if (!isFeaturedRfqOpen(now)) return null;
  return (
    `RFQ real da ${FEATURED_RFQ.accountName} (${FEATURED_RFQ.processRef}) ` +
    `vence ${FEATURED_RFQ.deadlineLabel}: validar cadastro/qualificação no ${FEATURED_RFQ.portal}.`
  );
}
