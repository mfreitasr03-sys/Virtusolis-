import { FEATURED_RFQ, isFeaturedRfqOpen } from "../src/domain/featuredRfq";
import { dashboardKpis } from "../src/domain/kpis";
import { repository } from "../src/data/repository";
import BackupSection from "../src/components/BackupSection";

// Dinâmico: o estado aberto/encerrado da RFQ em destaque depende da data.
export const dynamic = "force-dynamic";

const MODULES: { name: string; description: string; status: string; live: boolean }[] = [
  { name: "Dashboard", description: "KPIs da base e RFQ real em destaque.", status: "Base pronta", live: true },
  { name: "BD Radar", description: "Contas, oferta, portal, modalidade e contatos por papel de compra.", status: "Etapa 1 local", live: true },
  { name: "RFQ Intelligence", description: "Humano traz a RFQ; sistema estrutura e cruza com o portfólio.", status: "Etapa 1 local", live: true },
  { name: "Technical Translator", description: "Minuta EN para a fábrica e PT para o cliente, sem inventar condição.", status: "Etapa 1 local", live: true },
  { name: "Pipeline Intelligence", description: "Oportunidades, estágios e forecast. Exclusiva Frictape vive aqui.", status: "Etapa 1 local", live: true },
  { name: "Technical Knowledge", description: "Conhecimento técnico assistivo e cross-sell do portfólio.", status: "Etapa 1 local", live: true },
  { name: "Workspace", description: "#geral-virtusolis · #cotacoes-rfq · #comex-importacao · #bd-operadoras", status: "Etapa 1 local", live: true },
  { name: "Dicas da tela", description: "Sugestões contextuais por tela, sem ação externa. IA só na Etapa 2.", status: "Etapa 1 local (assistivo)", live: true },
  { name: "Caçador de RFQs", description: "Somente leitura em portal piloto, com humano no login.", status: "Etapa 3 — fora agora", live: false },
];

export default function DashboardPage() {
  const featuredOpen = isFeaturedRfqOpen(new Date());
  const kpis = dashboardKpis(repository.seed());
  const seedKind = repository.seedKind();

  const cards = [
    { value: kpis.accounts, label: "Empresas na base", detail: `${kpis.priorityA} A · ${kpis.priorityB} B · ${kpis.priorityC} C` },
    { value: kpis.contacts, label: "Contatos mapeados", detail: `${kpis.directBuyers} compradores diretos` },
    { value: kpis.portalsIdentified, label: "Portais de RFQ identificados", detail: `${kpis.portalsUnidentified} não identificados publicamente` },
    { value: kpis.coreAccounts, label: "Contas do núcleo offshore/naval", detail: `${kpis.adjacentAccounts} adjacentes · onshore fora` },
    { value: `${kpis.frictapeOpens - kpis.frictapeConditional}+${kpis.frictapeConditional}`, label: "Contas Frictape: firmes + condicionais", detail: `${kpis.frictapeConditional} condicionais a helideck · inclui single-source inbound, que não se caça` },
    { value: kpis.roxtecOpens + kpis.dropsafeOpens, label: "Contas Roxtec + Dropsafe", detail: `Roxtec ${kpis.roxtecOpens} · Dropsafe ${kpis.dropsafeOpens} · Wolf é cross-sell` },
  ];

  return (
    <main>
      <header className="top">
        <h1>Virtusolis <span>AI Hub</span></h1>
        <p>Dashboard · Etapa 1 sem Caçador — humano caça RFQ, sistema organiza</p>
      </header>

      <section aria-label="Indicadores da base">
        <p className="muted">{seedKind === "real-local" ? "Base real local (fora do Git)." : "Seed sintética/anonimizada de exemplo — sem dados reais neste ambiente."}</p>
        <div className="grid">
          {cards.map((card) => (
            <article className="card kpi" key={card.label}>
              <div className="value">{card.value}</div>
              <div className="label">{card.label}</div>
              <div className="detail">{card.detail}</div>
            </article>
          ))}
        </div>
      </section>

      <h2>RFQ real em destaque</h2>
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

      <h2>Módulos</h2>
      <section className="modules" aria-label="Módulos do sistema">
        {MODULES.map((mod) => (
          <article className="card" key={mod.name}>
            <h3>{mod.name}</h3>
            <p>{mod.description}</p>
            <p className={mod.live ? "status" : "status pending"}>{mod.status}</p>
          </article>
        ))}
      </section>

      <BackupSection />

      <footer>
        {seedKind === "real-local" ? "Base real local" : "Seed sintética de exemplo"}: {kpis.accounts} empresas, {kpis.contacts} contatos,{" "}
        {kpis.portalsIdentified} portais identificados. Contatos exibidos só com nome,
        cargo e papel no ciclo de compra; ninguém é abordado pelo sistema.
        {kpis.orphanContacts > 0 &&
          ` Pendência de lista: ${kpis.orphanContacts} contato(s) sem conta correspondente.`}
      </footer>
    </main>
  );
}
