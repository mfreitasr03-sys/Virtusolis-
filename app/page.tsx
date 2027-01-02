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

// Posições dos marcadores no viewBox 0 0 800 1000 do mapa anexo
// (public/mapa-america-do-sul.svg, servido sem alterar os paths),
// vindas de coordenadas.json. Rótulo com deslocamento próprio para
// países vizinhos não escreverem um sobre o outro.
const PONTO_PAIS: Record<string, {
  ponto: [number, number];
  rotulo: [number, number];
  ancora: "start" | "middle" | "end";
}> = {
  "Brasil": { ponto: [510.2, 322.4], rotulo: [44, 8], ancora: "start" },
  "Argentina": { ponto: [313, 630.4], rotulo: [34, 8], ancora: "start" },
  "Guiana": { ponto: [382.6, 124.1], rotulo: [0, -34], ancora: "middle" },
  "Equador": { ponto: [156.3, 199.6], rotulo: [-30, 8], ancora: "end" },
  "Colômbia": { ponto: [208.5, 135.7], rotulo: [0, -36], ancora: "middle" },
  "Peru": { ponto: [196.9, 298.8], rotulo: [-30, 34], ancora: "end" },
  "Suriname": { ponto: [419.7, 135.7], rotulo: [34, -22], ancora: "start" },
};
// Ponto de convergência das linhas curvas, também de coordenadas.json.
const BACIA_DE_CAMPOS: [number, number] = [603.1, 450.2];

function MapaAmericaDoSul({ registros }: { registros: RegistroOffshore[] }) {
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
  const marcadores = paises.flatMap(([pais, total]) => {
    const dadosPonto = PONTO_PAIS[pais];
    return dadosPonto ? [{ pais, total, ...dadosPonto }] : [];
  });
  return (
    <section className="card dashboard-mapa" aria-label="Inteligência Offshore: mapa da América do Sul">
      <div className="dashboard-mapa-texto">
        <div className="dashboard-card-label">Inteligência Offshore</div>
        <h2><Link href="/inteligencia-offshore">América do Sul</Link></h2>
        <p className="muted">
          {registros.length === 0
            ? "Nenhum registro importado ainda."
            : `${registros.length} registros importados · ${ativos} ativos · ${projetos} projetos`}
        </p>
        {alta > 0 && <p className="dashboard-mapa-alta">{alta} com prioridade Alta</p>}
        <ul className="dashboard-mapa-paises">
          {paises.map(([pais, total]) => (
            <li key={pais}>
              <Link className="dashboard-mapa-pais-link"
                href={`/inteligencia-offshore?pais=${encodeURIComponent(pais)}`}
                aria-label={`${pais}: ${total} registro(s) na Inteligência Offshore`}>
                <span>{pais}</span><strong>{total}</strong>
              </Link>
            </li>
          ))}
        </ul>
        <p className="dashboard-mapa-nota">
          Marcadores por país sobre o mapa da América do Sul. Contagem dos registros da planilha importada.
        </p>
      </div>
      <div className="dashboard-mapa-quadro">
        {/* eslint-disable-next-line @next/next/no-img-element -- arquivo estático do mapa, sem otimização */}
        <img className="dashboard-mapa-base" src="/mapa-america-do-sul.svg" alt="" aria-hidden="true" />
        <svg className="dashboard-mapa-svg" viewBox="0 0 800 1000"
          aria-label={`Mapa da América do Sul com ${registros.length} registros por país`}>
          {marcadores.map(({ pais, ponto: [x, y] }) => (
            <path key={`linha-${pais}`} className="mapa-linha-curva"
              d={`M${x} ${y} Q${(x + BACIA_DE_CAMPOS[0]) / 2} ${Math.min(y, BACIA_DE_CAMPOS[1]) - 40} ${BACIA_DE_CAMPOS[0]} ${BACIA_DE_CAMPOS[1]}`} />
          ))}
          {marcadores.map(({ pais, total, ponto: [x, y], rotulo: [dx, dy], ancora }) => {
            const raio = 17 + Math.round((total / maior) * 17);
            return (
              <a key={pais} className="mapa-ponto mapa-link"
                href={`/inteligencia-offshore?pais=${encodeURIComponent(pais)}`}
                aria-label={`${pais}: ${total} registro(s) na Inteligência Offshore`}>
                <circle cx={x} cy={y} r={48} className="mapa-area-clique" />
                <circle cx={x} cy={y} r={raio + 16} className="mapa-halo" />
                <circle cx={x} cy={y} r={raio} className="mapa-marcador" />
                <text x={x} y={y + 8} textAnchor="middle" className="mapa-numero">{total}</text>
                <text x={x + dx} y={y + dy} textAnchor={ancora} className="mapa-rotulo">{pais}</text>
              </a>
            );
          })}
        </svg>
      </div>
    </section>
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

            {offshore && <MapaAmericaDoSul registros={offshore} />}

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
