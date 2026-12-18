"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import type { DashboardKpis } from "../src/domain/kpis";
import BackupSection from "../src/components/BackupSection";
import { FeaturedRfqCard } from "../src/components/FeaturedRfqCard";
import { pedirApi } from "../src/components/apiItens";

const MODULES: { name: string; description: string; status: string; live: boolean }[] = [
  { name: "Dashboard", description: "KPIs da base e RFQ real em destaque.", status: "Base no banco", live: true },
  { name: "BD Radar", description: "Contas, oferta, portal, modalidade e contatos por papel de compra.", status: "Base no banco", live: true },
  { name: "RFQ Intelligence", description: "Humano traz a RFQ; sistema estrutura e cruza com o portfólio.", status: "Compartilhado com a equipe", live: true },
  { name: "Technical Translator", description: "Minuta EN para a fábrica e PT para o cliente, sem inventar condição.", status: "Assistivo", live: true },
  { name: "Pipeline Intelligence", description: "Oportunidades, estágios e forecast. Exclusiva Frictape vive aqui.", status: "Compartilhado com a equipe", live: true },
  { name: "Technical Knowledge", description: "Conhecimento técnico assistivo e cross-sell do portfólio.", status: "Assistivo", live: true },
  { name: "Workspace", description: "#geral-virtusolis · #cotacoes-rfq · #comex-importacao · #bd-operadoras", status: "Compartilhado com a equipe", live: true },
  { name: "Dicas da tela", description: "Sugestões contextuais por tela, sem ação externa. IA só na Etapa 2.", status: "Assistivo", live: true },
  { name: "Caçador de RFQs", description: "Somente leitura em portal piloto, com humano no login.", status: "Fora agora", live: false },
];

interface RespostaDashboard {
  carregada: boolean;
  podeImportar: boolean;
  kpis: DashboardKpis | null;
}

export default function DashboardPage() {
  // Os números vêm do banco pela API: nenhum dado da base vai nos
  // arquivos publicados, e conta inativa não entra nos indicadores.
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
    return () => {
      vivo = false;
    };
  }, []);

  const kpis = dados?.kpis ?? null;
  const cards = kpis
    ? [
        { value: kpis.accounts, label: "Empresas na base", detail: `${kpis.priorityA} A · ${kpis.priorityB} B · ${kpis.priorityC} C` },
        { value: kpis.contacts, label: "Contatos mapeados", detail: `${kpis.directBuyers} compradores diretos` },
        { value: kpis.portalsIdentified, label: "Portais de RFQ identificados", detail: `${kpis.portalsUnidentified} não identificados publicamente` },
        { value: kpis.coreAccounts, label: "Contas do núcleo offshore/naval", detail: `${kpis.adjacentAccounts} adjacentes · onshore fora` },
        { value: `${kpis.frictapeOpens - kpis.frictapeConditional}+${kpis.frictapeConditional}`, label: "Contas Frictape: firmes + condicionais", detail: `${kpis.frictapeConditional} condicionais a helideck · inclui single-source inbound, que não se caça` },
        { value: kpis.roxtecOpens + kpis.dropsafeOpens, label: "Contas Roxtec + Dropsafe", detail: `Roxtec ${kpis.roxtecOpens} · Dropsafe ${kpis.dropsafeOpens} · Wolf é cross-sell` },
      ]
    : [];

  return (
    <main>
      <header className="top">
        <h1>Virtusolis <span>AI Hub</span></h1>
        <p>Dashboard · humano caça RFQ, sistema organiza</p>
      </header>

      <section aria-label="Indicadores da base">
        {erro && <p className="warn">{erro}</p>}
        {!dados && !erro && <p className="muted">Carregando indicadores…</p>}
        {dados && !dados.carregada && (
          <article className="card">
            <h2>Base ainda não carregada</h2>
            <p className="muted">
              {dados.podeImportar
                ? "Carregue a planilha oficial no BD Radar para a base entrar no banco e os indicadores aparecerem aqui."
                : "A base do Radar ainda não foi carregada pelo administrador."}
            </p>
            {dados.podeImportar && (
              <p className="row-actions">
                <Link className="btn primary" href="/radar">Carregar base no BD Radar</Link>
              </p>
            )}
          </article>
        )}
        {kpis && (
          <>
            <p className="muted">Base ativa no banco, carregada da planilha oficial.</p>
            <div className="grid">
              {cards.map((card) => (
                <article className="card kpi" key={card.label}>
                  <div className="value">{card.value}</div>
                  <div className="label">{card.label}</div>
                  <div className="detail">{card.detail}</div>
                </article>
              ))}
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

      {kpis && (
        <footer>
          Base ativa: {kpis.accounts} empresas, {kpis.contacts} contatos,{" "}
          {kpis.portalsIdentified} portais identificados. Contatos exibidos só
          com nome, cargo e papel no ciclo de compra, para quem pode ver
          contatos; ninguém é abordado pelo sistema.
          {kpis.orphanContacts > 0 &&
            ` Pendência de lista: ${kpis.orphanContacts} contato(s) sem conta correspondente.`}
        </footer>
      )}
    </main>
  );
}
