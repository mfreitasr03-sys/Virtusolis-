"use client";

import { Suspense, useCallback, useEffect, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import {
  ROTULO_STATUS_COTACAO,
  STATUS_COTACAO,
  cotacaoVencida,
  hojeLocal,
  validadeCotacaoVencida,
  type StatusCotacao,
} from "../../src/domain/cotacoes";
import { parseValueInput } from "../../src/domain/rules";
import { AvisoLista } from "../../src/components/AvisoLista";
import { createSubmitGuard } from "../../src/components/submitGuard";
import {
  AVISO_API_FORA,
  dataBR,
  linhaAutoria,
  pedirApi,
  quando,
  type CotacaoBanco,
  type HistoricoCotacao,
  type ListaCotacoes,
  type OportunidadeBanco,
  type RfqBanco,
} from "../../src/components/apiItens";

interface CamposComercial {
  conta: string;
  titulo: string;
  referencia: string;
  produtos: string;
  itens: string;
  quantidade: string;
  especificacao: string;
  certificacoes: string;
  localEntrega: string;
  prazoRfq: string;
  dataResposta: string;
  linkAnexos: string;
  observacoesComercial: string;
}

interface CamposCompras {
  fabricante: string;
  custo: string;
  moeda: string;
  incoterm: string;
  leadTime: string;
  validadeCotacao: string;
  observacoesCompras: string;
}

const COMERCIAL_VAZIO: CamposComercial = {
  conta: "", titulo: "", referencia: "", produtos: "", itens: "",
  quantidade: "", especificacao: "", certificacoes: "", localEntrega: "",
  prazoRfq: "", dataResposta: "", linkAnexos: "", observacoesComercial: "",
};

function comercialDe(cotacao: CotacaoBanco): CamposComercial {
  return {
    conta: cotacao.conta, titulo: cotacao.titulo, referencia: cotacao.referencia,
    produtos: cotacao.produtos, itens: cotacao.itens, quantidade: cotacao.quantidade,
    especificacao: cotacao.especificacao, certificacoes: cotacao.certificacoes,
    localEntrega: cotacao.localEntrega, prazoRfq: cotacao.prazoRfq,
    dataResposta: cotacao.dataResposta, linkAnexos: cotacao.linkAnexos,
    observacoesComercial: cotacao.observacoesComercial,
  };
}

function comprasDe(cotacao: CotacaoBanco): CamposCompras {
  return {
    fabricante: cotacao.fabricante,
    custo: cotacao.custo === null ? "" : String(cotacao.custo).replace(".", ","),
    moeda: cotacao.moeda, incoterm: cotacao.incoterm, leadTime: cotacao.leadTime,
    validadeCotacao: cotacao.validadeCotacao,
    observacoesCompras: cotacao.observacoesCompras,
  };
}

function rotuloStatus(status: string): string {
  return ROTULO_STATUS_COTACAO[status as StatusCotacao] ?? status;
}

function CotacoesConteudo() {
  const router = useRouter();
  const search = useSearchParams();
  const origemTipo = search.get("origemTipo");
  const origemId = search.get("origemId");
  const [itens, setItens] = useState<CotacaoBanco[]>([]);
  const [apagadas, setApagadas] = useState<CotacaoBanco[]>([]);
  const [permissoes, setPermissoes] = useState<ListaCotacoes["permissoes"] | null>(null);
  const [euId, setEuId] = useState("");
  const [autoresVinculados, setAutoresVinculados] = useState<string[]>([]);
  const [estadoLista, setEstadoLista] = useState<"carregando" | "ok" | "erro" | "sem-acesso">("carregando");
  const [notice, setNotice] = useState("");
  const [avisoLista, setAvisoLista] = useState("");
  const [filtro, setFiltro] = useState("todas");
  const [salvando, setSalvando] = useState(false);
  const submitGuard = useRef(createSubmitGuard());
  const chaveEnvio = useRef(crypto.randomUUID());
  const [novo, setNovo] = useState<CamposComercial>(COMERCIAL_VAZIO);
  const origemCarregada = useRef("");
  const [edicao, setEdicao] = useState<{
    cotacao: CotacaoBanco;
    comercial: CamposComercial;
    compras: CamposCompras;
    motivo: string;
    historico: HistoricoCotacao[];
  } | null>(null);
  const [acaoMotivo, setAcaoMotivo] = useState<{ id: string; status: string; motivo: string } | null>(null);
  const [confirmandoApagar, setConfirmandoApagar] = useState<string | null>(null);
  const hoje = hojeLocal();

  const lado = permissoes?.cotacoes;
  const ehComercial = lado === "comercial" || lado === "ambos";
  const ehCompras = lado === "compras" || lado === "ambos";

  const aplicarLista = useCallback(
    (status: number, corpo: ListaCotacoes & { erro?: string }, avisarFalha: boolean) => {
      if (status === 403) {
        setEstadoLista("sem-acesso");
        return false;
      }
      if (status !== 200) {
        setEstadoLista((atual) => (atual === "ok" ? atual : "erro"));
        if (avisarFalha) setNotice(corpo.erro ?? AVISO_API_FORA);
        return false;
      }
      setEstadoLista("ok");
      setItens(corpo.itens);
      setApagadas(corpo.apagados ?? []);
      setPermissoes(corpo.permissoes);
      setEuId(corpo.euId);
      setAutoresVinculados(corpo.autoresVinculados ?? []);
      return true;
    },
    [],
  );

  const carregar = useCallback(
    async (avisarFalha = false) => {
      try {
        const { status, corpo } = await pedirApi<ListaCotacoes>("/api/cotacoes");
        return aplicarLista(status, corpo, avisarFalha);
      } catch {
        setEstadoLista((atual) => (atual === "ok" ? atual : "erro"));
        if (avisarFalha) setNotice(AVISO_API_FORA);
        return false;
      }
    },
    [aplicarLista],
  );

  useEffect(() => {
    pedirApi<ListaCotacoes>("/api/cotacoes")
      .then(({ status, corpo }) => aplicarLista(status, corpo, true))
      .catch(() => {
        setEstadoLista("erro");
        setNotice(AVISO_API_FORA);
      });
    const aoVoltar = () => {
      if (document.visibilityState === "visible") void carregar();
    };
    document.addEventListener("visibilitychange", aoVoltar);
    window.addEventListener("focus", aoVoltar);
    return () => {
      document.removeEventListener("visibilitychange", aoVoltar);
      window.removeEventListener("focus", aoVoltar);
    };
  }, [carregar, aplicarLista]);

  // Pedir cotação a partir da RFQ/Pipeline: o formulário vem com a cópia
  // dos campos necessários; o servidor copia de novo ao gravar.
  useEffect(() => {
    if (!origemTipo || !origemId || !ehComercial) return;
    const chaveOrigem = `${origemTipo}:${origemId}`;
    if (origemCarregada.current === chaveOrigem) return;
    origemCarregada.current = chaveOrigem;
    chaveEnvio.current = crypto.randomUUID();
    const caminho =
      origemTipo === "rfq" ? `/api/rfqs/${origemId}` : `/api/oportunidades/${origemId}`;
    void (async () => {
      try {
        const { status, corpo } = await pedirApi<{ item: RfqBanco & OportunidadeBanco }>(caminho);
        if (status !== 200) {
          setNotice(corpo.erro ?? "Origem não encontrada.");
          return;
        }
        const item = corpo.item;
        setNovo({
          ...COMERCIAL_VAZIO,
          conta: item.accountName,
          titulo: item.title,
          referencia: origemTipo === "rfq" ? (item.processRef ?? "") : "",
          produtos: origemTipo === "rfq" ? (item.products ?? []).join(", ") : "",
          prazoRfq: origemTipo === "rfq" ? (item.deadline ?? "") : "",
        });
        setNotice("Confira os campos copiados da origem, complete o pedido e crie a cotação.");
      } catch {
        setNotice(AVISO_API_FORA);
      }
    })();
  }, [origemTipo, origemId, ehComercial]);

  async function criar() {
    if (!submitGuard.current.tryAcquire()) return;
    setSalvando(true);
    try {
      const { status, corpo } = await pedirApi<{ item: CotacaoBanco }>("/api/cotacoes", "POST", {
        chaveEnvio: chaveEnvio.current,
        origemTipo,
        origemId,
        ...novo,
      });
      if (status === 200 || status === 201) {
        chaveEnvio.current = crypto.randomUUID();
        setNovo(COMERCIAL_VAZIO);
        origemCarregada.current = "";
        router.replace("/cotacoes");
        setNotice("Cotação criada como Nova. Use Solicitar cotação para enviar a Compras.");
        await carregar();
        return;
      }
      setNotice(corpo.erro ?? AVISO_API_FORA);
    } catch {
      setNotice(AVISO_API_FORA);
    } finally {
      submitGuard.current.release();
      setSalvando(false);
    }
  }

  async function abrirEdicao(cotacao: CotacaoBanco) {
    let historico: HistoricoCotacao[] = [];
    try {
      const { status, corpo } = await pedirApi<{ item: CotacaoBanco; historico: HistoricoCotacao[] }>(
        `/api/cotacoes/${cotacao.id}`,
      );
      if (status === 200) historico = corpo.historico ?? [];
    } catch {
      historico = [];
    }
    setEdicao({
      cotacao,
      comercial: comercialDe(cotacao),
      compras: comprasDe(cotacao),
      motivo: "",
      historico,
    });
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function corpoEdicao(): Record<string, unknown> | null {
    if (!edicao) return null;
    const corpo: Record<string, unknown> = { versao: edicao.cotacao.versao };
    const status = edicao.cotacao.status as StatusCotacao;
    if (ehComercial && ["nova", "solicitada", "devolvida"].includes(status)) {
      Object.assign(corpo, edicao.comercial);
    }
    if (ehCompras && ["solicitada", "em-cotacao"].includes(status)) {
      const custo = parseValueInput(edicao.compras.custo);
      if (!custo.ok) {
        setNotice("Custo inválido: informe um número (ex.: 1250,50) ou deixe vazio. Nada foi salvo.");
        return null;
      }
      Object.assign(corpo, { ...edicao.compras, custo: custo.value });
    }
    return corpo;
  }

  async function salvarEdicao(novoStatus?: string) {
    if (!edicao || !submitGuard.current.tryAcquire()) return;
    const corpo = corpoEdicao();
    if (!corpo) {
      submitGuard.current.release();
      return;
    }
    if (novoStatus) {
      corpo.status = novoStatus;
      if (edicao.motivo.trim()) corpo.motivo = edicao.motivo.trim();
    }
    setSalvando(true);
    try {
      const { status, corpo: resposta } = await pedirApi<{ item: CotacaoBanco }>(
        `/api/cotacoes/${edicao.cotacao.id}`,
        "PATCH",
        corpo,
      );
      if (status === 200) {
        setNotice(
          novoStatus
            ? `Cotação agora está ${rotuloStatus(novoStatus)}.`
            : "Alterações salvas.",
        );
        setEdicao(null);
        await carregar();
        return;
      }
      if (resposta.conflito && resposta.atual) {
        const atual = resposta.atual as CotacaoBanco;
        setEdicao({ ...edicao, cotacao: atual });
        setNotice(
          `${resposta.erro ?? "Outra pessoa alterou esta cotação."} O que você digitou foi mantido; confira e salve de novo para gravar por cima.`,
        );
        await carregar();
        return;
      }
      setNotice(resposta.erro ?? AVISO_API_FORA);
    } catch {
      setNotice(AVISO_API_FORA);
    } finally {
      submitGuard.current.release();
      setSalvando(false);
    }
  }

  async function mudarStatus(cotacao: CotacaoBanco, status: string, motivo = "") {
    try {
      const { status: codigo, corpo } = await pedirApi(
        `/api/cotacoes/${cotacao.id}`,
        "PATCH",
        { versao: cotacao.versao, status, ...(motivo.trim() ? { motivo: motivo.trim() } : {}) },
      );
      setAvisoLista(
        codigo === 200
          ? `Cotação agora está ${rotuloStatus(status)}.`
          : (corpo.erro ?? AVISO_API_FORA),
      );
      if (codigo === 200) setAcaoMotivo(null);
    } catch {
      setAvisoLista(AVISO_API_FORA);
    }
    void carregar();
  }

  async function apagar(cotacao: CotacaoBanco) {
    setConfirmandoApagar(null);
    try {
      const { status, corpo } = await pedirApi(`/api/cotacoes/${cotacao.id}`, "DELETE", {
        versao: cotacao.versao,
      });
      setAvisoLista(
        status === 200
          ? "Cotação apagada. Administrador ou diretora pode recuperar na área de apagadas."
          : (corpo.erro ?? AVISO_API_FORA),
      );
    } catch {
      setAvisoLista(AVISO_API_FORA);
    }
    void carregar();
  }

  async function recuperar(cotacao: CotacaoBanco) {
    try {
      const { status, corpo } = await pedirApi(`/api/cotacoes/${cotacao.id}/restaurar`, "POST", {});
      setAvisoLista(status === 200 ? "Cotação recuperada." : (corpo.erro ?? AVISO_API_FORA));
    } catch {
      setAvisoLista(AVISO_API_FORA);
    }
    void carregar();
  }

  const podeApagar = (cotacao: CotacaoBanco) =>
    permissoes?.apagar === "tudo" ||
    (permissoes?.apagar === "proprio" &&
      (cotacao.criadoPorId === euId || autoresVinculados.includes(cotacao.criadoPorId)));

  const visiveis = filtro === "todas" ? itens : itens.filter((c) => c.status === filtro);
  const mostrandoNovo = Boolean(origemTipo && origemId && ehComercial);

  function camposComercial(
    valores: CamposComercial,
    aoMudar: (valores: CamposComercial) => void,
    desabilitado: boolean,
  ) {
    const campo = (
      rotulo: string,
      chave: keyof CamposComercial,
      tipo: "input" | "textarea" | "date" = "input",
    ) => (
      <label key={chave}>
        {rotulo}
        {tipo === "textarea" ? (
          <textarea
            value={valores[chave]}
            disabled={desabilitado}
            onChange={(e) => aoMudar({ ...valores, [chave]: e.target.value })}
          />
        ) : (
          <input
            type={tipo === "date" ? "date" : "text"}
            value={valores[chave]}
            disabled={desabilitado}
            onChange={(e) => aoMudar({ ...valores, [chave]: e.target.value })}
          />
        )}
      </label>
    );
    return (
      <>
        {campo("Conta", "conta")}
        {campo("Título", "titulo")}
        {campo("Referência", "referencia")}
        {campo("Produto(s)", "produtos")}
        {campo("Itens", "itens", "textarea")}
        {campo("Quantidade", "quantidade")}
        {campo("Especificação", "especificacao", "textarea")}
        {campo("Certificações exigidas", "certificacoes")}
        {campo("Local de entrega", "localEntrega")}
        {campo("Prazo da RFQ", "prazoRfq")}
        {campo("Data em que precisa da resposta", "dataResposta", "date")}
        {campo("Link de anexos (o sistema não guarda arquivos)", "linkAnexos")}
        {campo("Observações do Comercial", "observacoesComercial", "textarea")}
      </>
    );
  }

  function camposCompras(
    valores: CamposCompras,
    aoMudar: (valores: CamposCompras) => void,
    desabilitado: boolean,
  ) {
    const campo = (
      rotulo: string,
      chave: keyof CamposCompras,
      tipo: "input" | "textarea" | "date" = "input",
    ) => (
      <label key={chave}>
        {rotulo}
        {tipo === "textarea" ? (
          <textarea
            value={valores[chave]}
            disabled={desabilitado}
            onChange={(e) => aoMudar({ ...valores, [chave]: e.target.value })}
          />
        ) : (
          <input
            type={tipo === "date" ? "date" : "text"}
            inputMode={chave === "custo" ? "decimal" : undefined}
            value={valores[chave]}
            disabled={desabilitado}
            onChange={(e) => aoMudar({ ...valores, [chave]: e.target.value })}
          />
        )}
      </label>
    );
    return (
      <>
        {campo("Fabricante", "fabricante")}
        {campo("Custo", "custo")}
        {campo("Moeda (ex.: USD)", "moeda")}
        {campo("Incoterm", "incoterm")}
        {campo("Lead time", "leadTime")}
        {campo("Validade da cotação", "validadeCotacao", "date")}
        {campo("Observações de Compras", "observacoesCompras", "textarea")}
      </>
    );
  }

  if (estadoLista === "sem-acesso") {
    return (
      <main className="presentation-page">
        <header className="top">
          <h1>Cotações</h1>
          <p className="warn">Seu papel não acessa Cotações.</p>
        </header>
      </main>
    );
  }

  return (
    <main className="presentation-page">
      <header className="top">
        <h1>Cotações</h1>
        <p>
          Comercial pede, Compras cota. A cotação copia só o necessário da origem:
          margem, valor de venda, probabilidade e contatos não entram aqui.
        </p>
        <p className="warn">
          Cotações ainda estão fora do backup (pendência da PR 3): não usar com
          dado real até lá.
        </p>
      </header>

      {mostrandoNovo && (
        <>
          <h2>Nova cotação</h2>
          <form className="stack card" onSubmit={(e) => e.preventDefault()}>
            {camposComercial(novo, setNovo, false)}
            <div className="row-actions">
              <button type="button" className="btn primary" disabled={salvando} onClick={() => void criar()}>
                Criar cotação
              </button>
              <button type="button" className="btn" onClick={() => router.replace("/cotacoes")}>
                Cancelar
              </button>
            </div>
          </form>
        </>
      )}

      {edicao && (
        <>
          <h2>Editar cotação</h2>
          <form className="stack card" onSubmit={(e) => e.preventDefault()}>
            <p>
              <strong>{edicao.cotacao.titulo}</strong>{" "}
              <span className="badge">{rotuloStatus(edicao.cotacao.status)}</span>
            </p>
            <h3>Campos do Comercial</h3>
            {camposComercial(
              edicao.comercial,
              (comercial) => setEdicao({ ...edicao, comercial }),
              !ehComercial || !["nova", "solicitada", "devolvida"].includes(edicao.cotacao.status),
            )}
            <h3>Campos de Compras</h3>
            {camposCompras(
              edicao.compras,
              (compras) => setEdicao({ ...edicao, compras }),
              !ehCompras || !["solicitada", "em-cotacao"].includes(edicao.cotacao.status),
            )}
            <label>
              Motivo (obrigatório para devolver ou cancelar)
              <input
                value={edicao.motivo}
                onChange={(e) => setEdicao({ ...edicao, motivo: e.target.value })}
              />
            </label>
            <div className="row-actions">
              <button
                type="button"
                className="btn primary"
                disabled={
                  salvando ||
                  !(
                    (ehComercial && ["nova", "solicitada", "devolvida"].includes(edicao.cotacao.status)) ||
                    (ehCompras && ["solicitada", "em-cotacao"].includes(edicao.cotacao.status))
                  )
                }
                onClick={() => void salvarEdicao()}
              >
                Salvar alterações
              </button>
              {ehCompras && edicao.cotacao.status === "em-cotacao" && (
                <button type="button" className="btn" disabled={salvando} onClick={() => void salvarEdicao("cotada")}>
                  Salvar e marcar cotada
                </button>
              )}
              {ehCompras && ["solicitada", "em-cotacao"].includes(edicao.cotacao.status) && (
                <button type="button" className="btn" disabled={salvando} onClick={() => void salvarEdicao("devolvida")}>
                  Devolver ao Comercial
                </button>
              )}
              {ehComercial && ["nova", "devolvida"].includes(edicao.cotacao.status) && (
                <button type="button" className="btn" disabled={salvando} onClick={() => void salvarEdicao("solicitada")}>
                  Salvar e solicitar
                </button>
              )}
              {ehComercial && edicao.cotacao.status !== "cotada" && edicao.cotacao.status !== "cancelada" && (
                <button type="button" className="btn" disabled={salvando} onClick={() => void salvarEdicao("cancelada")}>
                  Cancelar cotação
                </button>
              )}
              <button type="button" className="btn" onClick={() => setEdicao(null)}>
                Fechar edição
              </button>
            </div>
            <h3>Histórico</h3>
            {edicao.historico.length === 0 ? (
              <p className="muted">Sem histórico carregado.</p>
            ) : (
              <ul>
                {edicao.historico.map((linha, indice) => (
                  <li key={indice}>
                    {quando(linha.feitoEm)} · {linha.feitoPorNome} ·{" "}
                    {linha.deStatus && linha.paraStatus && linha.deStatus !== linha.paraStatus
                      ? `${rotuloStatus(linha.deStatus)} → ${rotuloStatus(linha.paraStatus)}`
                      : linha.acao}
                    {linha.motivo ? ` · ${linha.motivo}` : ""}
                  </li>
                ))}
              </ul>
            )}
          </form>
        </>
      )}

      {notice && <p className="warn">{notice}</p>}

      <div className="section-head">
        <h2>Cotações da equipe</h2>
        <span>Ordenadas pela data em que a resposta é necessária</span>
      </div>
      <div className="row-actions">
        <label>
          Status
          <select value={filtro} onChange={(e) => setFiltro(e.target.value)} className="auto-width">
            <option value="todas">Todas</option>
            {STATUS_COTACAO.map((status) => (
              <option key={status} value={status}>{ROTULO_STATUS_COTACAO[status]}</option>
            ))}
          </select>
        </label>
        <button type="button" className="btn" onClick={() => void carregar(true)}>
          Atualizar
        </button>
      </div>

      <section className="account-list presentation-list">
        {visiveis.map((cotacao) => {
          const vencida = cotacaoVencida(
            cotacao.status as StatusCotacao, cotacao.dataResposta, hoje,
          );
          const validadeVencida = validadeCotacaoVencida(
            cotacao.status as StatusCotacao, cotacao.validadeCotacao, hoje,
          );
          return (
            <article className="card" key={cotacao.id}>
              <strong>{cotacao.titulo}</strong>
              <span>
                <span className="badge">{rotuloStatus(cotacao.status)}</span>{" "}
                {vencida && <span className="badge">Vencida</span>}{" "}
                {validadeVencida && <span className="badge">Validade vencida</span>}
              </span>
              <span className="muted">
                {cotacao.conta}
                {cotacao.referencia ? ` · ref. ${cotacao.referencia}` : ""}
                {cotacao.produtos ? ` · ${cotacao.produtos}` : ""}
                {cotacao.quantidade ? ` · qtd. ${cotacao.quantidade}` : ""}
                {cotacao.dataResposta
                  ? ` · resposta até ${dataBR(cotacao.dataResposta)}${vencida ? " (vencida)" : ""}`
                  : " · sem data de resposta"}
                {cotacao.prazoRfq ? ` · prazo RFQ ${cotacao.prazoRfq}` : ""}
              </span>
              {(cotacao.itens || cotacao.especificacao || cotacao.certificacoes || cotacao.localEntrega) && (
                <span className="muted">
                  {[cotacao.itens, cotacao.especificacao, cotacao.certificacoes, cotacao.localEntrega]
                    .filter(Boolean)
                    .join(" · ")}
                </span>
              )}
              {cotacao.linkAnexos && (
                <span>
                  <a href={cotacao.linkAnexos} target="_blank" rel="noreferrer">
                    Anexos (link externo)
                  </a>
                </span>
              )}
              {(cotacao.fabricante || cotacao.custo !== null || cotacao.leadTime) && (
                <span className="muted">
                  Compras: {cotacao.fabricante || "fabricante não informado"}
                  {cotacao.custo !== null
                    ? ` · custo ${cotacao.moeda} ${cotacao.custo.toLocaleString("pt-BR", { minimumFractionDigits: 2 })}`
                    : ""}
                  {cotacao.incoterm ? ` · ${cotacao.incoterm}` : ""}
                  {cotacao.leadTime ? ` · lead time ${cotacao.leadTime}` : ""}
                  {cotacao.validadeCotacao
                    ? ` · validade ${dataBR(cotacao.validadeCotacao)}${validadeVencida ? " (vencida)" : ""}`
                    : ""}
                </span>
              )}
              <span className="muted">{linhaAutoria(cotacao)}</span>
              <div className="row-actions">
                <button type="button" className="btn" onClick={() => void abrirEdicao(cotacao)}>
                  Editar e histórico
                </button>
                {ehComercial && ["nova", "devolvida"].includes(cotacao.status) && (
                  <button type="button" className="btn" onClick={() => void mudarStatus(cotacao, "solicitada")}>
                    Solicitar cotação
                  </button>
                )}
                {ehCompras && cotacao.status === "solicitada" && (
                  <button type="button" className="btn" onClick={() => void mudarStatus(cotacao, "em-cotacao")}>
                    Começar cotação
                  </button>
                )}
                {ehCompras && cotacao.status === "em-cotacao" && (
                  <button type="button" className="btn" onClick={() => void mudarStatus(cotacao, "cotada")}>
                    Marcar cotada
                  </button>
                )}
                {ehCompras && ["solicitada", "em-cotacao"].includes(cotacao.status) && (
                  <button
                    type="button"
                    className="btn"
                    onClick={() => setAcaoMotivo({ id: cotacao.id, status: "devolvida", motivo: "" })}
                  >
                    Devolver
                  </button>
                )}
                {ehComercial && !["cotada", "cancelada"].includes(cotacao.status) && (
                  <button
                    type="button"
                    className="btn"
                    onClick={() => setAcaoMotivo({ id: cotacao.id, status: "cancelada", motivo: "" })}
                  >
                    Cancelar
                  </button>
                )}
                {podeApagar(cotacao) && confirmandoApagar !== cotacao.id && (
                  <button type="button" className="btn" onClick={() => setConfirmandoApagar(cotacao.id)}>
                    Apagar
                  </button>
                )}
                {confirmandoApagar === cotacao.id && (
                  <>
                    <span>Apagar esta cotação para toda a equipe?</span>
                    <button type="button" className="btn" onClick={() => void apagar(cotacao)}>
                      Confirmar apagar
                    </button>
                    <button type="button" className="btn" onClick={() => setConfirmandoApagar(null)}>
                      Cancelar
                    </button>
                  </>
                )}
              </div>
              {acaoMotivo?.id === cotacao.id && (
                <div className="stack">
                  <label>
                    Motivo obrigatório
                    <input
                      value={acaoMotivo.motivo}
                      onChange={(e) => setAcaoMotivo({ ...acaoMotivo, motivo: e.target.value })}
                    />
                  </label>
                  <div className="row-actions">
                    <button
                      type="button"
                      className="btn primary"
                      onClick={() => void mudarStatus(cotacao, acaoMotivo.status, acaoMotivo.motivo)}
                    >
                      Confirmar {rotuloStatus(acaoMotivo.status).toLowerCase()}
                    </button>
                    <button type="button" className="btn" onClick={() => setAcaoMotivo(null)}>
                      Voltar
                    </button>
                  </div>
                </div>
              )}
            </article>
          );
        })}
        {estadoLista === "carregando" && <p className="muted">Carregando cotações…</p>}
        {estadoLista === "erro" && (
          <p className="muted">Não foi possível carregar as cotações. Confira a conexão e toque em Atualizar.</p>
        )}
        {estadoLista === "ok" && visiveis.length === 0 && (
          <p className="muted">
            Nenhuma cotação aqui. O pedido nasce no botão Pedir cotação de uma RFQ
            ou de uma oportunidade do Pipeline.
          </p>
        )}
      </section>

      <AvisoLista texto={avisoLista} onFechar={() => setAvisoLista("")} />
      {permissoes?.restaurar && apagadas.length > 0 && (
        <>
          <h2>Cotações apagadas</h2>
          <section className="account-list">
            {apagadas.map((cotacao) => (
              <article className="card" key={cotacao.id}>
                <strong>{cotacao.titulo}</strong>
                <span className="muted">
                  {cotacao.conta} · apagada por {cotacao.apagadoPorNome ?? "equipe"}
                  {cotacao.apagadoEm ? ` em ${quando(cotacao.apagadoEm)}` : ""}
                </span>
                <div className="row-actions">
                  <button type="button" className="btn" onClick={() => void recuperar(cotacao)}>
                    Recuperar
                  </button>
                </div>
              </article>
            ))}
          </section>
        </>
      )}
    </main>
  );
}

export default function CotacoesPage() {
  return (
    <Suspense fallback={null}>
      <CotacoesConteudo />
    </Suspense>
  );
}
