"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  PRIORIDADES_MANUAIS, converterPlanilhaOffshore, ehPlaceholder,
} from "../../src/domain/inteligenciaOffshore";
import { foldText } from "../../src/domain/text";
import {
  cancelarImportacaoOffshore, confirmarImportacaoOffshore,
  prepararImportacaoOffshore, reverterImportacaoOffshore,
  type ConferenciaCliente,
} from "../../src/components/importarInteligencia";

interface Ativo {
  id: string; tipoRegistro: string; nome: string; pais: string;
  campo: string; operadora: string; om: string; proprietario: string;
  tipo: string; tipoNorm: string; status: string; statusGrupo: string;
  bacia: string; anoInicio: number | null; anosOperacao: number | null;
  sigla: string;
  capacidadeNominal: string; capacidadePetroleo: string;
  capacidadeGas: string; laminaAgua: string; latitude: string;
  longitude: string; escoamento: string; construtorEpc: string;
  compradorCanal: string; compradorTecnico: string;
  compradorContratual: string; responsavelIntegridade: string;
  frictapeInstalada: string; frictapeProduto: string; frictapeAno: string;
  helideck: string; helideckRede: string; vidaEstimadaAte: string;
  descomissionamento: string; fonteNome: string; fonteUrl: string;
  fonteTipo: string; confiancaRegistro: string; ultimaValidacao: string;
  prioridadeSugerida: string; justificativaSugerida: string;
  proximaAcaoSugerida: string; prioridadeManual: string;
  justificativaManual: string; proximaAcao: string; observacoes: string;
  ativo: boolean; pendencias: number; atualizadoEm: string;
  confiancaResumo: { confirmado: number; parcial: number;
    naoVerificado: number };
}
interface Projeto {
  id: string; nome: string; pais: string; tipo: string; campo: string;
  operadora: string; epc: string; status: string; statusGrupo: string;
  primeiroOleo: string; acaoSugerida: string; fonteNome: string;
  fonteUrl: string; prioridadeManual: string;
  justificativaManual: string; proximaAcao: string; observacoes: string;
  ativo: boolean; pendencias: number; atualizadoEm: string;
}
interface Duplicado {
  id: string; entidadeTipo: string; motivo: string; estado: string;
  justificativa: string;
  principal: Record<string, unknown> | null;
  secundario: Record<string, unknown> | null;
}
interface Dados {
  nivel: string;
  permissoes: { importar: boolean; editarEstrutura: boolean;
    editarComercial: boolean; verDuplicados: boolean; mesclar: boolean };
  resumo: {
    ativosIndividuais: number; agregados: number; projetos: number;
    paisesCobertura: number; paisesComAtivos: number;
    percentualFonteOficial: number; percentualNaoVerificado: number;
    duplicadosPendentes: number; frictapeNaoVerificado: number;
    helideckNaoVerificado: number; semSigla: number;
    dataReferencia: string;
    ultimaImportacao: { id: string; arquivoNome: string;
      concluidoEm: string } | null;
    distribuicoes: Record<string, { rotulo: string; total: number }[]>;
  };
  metodologia: { chave: string; valor: string }[];
  ativos: Ativo[]; projetos: Projeto[];
  cobertura: { id: string; pais: string; situacao: string;
    baseInicial: string; lacuna: string;
    prioridadeInvestigacao: string }[];
  duplicados: Duplicado[];
  importacoes: { id: string; arquivoNome: string; estado: string;
    iniciadoEm: string; concluidoEm: string | null }[];
}
interface Detalhe {
  registro: Ativo | Projeto;
  confiancas: { campo: string; nivel: string; fonteNome: string;
    fonteUrl: string; dataValidacao: string; observacao: string }[];
  historico: { id: string; acao: string; campo: string;
    antes: string | null; depois: string | null; autorNome: string;
    criadoEm: string }[];
}

const ABAS = [
  ["visao", "Visão geral"], ["ativos", "Ativos"], ["projetos", "Projetos"],
  ["duplicados", "Duplicados"], ["cobertura", "Cobertura e metodologia"],
  ["importar", "Importar"],
] as const;

function opcoes(valores: string[]): string[] {
  return [...new Set(valores.filter(Boolean))].sort((a, b) =>
    a.localeCompare(b));
}

function Campo({ rotulo, valor }: { rotulo: string; valor?: string | null }) {
  if (!valor || !valor.trim()) return null;
  if (ehPlaceholder(valor)) {
    return (
      <p><strong>{rotulo}:</strong>{" "}
        <span className="badge">Não verificado</span>{" "}
        <span className="muted">({valor})</span></p>
    );
  }
  return <p><strong>{rotulo}:</strong> {valor}</p>;
}

/** Só http(s) vira link: URL da planilha/backup não executa script. */
function urlSegura(url: string): string | null {
  try {
    const parsed = new URL(url);
    return parsed.protocol === "http:" || parsed.protocol === "https:"
      ? parsed.href : null;
  } catch {
    return null;
  }
}

/** Rótulo concreto do registro: nome + país + sigla, nunca só o lado. */
function rotuloRegistro(
  registro: Record<string, unknown> | null,
): string {
  if (!registro) return "Registro ausente";
  const partes = [String(registro.nome ?? "Sem nome"),
    String(registro.pais ?? "")].filter(Boolean);
  if (registro.sigla) partes.push(`sigla ${String(registro.sigla)}`);
  return partes.join(" · ");
}

function Distribuicao({ titulo, itens }: {
  titulo: string; itens: { rotulo: string; total: number }[];
}) {
  if (itens.length === 0) return null;
  return (
    <section className="card">
      <h3>{titulo}</h3>
      <ul>
        {itens.slice(0, 12).map((item) => (
          <li key={item.rotulo}>{item.rotulo}: <strong>{item.total}</strong></li>
        ))}
      </ul>
    </section>
  );
}

export default function InteligenciaOffshore() {
  const [dados, setDados] = useState<Dados | null>(null);
  const [estado, setEstado] = useState("Carregando a base offshore…");
  const [aba, setAba] = useState<string>("visao");
  const [busca, setBusca] = useState("");
  const [filtroPais, setFiltroPais] = useState("");
  const [filtroOperadora, setFiltroOperadora] = useState("");
  const [filtroTipo, setFiltroTipo] = useState("");
  const [filtroStatus, setFiltroStatus] = useState("");
  const [filtroPrioridade, setFiltroPrioridade] = useState("");
  const [filtroConfianca, setFiltroConfianca] = useState("");
  const [soPendencias, setSoPendencias] = useState(false);
  const [registro, setRegistro] = useState("individuais");
  const [ordenacao, setOrdenacao] = useState("nome");
  const [detalhe, setDetalhe] = useState<Detalhe | null>(null);
  const [detalheTipo, setDetalheTipo] = useState<"ativos" | "projetos">("ativos");
  const [formComercial, setFormComercial] = useState({
    prioridadeManual: "Não avaliada", justificativaManual: "",
    proximaAcao: "", observacoes: "",
  });
  const [formEstrutura, setFormEstrutura] = useState<Record<string, string>>({});
  const [conferencia, setConferencia] = useState<ConferenciaCliente | null>(null);
  const [conferenciaHash, setConferenciaHash] = useState("");
  const [mostrarInativos, setMostrarInativos] = useState(false);
  const [formManual, setFormManual] = useState<Record<string, string>>({});
  const [importacaoId, setImportacaoId] = useState("");
  const [decisoes, setDecisoes] = useState<Record<string, string>>({});
  const [confirmo, setConfirmo] = useState(false);
  const [confirmoRemocao, setConfirmoRemocao] = useState(false);
  const [ocupado, setOcupado] = useState(false);
  const [justificativasDup, setJustificativasDup] =
    useState<Record<string, string>>({});
  const [camposDup, setCamposDup] =
    useState<Record<string, Record<string, string>>>({});
  const [principalDup, setPrincipalDup] =
    useState<Record<string, string>>({});
  const arquivoRef = useRef<HTMLInputElement>(null);

  const carregar = useCallback(async () => {
    try {
      const resposta = await fetch("/api/inteligencia-offshore",
        { cache: "no-store" });
      const corpo = await resposta.json();
      if (!resposta.ok) throw new Error(corpo.erro ?? "Falha ao carregar.");
      setDados(corpo as Dados);
      setEstado("");
    } catch (problema) {
      setEstado(problema instanceof Error ? problema.message
        : "Falha ao carregar a base offshore.");
    }
  }, []);

  useEffect(() => {
    fetch("/api/inteligencia-offshore", { cache: "no-store" })
      .then(async (resposta) => {
        const corpo = await resposta.json();
        if (!resposta.ok) throw new Error(corpo.erro ?? "Falha ao carregar.");
        setDados(corpo as Dados);
        setEstado("");
      })
      .catch((problema) => setEstado(problema instanceof Error
        ? problema.message : "Falha ao carregar a base offshore."));
  }, []);

  const ativosVisiveis = useMemo(() => {
    if (!dados) return [];
    const termo = foldText(busca.trim());
    const pesoPrioridade: Record<string, number> = {
      Alta: 0, "Média": 1, Baixa: 2, "Não avaliada": 3,
    };
    return dados.ativos.filter((ativo) =>
      (mostrarInativos || ativo.ativo) &&
      (registro === "todos" ||
        (registro === "agregados"
          ? ativo.tipoRegistro === "agregado"
          : ativo.tipoRegistro === "ativo")) &&
      (!filtroPais || ativo.pais === filtroPais) &&
      (!filtroOperadora || ativo.operadora === filtroOperadora) &&
      (!filtroTipo || ativo.tipoNorm === filtroTipo) &&
      (!filtroStatus || ativo.statusGrupo === filtroStatus) &&
      (!filtroPrioridade || ativo.prioridadeManual === filtroPrioridade) &&
      (!filtroConfianca ||
        (filtroConfianca === "sem-pendencia" && ativo.pendencias === 0) ||
        (filtroConfianca === "com-pendencia" && ativo.pendencias > 0) ||
        (filtroConfianca === "oficial" && ativo.fonteTipo === "oficial")) &&
      (!soPendencias || ativo.pendencias > 0) &&
      (!termo || foldText(
        `${ativo.nome} ${ativo.campo} ${ativo.operadora} ${ativo.sigla} ${ativo.pais}`,
      ).includes(termo)),
    ).sort((a, b) => {
      if (ordenacao === "pais") {
        return a.pais.localeCompare(b.pais) || a.nome.localeCompare(b.nome);
      }
      if (ordenacao === "prioridade") {
        return (pesoPrioridade[a.prioridadeManual] ?? 9) -
          (pesoPrioridade[b.prioridadeManual] ?? 9) ||
          a.nome.localeCompare(b.nome);
      }
      if (ordenacao === "pendencias") return b.pendencias - a.pendencias;
      if (ordenacao === "ano") return (b.anoInicio ?? 0) - (a.anoInicio ?? 0);
      return a.nome.localeCompare(b.nome);
    });
  }, [dados, busca, filtroPais, filtroOperadora, filtroTipo, filtroStatus,
    filtroPrioridade, filtroConfianca, soPendencias, registro, ordenacao,
    mostrarInativos]);

  const projetosVisiveis = useMemo(() => {
    if (!dados) return [];
    const termo = foldText(busca.trim());
    return dados.projetos.filter((projeto) =>
      (mostrarInativos || projeto.ativo) &&
      (!filtroPais || projeto.pais === filtroPais) &&
      (!filtroOperadora || projeto.operadora === filtroOperadora) &&
      (!filtroStatus || projeto.statusGrupo === filtroStatus) &&
      (!filtroPrioridade || projeto.prioridadeManual === filtroPrioridade) &&
      (!termo || foldText(
        `${projeto.nome} ${projeto.campo} ${projeto.operadora} ${projeto.pais}`,
      ).includes(termo)),
    );
  }, [dados, busca, filtroPais, filtroOperadora, filtroStatus,
    filtroPrioridade, mostrarInativos]);

  async function abrirDetalhe(tipo: "ativos" | "projetos", id: string) {
    const resposta = await fetch(
      `/api/inteligencia-offshore/${tipo}/${encodeURIComponent(id)}`,
      { cache: "no-store" });
    const corpo = await resposta.json();
    if (!resposta.ok) {
      setEstado(corpo.erro ?? "Não foi possível abrir o detalhe.");
      return;
    }
    const aberto = corpo as Detalhe;
    setDetalhe(aberto);
    setDetalheTipo(tipo);
    setFormComercial({
      prioridadeManual: aberto.registro.prioridadeManual,
      justificativaManual: aberto.registro.justificativaManual,
      proximaAcao: aberto.registro.proximaAcao,
      observacoes: aberto.registro.observacoes,
    });
    if (tipo === "ativos") {
      const ativo = aberto.registro as Ativo;
      setFormEstrutura({
        nome: ativo.nome, pais: ativo.pais, campo: ativo.campo,
        operadora: ativo.operadora, om: ativo.om, tipo: ativo.tipo,
        status: ativo.status, sigla: ativo.sigla, helideck: ativo.helideck,
        anoInicio: ativo.anoInicio ? String(ativo.anoInicio) : "",
        anosOperacao: ativo.anosOperacao ? String(ativo.anosOperacao) : "",
        frictapeInstalada: ativo.frictapeInstalada,
        fonteNome: ativo.fonteNome, fonteUrl: ativo.fonteUrl,
      });
    } else {
      const projeto = aberto.registro as Projeto;
      setFormEstrutura({
        nome: projeto.nome, pais: projeto.pais, campo: projeto.campo,
        operadora: projeto.operadora, epc: projeto.epc,
        tipo: projeto.tipo, status: projeto.status,
        primeiroOleo: projeto.primeiroOleo,
        acaoSugerida: projeto.acaoSugerida,
        fonteNome: projeto.fonteNome, fonteUrl: projeto.fonteUrl,
      });
    }
  }

  async function salvar(caminho: string, corpo: Record<string, unknown>,
    metodo = "PATCH") {
    setOcupado(true);
    try {
      const resposta = await fetch(caminho, {
        method: metodo,
        headers: { "content-type": "application/json" },
        body: JSON.stringify(corpo),
      });
      const dadosResposta = await resposta.json().catch(() => ({}));
      setEstado(resposta.ok
        ? String(dadosResposta.aviso ?? "Salvo.")
        : String(dadosResposta.erro ?? "Não foi possível salvar."));
      if (resposta.ok) {
        await carregar();
        if (detalhe) await abrirDetalhe(detalheTipo, detalhe.registro.id);
      }
      return resposta.ok;
    } finally {
      setOcupado(false);
    }
  }

  async function escolherArquivo(arquivo: File | undefined) {
    if (!arquivo || ocupado) return;
    setOcupado(true);
    setConferencia(null);
    setDecisoes({});
    setConfirmo(false);
    setConfirmoRemocao(false);
    try {
      const { default: readXlsxFile } = await import("read-excel-file/browser");
      const abasLidas = await readXlsxFile(arquivo);
      const abas = Object.fromEntries(
        abasLidas.map((item) => [item.sheet, item.data]));
      const convertido = converterPlanilhaOffshore(abas);
      if (!convertido.ok) {
        setEstado(convertido.erro);
        return;
      }
      const preparada = await prepararImportacaoOffshore(
        convertido.base, arquivo.name,
        (parte, total) => setEstado(
          `Enviando para conferência: parte ${parte} de ${total}…`));
      if ("aviso" in preparada) {
        setEstado(preparada.aviso);
        return;
      }
      setImportacaoId(preparada.importacaoId);
      setConferencia(preparada.conferencia);
      setConferenciaHash(preparada.conferenciaHash);
      setEstado("Conferência pronta. Nada foi gravado ainda: confira " +
        "novos, alterados, removidos, duplicados e conflitos.");
    } catch {
      setEstado("Não foi possível ler esta planilha. Confira se é o " +
        ".xlsx esperado; nada foi gravado.");
    } finally {
      setOcupado(false);
    }
  }

  if (!dados) {
    return (
      <main>
        <h1>Inteligência Offshore</h1>
        <p className="warn">{estado}</p>
      </main>
    );
  }

  const resumo = dados.resumo;
  const abasVisiveis = ABAS.filter(([id]) =>
    (id !== "duplicados" || dados.permissoes.verDuplicados) &&
    (id !== "importar" || dados.permissoes.importar));
  const ativoDetalhe = detalheTipo === "ativos" && detalhe
    ? detalhe.registro as Ativo : null;

  return (
    <main>
      <header className="top">
        <div>
          <h1>Inteligência Offshore</h1>
          <p className="muted">
            Inventário de ativos e projetos offshore com fonte, confiança
            por campo e pendências visíveis. Base de trabalho em
            construção — não é censo validado nem prospecção automática.
            {resumo.dataReferencia
              ? ` Data de referência: ${resumo.dataReferencia}.` : ""}
            {resumo.ultimaImportacao
              ? ` Última importação: ${new Date(
                resumo.ultimaImportacao.concluidoEm).toLocaleString("pt-BR")}.`
              : " Nenhuma importação concluída ainda."}
          </p>
        </div>
      </header>

      <div className="row-actions" role="tablist" aria-label="Seções">
        {abasVisiveis.map(([id, rotulo]) => (
          <button key={id} type="button" role="tab"
            aria-selected={aba === id}
            className={`btn${aba === id ? " primary" : ""}`}
            onClick={() => setAba(id)}>
            {rotulo}
            {id === "duplicados" && resumo.duplicadosPendentes > 0
              ? ` (${resumo.duplicadosPendentes})` : ""}
          </button>
        ))}
      </div>
      {estado && <p className="warn">{estado}</p>}

      {aba === "visao" && (
        <>
          <section className="grid" aria-label="Resumo honesto da base">
            <article className="card"><h2>{resumo.ativosIndividuais}</h2>
              <p>Ativos individuais ativos</p></article>
            <article className="card"><h2>{resumo.agregados}</h2>
              <p>Registros agregados (fora da contagem individual)</p></article>
            <article className="card"><h2>{resumo.projetos}</h2>
              <p>Projetos e novas unidades</p></article>
            <article className="card"><h2>{resumo.paisesCobertura}</h2>
              <p>Países na cobertura ({resumo.paisesComAtivos} com ativos)</p>
            </article>
            <article className="card">
              <h2>{resumo.percentualFonteOficial}%</h2>
              <p>Ativos com fonte oficial</p></article>
            <article className="card">
              <h2>{resumo.percentualNaoVerificado}%</h2>
              <p>Campos-chave não verificados</p></article>
          </section>

          <section className="card card-top-space">
            <h2>Alertas de qualidade</h2>
            <ul>
              {dados.permissoes.verDuplicados && (
                <li>{resumo.duplicadosPendentes} duplicado(s) aguardando
                  decisão.</li>)}
              <li>{resumo.frictapeNaoVerificado} ativo(s) com Frictape
                instalada não verificada — nenhuma instalação presumida.</li>
              <li>{resumo.helideckNaoVerificado} ativo(s) com helideck
                não verificado.</li>
              <li>{resumo.semSigla} ativo(s) sem sigla regulatória.</li>
              <li>{resumo.agregados} registro(s) agregado(s) precisam de
                lista nominal antes de qualquer leitura por unidade.</li>
            </ul>
          </section>

          <section className="card card-top-space">
            <h2>Como ler esta base</h2>
            <p>
              Presença e status podem vir de fonte oficial, mas O&amp;M,
              helideck, rede e Frictape instalada só contam como fato com
              evidência própria. Campo com selo “Não verificado” é
              pendência, não resposta. Prioridade sugerida vem da
              planilha; prioridade manual é classificação da equipe, com
              justificativa. Agregado representa dezenas de unidades sem
              lista nominal e nunca entra na contagem de ativos
              individuais. Projeto não é base instalada.
            </p>
          </section>

          <div className="grid card-top-space">
            <Distribuicao titulo="Por país"
              itens={resumo.distribuicoes.pais ?? []} />
            <Distribuicao titulo="Por operadora"
              itens={resumo.distribuicoes.operadora ?? []} />
            <Distribuicao titulo="Por tipo"
              itens={resumo.distribuicoes.tipo ?? []} />
            <Distribuicao titulo="Por prioridade manual"
              itens={resumo.distribuicoes.prioridade ?? []} />
            <Distribuicao titulo="Por status"
              itens={resumo.distribuicoes.status ?? []} />
          </div>
        </>
      )}

      {(aba === "ativos" || aba === "projetos") && (
        <>
          <div className="filters card-top-space">
            <label>Buscar
              <input value={busca} onChange={(e) => setBusca(e.target.value)}
                placeholder="Nome, campo, operadora, sigla, país…" />
            </label>
            <label>País
              <select value={filtroPais}
                onChange={(e) => setFiltroPais(e.target.value)}>
                <option value="">Todos</option>
                {opcoes((aba === "ativos" ? dados.ativos : dados.projetos)
                  .map((item) => item.pais)).map((valor) => (
                  <option key={valor} value={valor}>{valor}</option>))}
              </select>
            </label>
            <label>Operadora
              <select value={filtroOperadora}
                onChange={(e) => setFiltroOperadora(e.target.value)}>
                <option value="">Todas</option>
                {opcoes((aba === "ativos" ? dados.ativos : dados.projetos)
                  .map((item) => item.operadora)).map((valor) => (
                  <option key={valor} value={valor}>{valor}</option>))}
              </select>
            </label>
            {aba === "ativos" && (
              <label>Tipo
                <select value={filtroTipo}
                  onChange={(e) => setFiltroTipo(e.target.value)}>
                  <option value="">Todos</option>
                  {opcoes(dados.ativos.map((item) => item.tipoNorm))
                    .map((valor) => (
                      <option key={valor} value={valor}>{valor}</option>))}
                </select>
              </label>
            )}
            <label>Status
              <select value={filtroStatus}
                onChange={(e) => setFiltroStatus(e.target.value)}>
                <option value="">Todos</option>
                {opcoes((aba === "ativos" ? dados.ativos : dados.projetos)
                  .map((item) => item.statusGrupo)).map((valor) => (
                  <option key={valor} value={valor}>{valor}</option>))}
              </select>
            </label>
            <label>
              <input type="checkbox" checked={mostrarInativos}
                onChange={(e) => setMostrarInativos(e.target.checked)} />
              {" "}Mostrar inativos
            </label>
            <label>Prioridade manual
              <select value={filtroPrioridade}
                onChange={(e) => setFiltroPrioridade(e.target.value)}>
                <option value="">Todas</option>
                {PRIORIDADES_MANUAIS.map((valor) => (
                  <option key={valor} value={valor}>{valor}</option>))}
              </select>
            </label>
            {aba === "ativos" && (
              <>
                <label>Confiança
                  <select value={filtroConfianca}
                    onChange={(e) => setFiltroConfianca(e.target.value)}>
                    <option value="">Todas</option>
                    <option value="oficial">Fonte oficial</option>
                    <option value="com-pendencia">Com pendência</option>
                    <option value="sem-pendencia">Sem pendência</option>
                  </select>
                </label>
                <label>Registros
                  <select value={registro}
                    onChange={(e) => setRegistro(e.target.value)}>
                    <option value="individuais">Individuais</option>
                    <option value="agregados">Agregados</option>
                    <option value="todos">Todos</option>
                  </select>
                </label>
                <label>Ordenar por
                  <select value={ordenacao}
                    onChange={(e) => setOrdenacao(e.target.value)}>
                    <option value="nome">Nome</option>
                    <option value="pais">País</option>
                    <option value="prioridade">Prioridade</option>
                    <option value="pendencias">Pendências</option>
                    <option value="ano">Ano de início</option>
                  </select>
                </label>
                <label>
                  <input type="checkbox" checked={soPendencias}
                    onChange={(e) => setSoPendencias(e.target.checked)} />
                  {" "}Só com pendências
                </label>
              </>
            )}
          </div>

          {dados.permissoes.editarEstrutura && (
            <form className="card card-top-space stack" onSubmit={(evento) => {
              evento.preventDefault();
              const corpoManual: Record<string, unknown> = { ...formManual };
              for (const campoAno of ["anoInicio", "anosOperacao"]) {
                if (campoAno in corpoManual) {
                  const valor = String(corpoManual[campoAno] ?? "").trim();
                  if (valor) corpoManual[campoAno] = Number(valor);
                  else delete corpoManual[campoAno];
                }
              }
              void salvar(`/api/inteligencia-offshore/${aba}`, corpoManual,
                "POST").then((ok) => {
                if (ok) setFormManual({});
              });
            }}>
              <h3>{aba === "ativos"
                ? "Novo ativo manual" : "Novo projeto manual"}</h3>
              <p className="muted">Registro manual não é removido pela
                planilha; mesmo nome/país de registro existente vai para
                a fila de duplicados.</p>
              {(aba === "ativos"
                ? ["nome", "pais", "campo", "operadora", "tipo", "status",
                  "sigla", "anoInicio", "anosOperacao", "frictapeAno",
                  "vidaEstimadaAte", "fonteNome", "fonteUrl"]
                : ["nome", "pais", "campo", "operadora", "epc", "tipo",
                  "status", "primeiroOleo", "fonteNome", "fonteUrl"]
              ).map((campo) => (
                <label key={campo}>{campo}
                  <input value={formManual[campo] ?? ""}
                    onChange={(e) => setFormManual({
                      ...formManual, [campo]: e.target.value })} />
                </label>
              ))}
              <button type="submit" className="btn" disabled={ocupado}>
                Criar registro manual
              </button>
            </form>
          )}

          {aba === "ativos" && (
            <section className="account-list" aria-label="Ativos">
              <p className="muted">{ativosVisiveis.length} registro(s).</p>
              {ativosVisiveis.map((ativo) => (
                <article className="card" key={ativo.id}>
                  <h3>{ativo.nome}{" "}
                    {!ativo.ativo &&
                      <span className="badge">Inativo</span>}{" "}
                    {ativo.tipoRegistro === "agregado" &&
                      <span className="badge">Agregado</span>}{" "}
                    {ativo.pendencias > 0 &&
                      <span className="badge">
                        {ativo.pendencias} pendência(s)</span>}
                  </h3>
                  <p className="muted">
                    {ativo.pais} · {ativo.tipoNorm} · {ativo.campo} ·{" "}
                    {ativo.operadora} · {ativo.statusGrupo}
                    {ativo.sigla ? ` · ${ativo.sigla}` : ""}
                    {ativo.anoInicio ? ` · desde ${ativo.anoInicio}` : ""}
                  </p>
                  <p>Prioridade manual: <strong>
                    {ativo.prioridadeManual}</strong>
                    {ativo.prioridadeSugerida
                      ? ` · sugerida: ${ativo.prioridadeSugerida}` : ""}
                    {" "}· Fonte: {ativo.fonteNome || "não informada"}</p>
                  <button type="button" className="btn"
                    onClick={() => void abrirDetalhe("ativos", ativo.id)}>
                    Abrir detalhe
                  </button>
                </article>
              ))}
              {ativosVisiveis.length === 0 &&
                <p className="muted">Nada com esses filtros.</p>}
            </section>
          )}

          {aba === "projetos" && (
            <section className="account-list" aria-label="Projetos">
              <p className="muted">{projetosVisiveis.length} projeto(s).
                Projeto não é base instalada.</p>
              {projetosVisiveis.map((projeto) => (
                <article className="card" key={projeto.id}>
                  <h3>{projeto.nome}{" "}
                    {!projeto.ativo &&
                      <span className="badge">Inativo</span>}{" "}
                    {projeto.pendencias > 0 &&
                      <span className="badge">
                        {projeto.pendencias} pendência(s)</span>}
                  </h3>
                  <p className="muted">
                    {projeto.pais} · {projeto.tipo} · {projeto.campo} ·{" "}
                    {projeto.operadora} · {projeto.statusGrupo}
                  </p>
                  <Campo rotulo="Primeiro óleo / previsão"
                    valor={projeto.primeiroOleo} />
                  <p>Prioridade manual: <strong>
                    {projeto.prioridadeManual}</strong></p>
                  <button type="button" className="btn"
                    onClick={() => void abrirDetalhe("projetos", projeto.id)}>
                    Abrir detalhe
                  </button>
                </article>
              ))}
              {projetosVisiveis.length === 0 &&
                <p className="muted">Nada com esses filtros.</p>}
            </section>
          )}
        </>
      )}

      {detalhe && (aba === "ativos" || aba === "projetos") && (
        <section className="card card-top-space" aria-label="Detalhe">
          <h2>{detalhe.registro.nome}</h2>
          {ativoDetalhe && (
            <>
              <h3>Identificação</h3>
              <Campo rotulo="País" valor={ativoDetalhe.pais} />
              <Campo rotulo="Campo" valor={ativoDetalhe.campo} />
              <Campo rotulo="Bacia / região" valor={ativoDetalhe.bacia} />
              <Campo rotulo="Sigla ANP / ID" valor={ativoDetalhe.sigla} />
              <Campo rotulo="Tipo" valor={ativoDetalhe.tipo} />
              <h3>Operação</h3>
              <Campo rotulo="Operadora do campo" valor={ativoDetalhe.operadora} />
              <Campo rotulo="Operador O&M" valor={ativoDetalhe.om} />
              <Campo rotulo="Proprietário / lessor"
                valor={ativoDetalhe.proprietario} />
              <Campo rotulo="Status" valor={ativoDetalhe.status} />
              <Campo rotulo="Ano de início"
                valor={ativoDetalhe.anoInicio
                  ? String(ativoDetalhe.anoInicio) : ""} />
              <Campo rotulo="Responsável por integridade"
                valor={ativoDetalhe.responsavelIntegridade} />
              <h3>Técnico</h3>
              <Campo rotulo="Helideck" valor={ativoDetalhe.helideck} />
              <Campo rotulo="Rede do helideck" valor={ativoDetalhe.helideckRede} />
              <Campo rotulo="Frictape instalada"
                valor={ativoDetalhe.frictapeInstalada} />
              <Campo rotulo="Produto Frictape"
                valor={ativoDetalhe.frictapeProduto} />
              <Campo rotulo="Capacidade petróleo (bpd)"
                valor={ativoDetalhe.capacidadePetroleo} />
              <Campo rotulo="Capacidade gás (mil m³/d)"
                valor={ativoDetalhe.capacidadeGas} />
              <Campo rotulo="Lâmina d'água (m)" valor={ativoDetalhe.laminaAgua} />
              <Campo rotulo="Escoamento" valor={ativoDetalhe.escoamento} />
              <Campo rotulo="Construtor / EPC" valor={ativoDetalhe.construtorEpc} />
              <Campo rotulo="Comprador técnico provável"
                valor={ativoDetalhe.compradorTecnico} />
              <Campo rotulo="Comprador contratual provável"
                valor={ativoDetalhe.compradorContratual} />
              <Campo rotulo="Descomissionamento / extensão"
                valor={ativoDetalhe.descomissionamento} />
            </>
          )}
          {!ativoDetalhe && (
            <>
              <Campo rotulo="País" valor={detalhe.registro.pais} />
              <Campo rotulo="Campo / bloco"
                valor={(detalhe.registro as Projeto).campo} />
              <Campo rotulo="Operadora" valor={detalhe.registro.operadora} />
              <Campo rotulo="EPC" valor={(detalhe.registro as Projeto).epc} />
              <Campo rotulo="Status" valor={detalhe.registro.status} />
              <Campo rotulo="Primeiro óleo / previsão"
                valor={(detalhe.registro as Projeto).primeiroOleo} />
              <Campo rotulo="Ação sugerida"
                valor={(detalhe.registro as Projeto).acaoSugerida} />
            </>
          )}

          <h3>Comercial</h3>
          {ativoDetalhe && (
            <>
              <Campo rotulo="Prioridade sugerida"
                valor={ativoDetalhe.prioridadeSugerida} />
              <Campo rotulo="Justificativa da sugestão"
                valor={ativoDetalhe.justificativaSugerida} />
              <Campo rotulo="Próxima ação sugerida"
                valor={ativoDetalhe.proximaAcaoSugerida} />
            </>
          )}
          {dados.permissoes.editarComercial ? (
            <form className="stack" onSubmit={(evento) => {
              evento.preventDefault();
              void salvar(
                `/api/inteligencia-offshore/${detalheTipo}/${encodeURIComponent(detalhe.registro.id)}`,
                { ...formComercial,
                  atualizadoEmEsperado: detalhe.registro.atualizadoEm });
            }}>
              <label>Prioridade manual
                <select value={formComercial.prioridadeManual}
                  onChange={(e) => setFormComercial({
                    ...formComercial, prioridadeManual: e.target.value })}>
                  {PRIORIDADES_MANUAIS.map((valor) => (
                    <option key={valor} value={valor}>{valor}</option>))}
                </select>
              </label>
              <label>Justificativa (obrigatória ao classificar)
                <textarea value={formComercial.justificativaManual}
                  onChange={(e) => setFormComercial({
                    ...formComercial, justificativaManual: e.target.value })} />
              </label>
              <label>Próxima ação
                <input value={formComercial.proximaAcao}
                  onChange={(e) => setFormComercial({
                    ...formComercial, proximaAcao: e.target.value })} />
              </label>
              <label>Observações
                <textarea value={formComercial.observacoes}
                  onChange={(e) => setFormComercial({
                    ...formComercial, observacoes: e.target.value })} />
              </label>
              <button type="submit" className="btn primary" disabled={ocupado}>
                Salvar campos comerciais
              </button>
            </form>
          ) : (
            <>
              <Campo rotulo="Prioridade manual"
                valor={detalhe.registro.prioridadeManual} />
              <Campo rotulo="Justificativa"
                valor={detalhe.registro.justificativaManual} />
              <Campo rotulo="Próxima ação" valor={detalhe.registro.proximaAcao} />
              <Campo rotulo="Observações" valor={detalhe.registro.observacoes} />
            </>
          )}

          {dados.permissoes.editarEstrutura && (
            <>
              <h3>Estrutura (administrador)</h3>
              <form className="stack" onSubmit={(evento) => {
                evento.preventDefault();
                const corpoEstrutura: Record<string, unknown> = {
                  ...formEstrutura,
                  atualizadoEmEsperado: detalhe.registro.atualizadoEm,
                };
                for (const campoAno of ["anoInicio", "anosOperacao"]) {
                  if (campoAno in corpoEstrutura) {
                    const valor = String(corpoEstrutura[campoAno] ?? "")
                      .trim();
                    corpoEstrutura[campoAno] = valor ? Number(valor) : null;
                  }
                }
                void salvar(
                  `/api/inteligencia-offshore/${detalheTipo}/${encodeURIComponent(detalhe.registro.id)}`,
                  corpoEstrutura);
              }}>
                {Object.entries(formEstrutura).map(([campo, valor]) => (
                  <label key={campo}>{campo}
                    <input value={valor} onChange={(e) =>
                      setFormEstrutura({ ...formEstrutura,
                        [campo]: e.target.value })} />
                  </label>
                ))}
                <button type="submit" className="btn" disabled={ocupado}>
                  Salvar estrutura
                </button>
              </form>
              <div className="row-actions">
                <button type="button" className="btn" disabled={ocupado}
                  onClick={() => void salvar(
                    `/api/inteligencia-offshore/${detalheTipo}/${encodeURIComponent(detalhe.registro.id)}`,
                    { ativo: !detalhe.registro.ativo })}>
                  {detalhe.registro.ativo ? "Inativar" : "Reativar"}
                </button>
              </div>
            </>
          )}

          <h3>Confiança e fontes</h3>
          {ativoDetalhe && (
            <p className="muted">
              Fonte: {ativoDetalhe.fonteNome || "não informada"}
              {` (${ativoDetalhe.fonteTipo})`}
              {urlSegura(ativoDetalhe.fonteUrl) && (
                <> · <a href={urlSegura(ativoDetalhe.fonteUrl) ?? undefined}
                  target="_blank" rel="noreferrer">abrir fonte</a></>)}
              {ativoDetalhe.fonteUrl && !urlSegura(ativoDetalhe.fonteUrl) &&
                " · URL da fonte inválida (não é http/https)"}
              {ativoDetalhe.ultimaValidacao
                ? ` · última validação: ${ativoDetalhe.ultimaValidacao}` : ""}
              {ativoDetalhe.confiancaRegistro
                ? ` · ${ativoDetalhe.confiancaRegistro}` : ""}
            </p>
          )}
          {!ativoDetalhe && (
            <p className="muted">
              Fonte: {(detalhe.registro as Projeto).fonteNome ||
                "não informada"}
              {urlSegura((detalhe.registro as Projeto).fonteUrl) && (
                <> · <a
                  href={urlSegura(
                    (detalhe.registro as Projeto).fonteUrl) ?? undefined}
                  target="_blank" rel="noreferrer">abrir fonte</a></>)}
            </p>
          )}
          <ul>
            {detalhe.confiancas.map((item) => (
              <li key={item.campo}>
                {item.campo}: <strong>{item.nivel}</strong>
                {item.observacao ? ` — ${item.observacao}` : ""}
              </li>
            ))}
          </ul>

          <h3>Histórico</h3>
          {detalhe.historico.length === 0 &&
            <p className="muted">Sem alterações registradas.</p>}
          <ul>
            {detalhe.historico.map((item) => (
              <li key={item.id}>
                {new Date(item.criadoEm).toLocaleString("pt-BR")} ·{" "}
                {item.acao}{item.campo ? ` (${item.campo})` : ""}
                {item.antes || item.depois
                  ? `: ${item.antes ?? "—"} → ${item.depois ?? "—"}` : ""}
                {item.autorNome ? ` · ${item.autorNome}` : ""}
              </li>
            ))}
          </ul>
          <button type="button" className="btn"
            onClick={() => setDetalhe(null)}>Fechar detalhe</button>
        </section>
      )}

      {aba === "duplicados" && (
        <section className="account-list card-top-space"
          aria-label="Duplicados">
          {dados.duplicados.length === 0 &&
            <p className="muted">Nenhum duplicado na fila.</p>}
          {dados.duplicados.map((duplicado) => {
            const camposComerciais = ["prioridadeManual",
              "justificativaManual", "proximaAcao", "observacoes"];
            const campos = duplicado.entidadeTipo === "projeto"
              ? ["nome", "pais", "tipo", "campo", "operadora", "epc",
                "status", "primeiroOleo", "acaoSugerida", "fonteNome",
                "fonteUrl", ...camposComerciais]
              : ["tipoRegistro", "nome", "pais", "campo", "operadora",
                "om", "proprietario", "tipo", "status", "bacia",
                "anoInicio", "anosOperacao", "sigla", "capacidadeNominal",
                "capacidadePetroleo", "capacidadeGas", "laminaAgua",
                "latitude", "longitude", "escoamento", "construtorEpc",
                "compradorCanal", "compradorTecnico", "compradorContratual",
                "responsavelIntegridade", "frictapeInstalada",
                "frictapeProduto", "frictapeAno", "helideck",
                "helideckRede", "vidaEstimadaAte", "descomissionamento",
                "fonteNome", "fonteUrl", "confiancaRegistro",
                "ultimaValidacao", "prioridadeSugerida",
                "justificativaSugerida", "proximaAcaoSugerida",
                ...camposComerciais];
            const colunaDoCampo: Record<string, string> = {
              tipoRegistro: "tipo_registro", anoInicio: "ano_inicio",
              anosOperacao: "anos_operacao",
              capacidadeNominal: "capacidade_nominal",
              capacidadePetroleo: "capacidade_petroleo",
              capacidadeGas: "capacidade_gas", laminaAgua: "lamina_agua",
              construtorEpc: "construtor_epc",
              compradorCanal: "comprador_canal",
              compradorTecnico: "comprador_tecnico",
              compradorContratual: "comprador_contratual",
              responsavelIntegridade: "responsavel_integridade",
              frictapeInstalada: "frictape_instalada",
              frictapeProduto: "frictape_produto",
              frictapeAno: "frictape_ano", helideckRede: "helideck_rede",
              vidaEstimadaAte: "vida_estimada_ate",
              fonteNome: "fonte_nome", fonteUrl: "fonte_url",
              confiancaRegistro: "confianca_registro",
              ultimaValidacao: "ultima_validacao",
              prioridadeSugerida: "prioridade_sugerida",
              justificativaSugerida: "justificativa_sugerida",
              proximaAcaoSugerida: "proxima_acao_sugerida",
              primeiroOleo: "primeiro_oleo", acaoSugerida: "acao_sugerida",
              prioridadeManual: "prioridade_manual",
              justificativaManual: "justificativa_manual",
              proximaAcao: "proxima_acao",
            };
            const principalIdEscolhido = principalDup[duplicado.id] ??
              String(duplicado.principal?.id ?? "");
            const trocouPrincipal = principalIdEscolhido !==
              String(duplicado.principal?.id ?? "");
            const ladoPrincipalEscolhido = trocouPrincipal
              ? "secundario" : "principal";
            return (
              <article className="card" key={duplicado.id}>
                <h3>{rotuloRegistro(duplicado.principal)} ×{" "}
                  {rotuloRegistro(duplicado.secundario)}{" "}
                  <span className="badge">{duplicado.estado}</span></h3>
                <p className="muted">{duplicado.motivo}</p>
                <div className="grid">
                  {(["principal", "secundario"] as const).map((lado) => {
                    const registro = duplicado[lado];
                    const resumo = (registro?.confiancaResumo ?? {}) as
                      Record<string, number>;
                    return (
                    <section key={lado}>
                      <h4>{lado === "principal" ? "Principal" : "Secundário"}
                        {": "}{rotuloRegistro(registro)}</h4>
                      <p>
                        <span className="badge">
                          {registro?.ativo ? "Ativo" : "Inativo"}</span>{" "}
                        {registro?.mescladoEmId
                          ? <span className="badge">Mesclado</span> : null}{" "}
                        {registro?.manual
                          ? <span className="badge">Manual</span> : null}{" "}
                        <span className="muted">
                          Confiança: {resumo.confirmado ?? 0} confirmado(s),
                          {" "}{resumo.parcial ?? 0} parcial(is),
                          {" "}{resumo.naoVerificado ?? 0} não verificado(s)
                        </span>
                      </p>
                      {campos.map((campo) => (
                        <Campo key={campo} rotulo={campo}
                          valor={String(registro?.[campo] ?? "")} />
                      ))}
                    </section>
                    );
                  })}
                </div>
                {duplicado.estado === "pendente" &&
                  dados.permissoes.mesclar && (
                  <form className="stack" onSubmit={(evento) =>
                    evento.preventDefault()}>
                    <label>Registro principal após a mesclagem
                      <select
                        value={principalIdEscolhido}
                        onChange={(e) => {
                          setPrincipalDup({
                            ...principalDup,
                            [duplicado.id]: e.target.value,
                          });
                          // Defaults dos campos seguem o principal
                          // escolhido: trocar limpa as escolhas.
                          setCamposDup({
                            ...camposDup, [duplicado.id]: {},
                          });
                        }}>
                        <option value={String(duplicado.principal?.id ?? "")}>
                          {rotuloRegistro(duplicado.principal)}
                          {duplicado.principal?.ativo ? "" : " (inativo)"}
                          {duplicado.principal?.manual ? " (manual)" : ""}
                        </option>
                        <option value={String(duplicado.secundario?.id ?? "")}>
                          {rotuloRegistro(duplicado.secundario)}
                          {duplicado.secundario?.ativo ? "" : " (inativo)"}
                          {duplicado.secundario?.manual ? " (manual)" : ""}
                        </option>
                      </select>
                    </label>
                    {campos.filter((campo) =>
                      String(duplicado.principal?.[campo] ?? "") !==
                      String(duplicado.secundario?.[campo] ?? "")).map((campo) => (
                      <label key={campo}>Manter {campo} de
                        <select
                          value={camposDup[duplicado.id]?.[campo] ??
                            ladoPrincipalEscolhido}
                          onChange={(e) => setCamposDup({
                            ...camposDup,
                            [duplicado.id]: {
                              ...(camposDup[duplicado.id] ?? {}),
                              [campo]: e.target.value,
                            },
                          })}>
                          <option value="principal">
                            {rotuloRegistro(duplicado.principal)}
                          </option>
                          <option value="secundario">
                            {rotuloRegistro(duplicado.secundario)}
                          </option>
                        </select>
                      </label>
                    ))}
                    <label>Justificativa da decisão
                      <textarea
                        value={justificativasDup[duplicado.id] ?? ""}
                        onChange={(e) => setJustificativasDup({
                          ...justificativasDup,
                          [duplicado.id]: e.target.value })} />
                    </label>
                    <div className="row-actions">
                      <button type="button" className="btn primary"
                        disabled={ocupado}
                        onClick={() => void salvar(
                          `/api/inteligencia-offshore/duplicados/${encodeURIComponent(duplicado.id)}/mesclar`,
                          { justificativa: justificativasDup[duplicado.id] ?? "",
                            principalId: principalIdEscolhido,
                            campos: Object.fromEntries(
                              Object.entries(camposDup[duplicado.id] ?? {})
                                .map(([campo, escolha]) => [
                                  colunaDoCampo[campo] ?? campo,
                                  // Escolha foi feita pelos lados da
                                  // tela; trocar o principal inverte.
                                  trocouPrincipal
                                    ? (escolha === "principal"
                                        ? "secundario" : "principal")
                                    : escolha,
                                ])) },
                          "POST").then(() => carregar())}>
                        Mesclar no principal escolhido
                      </button>
                      <button type="button" className="btn" disabled={ocupado}
                        onClick={() => void salvar(
                          `/api/inteligencia-offshore/duplicados/${encodeURIComponent(duplicado.id)}/rejeitar`,
                          { justificativa: justificativasDup[duplicado.id] ?? "" },
                          "POST").then(() => carregar())}>
                        Rejeitar (são registros distintos)
                      </button>
                    </div>
                  </form>
                )}
                {duplicado.justificativa &&
                  <p className="muted">Decisão: {duplicado.justificativa}</p>}
              </article>
            );
          })}
        </section>
      )}

      {aba === "cobertura" && (
        <>
          <section className="account-list card-top-space"
            aria-label="Cobertura por país">
            {dados.cobertura.map((item) => (
              <article className="card" key={item.id}>
                <h3>{item.pais}{" "}
                  <span className="badge">{item.prioridadeInvestigacao}</span>
                </h3>
                <Campo rotulo="Situação considerada" valor={item.situacao} />
                <Campo rotulo="Base inicial" valor={item.baseInicial} />
                <Campo rotulo="Lacuna / validação" valor={item.lacuna} />
              </article>
            ))}
            {dados.cobertura.length === 0 &&
              <p className="muted">Cobertura ainda não importada.</p>}
          </section>
          <section className="card card-top-space">
            <h2>Metodologia da última importação</h2>
            {dados.metodologia.length === 0 &&
              <p className="muted">Sem metodologia registrada ainda.</p>}
            {dados.metodologia.map((item, indice) => (
              <p key={`${item.chave}-${indice}`}>
                <strong>{item.chave}:</strong> {item.valor}</p>
            ))}
          </section>
        </>
      )}

      {aba === "importar" && dados.permissoes.importar && (
        <section className="card card-top-space" aria-label="Importar planilha">
          <h2>Importar planilha offshore</h2>
          <p className="muted">
            A planilha é lida neste navegador e conferida no servidor.
            Nada sobrescreve sem você ver o diff e confirmar. Campos
            comerciais editados no Hub são protegidos; conflito exige
            decisão. Remoção acima de 20% exige confirmação separada.
          </p>
          <button type="button" className="btn primary" disabled={ocupado}
            onClick={() => arquivoRef.current?.click()}>
            Escolher planilha .xlsx
          </button>
          <input ref={arquivoRef} type="file" accept=".xlsx" hidden
            aria-label="Planilha offshore"
            onChange={(e) => {
              const arquivo = e.target.files?.[0];
              e.target.value = "";
              void escolherArquivo(arquivo);
            }} />

          {conferencia && (
            <div className="stack card-top-space">
              <h3>Conferência (nada gravado ainda)</h3>
              <ul>
                <li>Ativos: {conferencia.ativos.total} na planilha ·{" "}
                  {conferencia.ativos.novos.length} novos ·{" "}
                  {conferencia.ativos.alterados.length} alterados ·{" "}
                  {conferencia.ativos.inalterados} inalterados ·{" "}
                  {conferencia.ativos.removidos.length} removidos
                  ({conferencia.percentualRemocao}%) ·{" "}
                  {conferencia.ativos.agregados} agregado(s)</li>
                <li>Projetos: {conferencia.projetos.total} na planilha ·{" "}
                  {conferencia.projetos.novos.length} novos ·{" "}
                  {conferencia.projetos.alterados.length} alterados ·{" "}
                  {conferencia.projetos.inalterados} inalterados ·{" "}
                  {conferencia.projetos.removidos.length} removidos</li>
                <li>Cobertura: {conferencia.cobertura.total} na planilha ·{" "}
                  {conferencia.cobertura.novos.length} novos
                  {conferencia.cobertura.novos.length > 0 &&
                    ` (${conferencia.cobertura.novos.join(", ")})`} ·{" "}
                  {conferencia.cobertura.alterados.length} alterados
                  {conferencia.cobertura.alterados.length > 0 &&
                    ` (${conferencia.cobertura.alterados.join(", ")})`} ·{" "}
                  {conferencia.cobertura.removidos.length} removidos
                  {conferencia.cobertura.removidos.length > 0 &&
                    ` (${conferencia.cobertura.removidos.join(", ")})`}</li>
                <li>Duplicados candidatos: {conferencia.duplicados.length}
                  {conferencia.duplicados.map((item) =>
                    ` ${item.nome} (${item.motivo})`).join(";")}</li>
                <li>Placeholders: {conferencia.placeholders.total}
                  {conferencia.placeholders.porCampo.map((item) =>
                    ` · ${item.rotulo}: ${item.total}`).join("")}</li>
              </ul>
              {conferencia.ativos.novos.length > 0 && (
                <p>Ativos novos:{" "}
                  {conferencia.ativos.novos.slice(0, 30)
                    .map((item) => item.nome).join(", ")}
                  {conferencia.ativos.novos.length > 30 &&
                    ` e mais ${conferencia.ativos.novos.length - 30}`}</p>
              )}
              {conferencia.ativos.alterados.length > 0 && (
                <>
                  <h4>Ativos alterados</h4>
                  <ul>
                    {conferencia.ativos.alterados.slice(0, 30).map((item) => (
                      <li key={item.chave}>{item.nome}:{" "}
                        {item.diferencas.map((d) =>
                          `${d.campo} ${d.antes} → ${d.depois}`).join("; ")}
                      </li>
                    ))}
                  </ul>
                  {conferencia.ativos.alterados.length > 30 && (
                    <p className="muted">Mostrando 30 de{" "}
                      {conferencia.ativos.alterados.length} alterados.</p>
                  )}
                </>
              )}
              {conferencia.projetos.alterados.length > 0 && (
                <>
                  <h4>Projetos alterados</h4>
                  <ul>
                    {conferencia.projetos.alterados.slice(0, 30)
                      .map((item) => (
                        <li key={item.chave}>{item.nome}:{" "}
                          {item.diferencas.map((d) =>
                            `${d.campo} ${d.antes} → ${d.depois}`).join("; ")}
                        </li>
                      ))}
                  </ul>
                  {conferencia.projetos.alterados.length > 30 && (
                    <p className="muted">Mostrando 30 de{" "}
                      {conferencia.projetos.alterados.length} alterados.</p>
                  )}
                </>
              )}
              {conferencia.projetos.novos.length > 0 && (
                <p>Projetos novos:{" "}
                  {conferencia.projetos.novos.slice(0, 30)
                    .map((item) => item.nome).join(", ")}
                  {conferencia.projetos.novos.length > 30 &&
                    ` e mais ${conferencia.projetos.novos.length - 30}`}</p>
              )}
              {conferencia.projetos.removidos.length > 0 && (
                <p>Projetos removidos (inativam, sem apagar):{" "}
                  {conferencia.projetos.removidos.slice(0, 30)
                    .map((item) => item.nome).join(", ")}
                  {conferencia.projetos.removidos.length > 30 &&
                    ` e mais ${conferencia.projetos.removidos.length - 30}`}</p>
              )}
              {conferencia.ativos.removidos.length > 0 && (
                <p>Ativos removidos (inativam, sem apagar):{" "}
                  {conferencia.ativos.removidos.slice(0, 30)
                    .map((item) => item.nome).join(", ")}
                  {conferencia.ativos.removidos.length > 30 &&
                    ` e mais ${conferencia.ativos.removidos.length - 30}`}</p>
              )}
              {conferencia.conflitos.map((item) => (
                <fieldset key={item.chave}>
                  <legend>Conflito em {item.nome} (edição manual no Hub)</legend>
                  <ul>
                    {item.conflitos.map((d) => (
                      <li key={d.campo}>{d.campo}: Hub &ldquo;{d.antes}&rdquo; ×
                        planilha &ldquo;{d.depois}&rdquo;</li>
                    ))}
                  </ul>
                  <label>
                    <input type="radio" name={`conflito-${item.chave}`}
                      checked={decisoes[item.chave] === "manter-hub"}
                      onChange={() => setDecisoes({
                        ...decisoes, [item.chave]: "manter-hub" })} />
                    {" "}Manter o Hub
                  </label>
                  <label>
                    <input type="radio" name={`conflito-${item.chave}`}
                      checked={decisoes[item.chave] === "usar-planilha"}
                      onChange={() => setDecisoes({
                        ...decisoes, [item.chave]: "usar-planilha" })} />
                    {" "}Usar a planilha
                  </label>
                </fieldset>
              ))}
              <label>
                <input type="checkbox" checked={confirmo}
                  onChange={(e) => setConfirmo(e.target.checked)} />
                {" "}Confiro o diff acima e confirmo a importação
              </label>
              {conferencia.exigeConfirmacaoRemocao && (
                <label>
                  <input type="checkbox" checked={confirmoRemocao}
                    onChange={(e) => setConfirmoRemocao(e.target.checked)} />
                  {" "}Confirmo remover/inativar acima de 20% em alguma
                  categoria (individuais{" "}
                  {conferencia.remocoes.individuais.removidos}/
                  {conferencia.remocoes.individuais.antes}, agregados{" "}
                  {conferencia.remocoes.agregados.removidos}/
                  {conferencia.remocoes.agregados.antes}, projetos{" "}
                  {conferencia.remocoes.projetos.removidos}/
                  {conferencia.remocoes.projetos.antes}, cobertura{" "}
                  {conferencia.remocoes.cobertura.removidos}/
                  {conferencia.remocoes.cobertura.antes})
                </label>
              )}
              <div className="row-actions">
                <button type="button" className="btn primary"
                  disabled={ocupado || !confirmo ||
                    conferencia.conflitos.some((item) =>
                      decisoes[item.chave] !== "manter-hub" &&
                      decisoes[item.chave] !== "usar-planilha") ||
                    (conferencia.exigeConfirmacaoRemocao && !confirmoRemocao)}
                  onClick={() => {
                    setOcupado(true);
                    void confirmarImportacaoOffshore(
                      importacaoId, confirmoRemocao, decisoes,
                      conferenciaHash)
                      .then(async (resultado) => {
                        setEstado(resultado.aviso);
                        if (resultado.ok) {
                          setConferencia(null);
                          await carregar();
                        }
                      })
                      .finally(() => setOcupado(false));
                  }}>
                  Confirmar importação
                </button>
                <button type="button" className="btn" disabled={ocupado}
                  onClick={() => {
                    void cancelarImportacaoOffshore(importacaoId)
                      .then((resultado) => {
                        setEstado(resultado.aviso);
                        setConferencia(null);
                      });
                  }}>
                  Cancelar
                </button>
              </div>
            </div>
          )}

          <h3>Importações recentes</h3>
          <ul>
            {dados.importacoes.map((item) => (
              <li key={item.id}>
                {item.arquivoNome || "planilha"} · {item.estado} ·{" "}
                {new Date(item.iniciadoEm).toLocaleString("pt-BR")}
                {item.estado === "concluida" && (
                  <>{" "}
                    <button type="button" className="btn" disabled={ocupado}
                      onClick={() => {
                        if (!window.confirm(
                          "Reverter esta importação para o estado anterior?")) {
                          return;
                        }
                        setOcupado(true);
                        void reverterImportacaoOffshore(item.id)
                          .then(async (resultado) => {
                            setEstado(resultado.aviso);
                            if (resultado.ok) await carregar();
                          })
                          .finally(() => setOcupado(false));
                      }}>
                      Reverter
                    </button>
                  </>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}
    </main>
  );
}
