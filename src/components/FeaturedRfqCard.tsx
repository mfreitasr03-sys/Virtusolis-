"use client";

import { FEATURED_RFQ } from "../domain/featuredRfq";
import { useFeaturedRfqOpen } from "./useFeaturedRfqOpen";

/**
 * Card da RFQ em destaque. Aberto/encerrado depende da data, então é
 * calculado no navegador; o restante do Dashboard é arquivo pronto.
 */
export function FeaturedRfqCard() {
  const featuredOpen = useFeaturedRfqOpen();
  return (
    <article className="card rfq-real">
      <span className="badge">
        {featuredOpen
          ? `RFQ REAL · FONTE PÚBLICA ${FEATURED_RFQ.sourceCheckedLabel}`
          : `RFQ REAL ENCERRADA · PRAZO ${FEATURED_RFQ.deadlineLabel}`}
      </span>
      <h3>{FEATURED_RFQ.accountName} via {FEATURED_RFQ.portal} — processo {FEATURED_RFQ.processRef}</h3>
      <p>
        {FEATURED_RFQ.title} (<strong>{FEATURED_RFQ.product}</strong>),
        publicada em {FEATURED_RFQ.publishedLabel},{" "}
        {featuredOpen ? (
          <>prazo até <strong>{FEATURED_RFQ.deadlineLabel}</strong>.</>
        ) : (
          <>prazo encerrado em <strong>{FEATURED_RFQ.deadlineLabel}</strong>.</>
        )}
      </p>
      <p>
        Modalidade: licitação pública Petronect. Estratégia: margem defendida por
        certificação, garantia e conformidade Ex, sem desconto linear.
      </p>
      <p>Participação da Virtusolis não afirmada; sem valor, quantidade ou vencedor inventados.</p>
    </article>
  );
}
