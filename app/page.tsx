"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import BackupSection from "../src/components/BackupSection";
import { FeaturedRfqCard } from "../src/components/FeaturedRfqCard";
import { pedirApi } from "../src/components/apiItens";

const MODULES: { name: string; description: string; status: string; live: boolean }[] = [
  { name: "Dashboard", description: "Cards, gráficos, prazos, forecast e RFQ real em destaque.", status: "Base no banco", live: true },
  { name: "BD Radar", description: "Contas, oferta, portal, modalidade e contatos por papel de compra.", status: "Base no banco", live: true },
  { name: "RFQ Intelligence", description: "Humano traz a RFQ; sistema estrutura e cruza com o portfólio.", status: "Compartilhado com a equipe", live: true },
  { name: "Technical Translator", description: "Minuta EN para a fábrica e PT para o cliente, sem inventar condição.", status: "Assistivo", live: true },
  { name: "Pipeline Intelligence", description: "Oportunidades, estágios e forecast. Exclusiva Frictape vive aqui.", status: "Compartilhado com a equipe", live: true },
  { name: "Technical Knowledge", description: "Conhecimento técnico assistivo e cross-sell do portfólio.", status: "Assistivo", live: true },
  { name: "Workspace", description: "#geral-virtusolis · #cotacoes-rfq · #comex-importacao · #bd-operadoras", status: "Compartilhado com a equipe", live: true },
  { name: "Dicas da tela", description: "Sugestões contextuais por tela, sem ação externa. IA só na Etapa 2.", status: "Assistivo", live: true },
  { name: "Caçador de RFQs", description: "Fluxo manual: humano encontra a RFQ e o sistema organiza.", status: "Manual", live: true },
];

interface Barra { rotulo: string; valor: number; detalhe: string }
interface RespostaDashboard {
  carregada: boolean;
  podeImportar: boolean;
  podeBackup: boolean;
  kpis: { accounts: number; contacts?: number; orphanContacts?: number } | null;
  dashboard: {
    contasAtivas: number;
    prioridades: { prioridade: string; total: number }[];
    contatos?: { total: number; compradoresDiretos: number };
    margem?: { contasComModalidadeConfirmada: number; contasAConfirmar: number };
    rfqsAbertas: number;
    proximosPrazos: { conta: string; titulo: string; referencia: string; prazo: string }[];
    pipeline: {
      brutoBrl: number;
      ponderadoBrl: number;
      oportunidadesAbertas: number;
      oportunidadesComValor: number;
      porEstagio: { estagio: string; rotulo: string; quantidade: number; quantidadeComValor: number; totalBrl: number }[];
      porProduto: { produto: string; quantidade: number; quantidadeComValor: number; totalBrl: number }[];
    };
    ia: { configurada: boolean; restantesHoje: number; leiturasPorDia: number; cotaEquipeAcabouHoje: boolean };
  };
}

const brl = (valor: number) => valor.toLocaleString("pt-BR", {
  style: "currency", currency: "BRL", maximumFractionDigits: 0,
});
const brlCurto = (valor: number) => valor >= 1_000_000
  ? `R$ ${(valor / 1_000_000).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} mi`
  : brl(valor);

function dataPrazo(prazo: string): string {
  const iso = prazo.match(/^(\d{4})-(\d{2})-(\d{2})/);
  return iso ? `${iso[3]}/${iso[2]}/${iso[1]}` : prazo;
}

function GraficoBarras({ titulo, barras }: { titulo: string; barras: Barra[] }) {
  const maior = Math.max(1, ...barras.map((barra) => barra.valor));
  return (
    <article className="card dashboard-chart">
      <h2>{titulo}</h2>
      {barras.length === 0 ? <p className="muted">Nada para mostrar ainda.</p> : (
        <div className="bar-list">
          {barras.map((barra, indice) => (
            <div className="bar-row" key={`${barra.rotulo}-${indice}`}>
              <div className="bar-label"><span>{barra.rotulo}</span><span>{barra.detalhe}</span></div>
              <svg className="bar-track" viewBox="0 0 100 8" preserveAspectRatio="none" role="img"
                aria-label={`${barra.rotulo}: ${barra.detalhe}`}>
                <rect width="100" height="8" rx="4" className="bar-background" />
                <rect width={Math.max(barra.valor > 0 ? 2 : 0, (barra.valor / maior) * 100)}
                  height="8" rx="4" className={`bar-fill bar-fill-${indice % 3}`} />
              </svg>
            </div>
          ))}
        </div>
      )}
    </article>
  );
}

export default function DashboardPage() {
  // Os números vêm do banco pela API, já cortados por papel no servidor:
  // nenhum dado da base vai nos arquivos publicados.
  const [dados, setDados] = useState<RespostaDashboard | null>(null);
  const [erro, setErro] = useState("");

  useEffect(() => {
    let vivo = true;
    pedirApi<RespostaDashboard>("/api/dashboard")
      .then(({ status, corpo }) => {
        if (!vivo) return;
        if (status !== 200) {
          setErro(corpo.erro ?? "Não foi possível carregar os indicadores.");
          return;
        }
        setDados(corpo);
      })
      .catch(() => {
        if (vivo) setErro("Não foi possível falar com o servidor para carregar os indicadores.");
      });
    return () => { vivo = false; };
  }, []);

  const dashboard = dados?.dashboard;
  const cards = dashboard ? [
    { rotulo: "Contas ativas", valor: String(dashboard.contasAtivas), detalhe: dados.carregada ? "base no banco" : "base não carregada" },
    ...(dashboard.contatos ? [{
      rotulo: "Contatos", valor: String(dashboard.contatos.total),
      detalhe: dados.carregada ? `${dashboard.contatos.compradoresDiretos} compradores diretos` : "base não carregada",
    }] : []),
    { rotulo: "RFQs abertas", valor: String(dashboard.rfqsAbertas), detalhe: "registradas pela equipe" },
    { rotulo: "Pipeline bruto", valor: brlCurto(dashboard.pipeline.brutoBrl), detalhe: `${dashboard.pipeline.oportunidadesComValor} de ${dashboard.pipeline.oportunidadesAbertas} com valor informado` },
    { rotulo: "Forecast ponderado", valor: brlCurto(dashboard.pipeline.ponderadoBrl), detalhe: brl(dashboard.pipeline.ponderadoBrl) },
    {
      rotulo: "Leituras IA", valor: dashboard.ia.configurada ? String(dashboard.ia.restantesHoje) : "—",
      detalhe: dashboard.ia.configurada
        ? dashboard.ia.cotaEquipeAcabouHoje ? "cota da equipe acabou hoje" : "restantes para você hoje"
        : "não configurada",
    },
  ] : [];

  return (
    <main className="dashboard-page">
      <header className="top dashboard-top">
        <div>
          <h1>Dashboard</h1>
          <p>Visão comercial · contas, RFQs, Pipeline e IA da equipe</p>
        </div>
      </header>

      <section aria-label="Indicadores da base">
        {erro && <p className="warn" role="alert">{erro}</p>}
        {!dados && !erro && <p className="muted">Carregando indicadores…</p>}
        {dados && dashboard && (
          <>
            {!dados.carregada && (
              <article className="card card-bottom-space">
                <h2>Base ainda não carregada</h2>
                <p className="muted">
                  {dados.podeImportar
                    ? "Carregue a planilha oficial no BD Radar para as contas entrarem no banco. RFQs, Pipeline e IA abaixo já são os dados atuais."
                    : "A base do Radar ainda não foi carregada pelo administrador. RFQs, Pipeline e IA abaixo já são os dados atuais."}
                </p>
                {dados.podeImportar && (
                  <p className="row-actions">
                    <Link className="btn primary" href="/radar#importar-base">Carregar base no BD Radar</Link>
                  </p>
                )}
              </article>
            )}

            <div className="dashboard-cards">
              {cards.map((card, indice) => (
                <article className={`card dashboard-card dashboard-card-${indice % 3}`} key={card.rotulo}>
                  <div className="dashboard-card-label">{card.rotulo}</div>
                  <div className="dashboard-card-value">{card.valor}</div>
                  <div className="dashboard-card-detail">{card.detalhe}</div>
                </article>
              ))}
            </div>

            <div className="dashboard-charts">
              <GraficoBarras titulo="Contas por prioridade" barras={dashboard.prioridades.map((item) => ({
                rotulo: `Prioridade ${item.prioridade}`,
                valor: item.total,
                detalhe: `${item.total} ${item.total === 1 ? "conta" : "contas"}`,
              }))} />
              <GraficoBarras titulo="Pipeline por estágio" barras={dashboard.pipeline.porEstagio.map((item) => ({
                rotulo: item.rotulo,
                valor: item.totalBrl,
                detalhe: item.quantidadeComValor === 0 && item.quantidade > 0 ? "sem valor informado" : `${brl(item.totalBrl)} · ${item.quantidade} ${item.quantidade === 1 ? "oportunidade" : "oportunidades"}`,
              }))} />
              <GraficoBarras titulo="Oportunidades por produto de abertura" barras={dashboard.pipeline.porProduto.map((item) => ({
                rotulo: item.produto,
                valor: item.totalBrl,
                detalhe: item.quantidadeComValor === 0 && item.quantidade > 0 ? "sem valor informado" : `${brl(item.totalBrl)} · ${item.quantidade} ${item.quantidade === 1 ? "oportunidade" : "oportunidades"}`,
              }))} />
            </div>

            {dados.carregada && dashboard.margem && (
              <p className="dashboard-margin muted">
                Margem: {dashboard.margem.contasComModalidadeConfirmada} conta(s) com modalidade
                confirmada e {dashboard.margem.contasAConfirmar} a confirmar; a estratégia por
                conta fica no BD Radar.
              </p>
            )}

            <div className="dashboard-bottom">
              <article className="card dashboard-deadlines">
                <h2>Próximos prazos de RFQ</h2>
                {dashboard.proximosPrazos.length === 0 ? (
                  <p className="muted">Nenhuma RFQ com prazo futuro válido informado.</p>
                ) : (
                  <ul>
                    {dashboard.proximosPrazos.map((item, indice) => (
                      <li key={`${item.referencia}-${item.titulo}-${indice}`}>
                        <strong>{item.referencia || "Sem referência"}</strong>
                        <span>{item.titulo} · {item.conta}</span>
                        <time>{dataPrazo(item.prazo)}</time>
                      </li>
                    ))}
                  </ul>
                )}
              </article>

              <article className="card dashboard-actions">
                <h2>Ações rápidas</h2>
                <Link className="btn primary" href="/rfq">+ Nova RFQ</Link>
                {dados.podeImportar && (
                  <Link className="btn" href="/radar#importar-base">Importar base do Radar</Link>
                )}
                <Link className="btn" href="/workspace">Abrir Workspace</Link>
                {dados.podeBackup && <Link className="btn" href="#backup">Backup dos dados</Link>}
              </article>
            </div>
          </>
        )}
      </section>

      <h2>RFQ real em destaque</h2>
      <FeaturedRfqCard />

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

      {dados?.kpis && (
        <footer>
          Base ativa: {dados.kpis.accounts} empresas
          {dados.kpis.contacts !== undefined && `, ${dados.kpis.contacts} contatos`}.
          Ninguém é abordado pelo sistema.
          {(dados.kpis.orphanContacts ?? 0) > 0 &&
            ` Pendência de lista: ${dados.kpis.orphanContacts} contato(s) sem conta correspondente.`}
        </footer>
      )}
    </main>
  );
}
