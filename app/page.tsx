"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { pedirApi } from "../src/components/apiItens";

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

interface RegistroOffshore {
  id: string;
  tipo: string;
  dados: Record<string, string>;
  prioridade: string;
}

// Posição ilustrativa do ponto de cada país no mapa; a contagem ao lado
// é a dos registros importados na Inteligência Offshore, sem estimativa.
const PONTO_PAIS: Record<string, [number, number]> = {
  "Brasil": [168, 158],
  "Argentina": [138, 238],
  "Guiana": [158, 82],
  "Colômbia": [118, 74],
  "Equador": [98, 112],
  "Peru": [104, 142],
  "Venezuela": [140, 66],
  "Uruguai": [152, 218],
  "Suriname": [172, 84],
  "Trinidad e Tobago": [152, 58],
};

function MapaAtlanticoSul({ registros }: { registros: RegistroOffshore[] }) {
  const porPais = new Map<string, number>();
  for (const registro of registros) {
    const pais = (registro.dados["País"] ?? "").trim() || "País não informado";
    porPais.set(pais, (porPais.get(pais) ?? 0) + 1);
  }
  const paises = [...porPais.entries()].sort((a, b) => b[1] - a[1]);
  const maior = Math.max(1, ...paises.map(([, total]) => total));
  const ativos = registros.filter((r) => r.tipo === "ativo").length;
  const projetos = registros.filter((r) => r.tipo === "projeto").length;
  const alta = registros.filter((r) => r.prioridade === "Alta").length;
  return (
    <Link className="card dashboard-mapa dashboard-card-link" href="/inteligencia-offshore"
      aria-label="Inteligência Offshore: mapa do Atlântico Sul">
      <div className="dashboard-mapa-texto">
        <div className="dashboard-card-label">Inteligência Offshore</div>
        <h2>Atlântico Sul</h2>
        <p className="muted">
          {registros.length === 0
            ? "Nenhum registro importado ainda."
            : `${registros.length} registros importados · ${ativos} ativos · ${projetos} projetos`}
        </p>
        {alta > 0 && <p className="dashboard-mapa-alta">{alta} com prioridade Alta</p>}
        <ul className="dashboard-mapa-paises">
          {paises.map(([pais, total]) => (
            <li key={pais}><span>{pais}</span><strong>{total}</strong></li>
          ))}
        </ul>
        <p className="dashboard-mapa-nota">
          Pontos por país, posição ilustrativa. Contagem dos registros da planilha importada.
        </p>
      </div>
      <svg className="dashboard-mapa-svg" viewBox="0 0 400 300" role="img"
        aria-label={`Mapa do Atlântico Sul com ${registros.length} registros por país`}>
        <defs>
          <linearGradient id="mapa-aurora" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stopColor="#fbbf24" />
            <stop offset="0.58" stopColor="#22d3ee" />
            <stop offset="1" stopColor="#a78bfa" />
          </linearGradient>
        </defs>
        <path className="mapa-continente" d="M96 58 L150 48 L196 78 L210 118 L188 168 L160 226 L138 282 L124 238 L104 188 L84 140 L78 96 Z" />
        <path className="mapa-continente" d="M318 40 L384 30 L400 84 L386 150 L356 214 L330 262 L322 196 L306 128 L300 76 Z" />
        {paises.map(([pais, total]) => {
          const ponto = PONTO_PAIS[pais];
          if (!ponto) return null;
          const raio = 5 + Math.round((total / maior) * 9);
          return (
            <g key={pais} className="mapa-ponto">
              <circle cx={ponto[0]} cy={ponto[1]} r={raio + 7} className="mapa-halo" />
              <circle cx={ponto[0]} cy={ponto[1]} r={raio} fill="url(#mapa-aurora)" />
              <text x={ponto[0]} y={ponto[1] + 4} textAnchor="middle">{total}</text>
              <text x={ponto[0]} y={ponto[1] - raio - 10} textAnchor="middle" className="mapa-rotulo">{pais}</text>
            </g>
          );
        })}
      </svg>
    </Link>
  );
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

function GraficoBarras({ titulo, barras, href }: { titulo: string; barras: Barra[]; href: string }) {
  const maior = Math.max(1, ...barras.map((barra) => barra.valor));
  return (
    <Link className="card dashboard-chart dashboard-card-link" href={href}>
      <h2>{titulo}</h2>
      {barras.length === 0 ? <p className="muted">Nada para mostrar ainda.</p> : (
        <div className="bar-list">
          {barras.map((barra, indice) => (
            <div className="bar-row" key={`${barra.rotulo}-${indice}`}>
              <div className="bar-label"><span>{barra.rotulo}</span><span>{barra.detalhe}</span></div>
              <svg className="bar-track" viewBox="0 0 100 8" preserveAspectRatio="none" aria-hidden="true">
                <rect width="100" height="8" rx="4" className="bar-background" />
                <rect width={Math.max(barra.valor > 0 ? 2 : 0, (barra.valor / maior) * 100)}
                  height="8" rx="4" className={`bar-fill bar-fill-${indice % 3}`} />
              </svg>
            </div>
          ))}
        </div>
      )}
    </Link>
  );
}

export default function DashboardPage() {
  // Os números vêm do banco pela API, já cortados por papel no servidor:
  // nenhum dado da base vai nos arquivos publicados.
  const [dados, setDados] = useState<RespostaDashboard | null>(null);
  const [erro, setErro] = useState("");
  // null = sem acesso à Inteligência Offshore (o servidor corta por
  // papel); nesse caso o mapa nem aparece, sem erro na tela.
  const [offshore, setOffshore] = useState<RegistroOffshore[] | null>(null);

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
    pedirApi<{ registros: RegistroOffshore[] }>("/api/inteligencia-offshore")
      .then(({ status, corpo }) => {
        if (vivo && status === 200 && Array.isArray(corpo.registros)) {
          setOffshore(corpo.registros);
        }
      })
      .catch(() => { /* mapa é complemento; o Dashboard segue sem ele */ });
    return () => { vivo = false; };
  }, []);

  const dashboard = dados?.dashboard;
  const cards = dashboard ? [
    { rotulo: "Contas ativas", href: "/radar", valor: String(dashboard.contasAtivas), detalhe: dados.carregada ? "base no banco" : "base não carregada" },
    ...(dashboard.contatos ? [{
      rotulo: "Contatos", href: "/radar", valor: String(dashboard.contatos.total),
      detalhe: dados.carregada ? `${dashboard.contatos.compradoresDiretos} compradores diretos` : "base não carregada",
    }] : []),
    { rotulo: "RFQs abertas", href: "/rfq", valor: String(dashboard.rfqsAbertas), detalhe: "registradas pela equipe" },
    { rotulo: "Pipeline bruto", href: "/pipeline", valor: brlCurto(dashboard.pipeline.brutoBrl), detalhe: `${dashboard.pipeline.oportunidadesComValor} de ${dashboard.pipeline.oportunidadesAbertas} com valor informado` },
    { rotulo: "Forecast ponderado", href: "/pipeline", valor: brlCurto(dashboard.pipeline.ponderadoBrl), detalhe: brl(dashboard.pipeline.ponderadoBrl) },
    {
      rotulo: "Leituras IA", href: "/rfq", valor: dashboard.ia.configurada ? String(dashboard.ia.restantesHoje) : "—",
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
                <Link className={`card dashboard-card dashboard-card-link dashboard-card-${indice % 3}`}
                  href={card.href} key={card.rotulo}>
                  <div className="dashboard-card-label">{card.rotulo}</div>
                  <div className="dashboard-card-value">{card.valor}</div>
                  <div className="dashboard-card-detail">{card.detalhe}</div>
                </Link>
              ))}
            </div>

            {offshore && <MapaAtlanticoSul registros={offshore} />}

            <div className="dashboard-charts">
              <GraficoBarras titulo="Contas por prioridade" href="/radar" barras={dashboard.prioridades.map((item) => ({
                rotulo: `Prioridade ${item.prioridade}`,
                valor: item.total,
                detalhe: `${item.total} ${item.total === 1 ? "conta" : "contas"}`,
              }))} />
              <GraficoBarras titulo="Pipeline por estágio" href="/pipeline" barras={dashboard.pipeline.porEstagio.map((item) => ({
                rotulo: item.rotulo,
                valor: item.totalBrl,
                detalhe: item.quantidadeComValor === 0 && item.quantidade > 0 ? "sem valor informado" : `${brl(item.totalBrl)} · ${item.quantidade} ${item.quantidade === 1 ? "oportunidade" : "oportunidades"}`,
              }))} />
              <GraficoBarras titulo="Oportunidades por produto de abertura" href="/pipeline" barras={dashboard.pipeline.porProduto.map((item) => ({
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
              <Link className="card dashboard-deadlines dashboard-card-link" href="/rfq">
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
              </Link>

              <article className="card dashboard-actions">
                <h2>Ações rápidas</h2>
                <Link className="btn primary" href="/rfq">+ Nova RFQ</Link>
                {dados.podeImportar && (
                  <Link className="btn" href="/radar#importar-base">Importar base do Radar</Link>
                )}
                <Link className="btn" href="/workspace">Abrir Workspace</Link>
                {dados.podeBackup && <Link className="btn" href="/backup">Backup dos dados</Link>}
              </article>
            </div>
          </>
        )}
      </section>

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
