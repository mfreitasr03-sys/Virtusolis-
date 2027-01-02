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

// Contornos simplificados a partir de coordenadas geográficas reais,
// projetados em longitude/latitude para o Atlântico Sul ser reconhecível.
const AMERICA_DO_SUL: [number, number][] = [
  [-77, 7], [-75, 10], [-72, 12], [-68, 11], [-64, 10], [-60, 8],
  [-55, 6], [-52, 5], [-50, 0], [-44, -3], [-35, -8], [-39, -13],
  [-39, -18], [-40, -22], [-48, -26], [-52, -33], [-57, -38],
  [-62, -39], [-65, -41], [-65, -45], [-67, -50], [-68, -52],
  [-68, -55], [-71, -54], [-73, -50], [-73, -44], [-73, -37],
  [-71, -30], [-70, -23], [-70, -18], [-75, -15], [-77, -12],
  [-80, -5], [-80, 1], [-77, 4],
];
const AFRICA: [number, number][] = [
  [-6, 35], [0, 36], [10, 37], [11, 34], [20, 32], [30, 31],
  [32, 31], [34, 28], [35, 24], [38, 22], [40, 15], [43, 12],
  [48, 11], [51, 12], [48, 5], [42, -2], [40, -10], [40, -18],
  [36, -22], [33, -26], [28, -33], [20, -35], [18, -33],
  [16, -28], [14, -22], [13, -18], [12, -15], [13, -10], [9, -1],
  [9, 4], [6, 4], [3, 6], [-3, 5], [-8, 5], [-13, 8], [-17, 15],
  [-17, 21], [-16, 24], [-13, 28], [-9, 31],
];

function projetar([longitude, latitude]: [number, number]): [number, number] {
  return [55 + (longitude + 88) * 3.55, (38 - latitude) * 3.55];
}

function caminhoContinente(coordenadas: [number, number][]): string {
  return coordenadas.map((coordenada, indice) => {
    const [x, y] = projetar(coordenada);
    return `${indice === 0 ? "M" : "L"}${x.toFixed(1)} ${y.toFixed(1)}`;
  }).join(" ") + " Z";
}

// Longitude/latitude aproximadas do país e deslocamento próprio do
// rótulo, para países vizinhos não escreverem um sobre o outro.
const PONTO_PAIS: Record<string, {
  coordenada: [number, number];
  rotulo: [number, number];
  ancora: "start" | "middle" | "end";
}> = {
  "Brasil": { coordenada: [-52, -10], rotulo: [20, 4], ancora: "start" },
  "Argentina": { coordenada: [-64, -35], rotulo: [18, 12], ancora: "start" },
  "Guiana": { coordenada: [-59, 5], rotulo: [18, -14], ancora: "start" },
  "Colômbia": { coordenada: [-74, 4], rotulo: [-12, -16], ancora: "end" },
  "Equador": { coordenada: [-78, -1], rotulo: [-12, 4], ancora: "end" },
  "Peru": { coordenada: [-75, -9], rotulo: [-12, 12], ancora: "end" },
  "Venezuela": { coordenada: [-66, 8], rotulo: [0, -20], ancora: "middle" },
  "Uruguai": { coordenada: [-56, -33], rotulo: [18, -8], ancora: "start" },
  "Suriname": { coordenada: [-56, 4], rotulo: [20, 12], ancora: "start" },
  "Trinidad e Tobago": { coordenada: [-61, 10.5], rotulo: [18, -12], ancora: "start" },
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
          Pontos por país sobre contornos simplificados. Contagem dos registros da planilha importada.
        </p>
      </div>
      <svg className="dashboard-mapa-svg" viewBox="0 0 560 360" role="img"
        aria-label={`Mapa do Atlântico Sul com ${registros.length} registros por país`}>
        <defs>
          <linearGradient id="mapa-aurora" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stopColor="#fbbf24" />
            <stop offset="0.58" stopColor="#22d3ee" />
            <stop offset="1" stopColor="#a78bfa" />
          </linearGradient>
        </defs>
        <path className="mapa-continente" data-continente="america-do-sul" d={caminhoContinente(AMERICA_DO_SUL)} />
        <path className="mapa-continente" data-continente="africa" d={caminhoContinente(AFRICA)} />
        <text x="150" y="352" textAnchor="middle" className="mapa-nome-continente">América do Sul</text>
        <text x="410" y="352" textAnchor="middle" className="mapa-nome-continente">África</text>
        {paises.map(([pais, total]) => {
          const dadosPonto = PONTO_PAIS[pais];
          if (!dadosPonto) return null;
          const [x, y] = projetar(dadosPonto.coordenada);
          const [dx, dy] = dadosPonto.rotulo;
          const raio = 5 + Math.round((total / maior) * 9);
          return (
            <g key={pais} className="mapa-ponto">
              <line x1={x} y1={y} x2={x + dx} y2={y + dy - 4} className="mapa-linha-rotulo" />
              <circle cx={x} cy={y} r={raio + 7} className="mapa-halo" />
              <circle cx={x} cy={y} r={raio} fill="url(#mapa-aurora)" />
              <text x={x} y={y + 4} textAnchor="middle">{total}</text>
              <text x={x + dx} y={y + dy} textAnchor={dadosPonto.ancora} className="mapa-rotulo">{pais}</text>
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
