"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { forecast, parseProbabilityInput, parseValueInput } from "../../src/domain/rules";
import { PIPELINE_STAGES } from "../../src/domain/types";
import { useAccountNameField, useInitialParam, useInitialParamField } from "../../src/components/localStore";
import { hasSameAccountAndTitle } from "../../src/domain/pipelineLink";
import { ConflitoItem, type CampoConflito } from "../../src/components/ConflitoItem";
import { ROTULO_STATUS_COTACAO, type StatusCotacao } from "../../src/domain/cotacoes";
import { AvisoLista } from "../../src/components/AvisoLista";
import { createSubmitGuard } from "../../src/components/submitGuard";
import {
  AVISO_API_FORA,
  dataBR,
  linhaAutoria,
  pedirApi,
  quando,
  type ListaItens,
  type OportunidadeBanco,
  type PermissoesItens,
} from "../../src/components/apiItens";

const STAGE_LABELS: Record<string, string> = {
  qualificacao: "Qualificação", proposta: "Proposta", negociacao: "Negociação",
  fechamento: "Fechamento", ganha: "Ganha", perdida: "Perdida",
};

const brl = (value: number) =>
  value.toLocaleString("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 0 });

interface CamposOportunidade {
  conta: string;
  titulo: string;
  estagio: string;
  valor: string;
  probabilidade: string;
  exclusiva: boolean;
  proximaAcao: string;
  followUp: string;
}

interface Edicao {
  id: string;
  versao: number;
  original: CamposOportunidade;
}

function camposDe(opp: OportunidadeBanco): CamposOportunidade {
  return {
    conta: opp.accountName,
    titulo: opp.title,
    estagio: opp.stage,
    valor: opp.valueBrl === null ? "" : String(opp.valueBrl).replace(".", ","),
    probabilidade:
      opp.probability === null ? "" : String(Math.round(opp.probability * 10000) / 100).replace(".", ","),
    exclusiva: opp.exclusiveFrictape,
    proximaAcao: opp.nextAction ?? "",
    followUp: opp.followUpDate ?? "",
  };
}

function corpoDe(campos: CamposOportunidade) {
  const valor = parseValueInput(campos.valor);
  const probabilidade = parseProbabilityInput(campos.probabilidade);
  if (!valor.ok) return { erro: "Valor inválido: informe um número (ex.: 150000 ou 1.500,50) ou deixe vazio. Nada foi salvo." };
  if (!probabilidade.ok) {
    return { erro: "Probabilidade inválida: informe um número de 0 a 100 (ex.: 50, 50% ou 12,5%) ou deixe vazio. Nada foi salvo." };
  }
  return {
    corpo: {
      conta: campos.conta,
      titulo: campos.titulo,
      estagio: campos.estagio,
      valorBrl: valor.value,
      probabilidade: probabilidade.value,
      exclusivaFrictape: campos.exclusiva,
      proximaAcao: campos.proximaAcao,
      followUpDate: campos.followUp,
    },
  };
}

export default function PipelinePage() {
  const [opportunities, setOpportunities] = useState<OportunidadeBanco[]>([]);
  const [apagadas, setApagadas] = useState<OportunidadeBanco[]>([]);
  const [permissoes, setPermissoes] = useState<PermissoesItens | null>(null);
  const [euId, setEuId] = useState("");
  const [papel, setPapel] = useState("");
  const [autoresVinculados, setAutoresVinculados] = useState<string[]>([]);
  const [salvando, setSalvando] = useState(false);
  // Geração do estado do formulário: reaplicar, editar outro item ou
  // cancelar cria estado mais novo e resposta atrasada não desfaz.
  const geracaoRef = useRef(0);
  const [accountName, setAccountName] = useAccountNameField();
  const submitGuard = useRef(createSubmitGuard());
  const chaveEnvio = useRef(crypto.randomUUID());
  const [nextAction, setNextAction] = useState("");
  const [followUpDate, setFollowUpDate] = useState("");
  const [title, setTitle] = useInitialParamField("titulo");
  const [stage, setStage] = useState<string>(PIPELINE_STAGES[0]);
  const [value, setValue] = useState("");
  const [probability, setProbability] = useState("");
  const exclusiveParam = useInitialParam("exclusiva");
  const [exclusiveInput, setExclusive] = useState<boolean | null>(null);
  const exclusive = exclusiveInput ?? exclusiveParam === "1";
  const [edicao, setEdicao] = useState<Edicao | null>(null);
  const [conflito, setConflito] = useState<{
    atual: OportunidadeBanco; original: CamposOportunidade;
    meus: CamposOportunidade; reaplicado: boolean;
  } | null>(null);
  const [estadoLista, setEstadoLista] = useState<"carregando" | "ok" | "erro">("carregando");
  const carregouRef = useRef(false);
  const [pendenteEditar, setPendenteEditar] = useState<OportunidadeBanco | null>(null);
  const ultimoSucesso = useRef("");
  const [confirmandoApagar, setConfirmandoApagar] = useState<string | null>(null);
  const [notice, setNotice] = useState("");
  const [avisoLista, setAvisoLista] = useState("");
  // Conteúdo do primeiro envio, guardado na tela: se a resposta se perder
  // e outra pessoa alterar o item, é contra ele que se mede o que mudou.
  const primeiroEnvio = useRef<{ chave: string; campos: CamposOportunidade } | null>(null);

  const totals = forecast(opportunities);
  const duplicate = hasSameAccountAndTitle(
    opportunities.filter((opp) => opp.id !== edicao?.id),
    accountName,
    title,
  );

  // Atualizar só troca a lista; nunca apaga o que está sendo digitado.
  const carregar = useCallback(async (avisarFalha = false) => {
    try {
      const { status, corpo } = await pedirApi<ListaItens<OportunidadeBanco>>("/api/oportunidades");
      if (status !== 200) {
        if (!carregouRef.current) setEstadoLista("erro");
        if (avisarFalha) setNotice(corpo.erro ?? AVISO_API_FORA);
        return false;
      }
      carregouRef.current = true;
      setEstadoLista("ok");
      setOpportunities(corpo.itens);
      setApagadas(corpo.apagados ?? []);
      setPermissoes(corpo.permissoes);
      setEuId(corpo.euId);
      setPapel(corpo.papel ?? "");
      setAutoresVinculados(corpo.autoresVinculados ?? []);
      return true;
    } catch {
      if (!carregouRef.current) setEstadoLista("erro");
      if (avisarFalha) setNotice(AVISO_API_FORA);
      return false;
    }
  }, []);

  useEffect(() => {
    void carregar(true);
    const aoVoltar = () => {
      if (document.visibilityState === "visible") void carregar();
    };
    document.addEventListener("visibilitychange", aoVoltar);
    window.addEventListener("focus", aoVoltar);
    return () => {
      document.removeEventListener("visibilitychange", aoVoltar);
      window.removeEventListener("focus", aoVoltar);
    };
  }, [carregar]);

  function preencher(campos: CamposOportunidade) {
    setAccountName(campos.conta);
    setTitle(campos.titulo);
    setStage(campos.estagio);
    setValue(campos.valor);
    setProbability(campos.probabilidade);
    setExclusive(campos.exclusiva);
    setNextAction(campos.proximaAcao);
    setFollowUpDate(campos.followUp);
  }

  function limparFormulario() {
    geracaoRef.current += 1;
    preencher({
      conta: "", titulo: "", estagio: PIPELINE_STAGES[0], valor: "",
      probabilidade: "", exclusiva: false, proximaAcao: "", followUp: "",
    });
    setEdicao(null);
    setConflito(null);
    primeiroEnvio.current = null;
    chaveEnvio.current = crypto.randomUUID();
  }

  function camposAtuais(): CamposOportunidade {
    return {
      conta: accountName,
      titulo: title,
      estagio: stage,
      valor: value,
      probabilidade: probability,
      exclusiva: exclusive,
      proximaAcao: nextAction,
      followUp: followUpDate,
    };
  }

  async function add() {
    if (!submitGuard.current.tryAcquire()) return;
    const geracao = geracaoRef.current;
    setSalvando(true);
    try {
      if (!title.trim()) {
        if (!edicao && notice && notice === ultimoSucesso.current) return;
        setNotice("Informe o título da oportunidade.");
        return;
      }
      const montado = corpoDe(camposAtuais());
      if (!montado.corpo) {
        setNotice(montado.erro);
        return;
      }
      if (!edicao && primeiroEnvio.current?.chave !== chaveEnvio.current) {
        primeiroEnvio.current = { chave: chaveEnvio.current, campos: camposAtuais() };
      }
      const resposta = edicao
        ? await pedirApi<{ item: OportunidadeBanco }>(`/api/oportunidades/${edicao.id}`, "PATCH", {
            ...montado.corpo,
            versao: edicao.versao,
          })
        : await pedirApi<{ item: OportunidadeBanco }>("/api/oportunidades", "POST", {
            ...montado.corpo,
            chaveEnvio: chaveEnvio.current,
          });
      if (geracao !== geracaoRef.current) return;
      if (resposta.corpo.repetidoDiferente && resposta.corpo.atual) {
        const atual = resposta.corpo.atual as OportunidadeBanco;
        const primeiro = primeiroEnvio.current;
        if (atual.versao > 1 && primeiro?.chave === chaveEnvio.current) {
          // Outra pessoa alterou depois do primeiro envio: é conflito.
          // A edição fica na versão do envio, então salvar antes de
          // reaplicar não grava por cima da versão dela.
          const meus = camposAtuais();
          const mudouAlgo = (Object.keys(meus) as (keyof CamposOportunidade)[]).some(
            (campo) => meus[campo] !== primeiro.campos[campo],
          );
          setEdicao({ id: atual.id, versao: 1, original: primeiro.campos });
          setConflito({ atual, original: primeiro.campos, meus, reaplicado: false });
          setNotice(
            mudouAlgo
              ? "O primeiro envio já tinha sido gravado e outra pessoa alterou a oportunidade depois. Confira o que mudou, reaplique suas mudanças e salve."
              : "O primeiro envio já tinha sido gravado e outra pessoa alterou a oportunidade depois. Como você não mudou nada desde o envio, vale a versão atual: confira o que mudou e reaplique para continuar dela.",
          );
          void carregar();
          return;
        }
        setEdicao({ id: atual.id, versao: atual.versao, original: camposDe(atual) });
        setConflito(null);
        setNotice(resposta.corpo.erro ?? "O primeiro envio já tinha sido gravado.");
        void carregar();
        return;
      }
      if (resposta.status === 409 && resposta.corpo.atual && edicao) {
        setConflito({
          atual: resposta.corpo.atual as OportunidadeBanco,
          original: edicao.original,
          meus: camposAtuais(),
          reaplicado: false,
        });
        setNotice(resposta.corpo.erro ?? "Outra pessoa alterou esta oportunidade.");
        void carregar();
        return;
      }
      if (resposta.status >= 400) {
        setNotice(resposta.corpo.erro ?? AVISO_API_FORA);
        void carregar();
        return;
      }
      ultimoSucesso.current = "Oportunidade salva e compartilhada com a equipe.";
      setNotice(ultimoSucesso.current);
      limparFormulario();
      await carregar();
    } catch {
      // Repetir o envio usa a mesma chave: não cria oportunidade duplicada.
      setNotice(AVISO_API_FORA);
    } finally {
      submitGuard.current.release();
      setSalvando(false);
    }
  }

  function formularioSujo(): boolean {
    const atuais = camposAtuais();
    if (edicao) {
      return (Object.keys(atuais) as (keyof CamposOportunidade)[]).some(
        (campo) => atuais[campo] !== edicao.original[campo],
      );
    }
    return Boolean(
      atuais.conta || atuais.titulo || atuais.valor || atuais.probabilidade ||
      atuais.exclusiva || atuais.proximaAcao || atuais.followUp ||
      atuais.estagio !== PIPELINE_STAGES[0],
    );
  }

  function pedirEditar(opp: OportunidadeBanco) {
    if (formularioSujo()) {
      setPendenteEditar(opp);
      return;
    }
    editar(opp);
  }

  function editar(opp: OportunidadeBanco) {
    geracaoRef.current += 1;
    setPendenteEditar(null);
    const campos = camposDe(opp);
    preencher(campos);
    setEdicao({ id: opp.id, versao: opp.versao, original: campos });
    setConflito(null);
    setNotice(`Editando a oportunidade “${opp.title}”. Salvar grava para toda a equipe.`);
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function reaplicar() {
    if (!conflito || !edicao || salvando) return;
    geracaoRef.current += 1;
    const atuais = camposAtuais();
    const base = camposDe(conflito.atual);
    const mesclado = { ...base };
    (Object.keys(base) as (keyof CamposOportunidade)[]).forEach((campo) => {
      if (atuais[campo] !== conflito.original[campo]) {
        (mesclado[campo] as CamposOportunidade[typeof campo]) = atuais[campo];
      }
    });
    preencher(mesclado);
    setEdicao({ id: conflito.atual.id, versao: conflito.atual.versao, original: base });
    setConflito({ ...conflito, meus: atuais, reaplicado: true });
    setNotice("Suas mudanças foram reaplicadas sobre a versão atual. Confira e salve.");
  }

  const camposConflito: CampoConflito[] = conflito
    ? ([
        ["Conta", "conta"], ["Título", "titulo"], ["Estágio", "estagio"],
        ["Valor", "valor"], ["Probabilidade", "probabilidade"],
        ["Exclusiva", "exclusiva"], ["Próxima ação", "proximaAcao"],
        ["Follow-up", "followUp"],
      ] as [string, keyof CamposOportunidade][])
        .filter(([, campo]) => camposDe(conflito.atual)[campo] !== conflito.original[campo])
        .map(([rotulo, campo]) => {
          const formatar = (valor: CamposOportunidade[typeof campo]) =>
            campo === "estagio"
              ? (STAGE_LABELS[String(valor)] ?? String(valor))
              : campo === "exclusiva"
                ? (valor ? "Sim" : "Não")
                : campo === "followUp"
                  ? dataBR(String(valor))
                  : String(valor);
          return {
            rotulo,
            atual: formatar(camposDe(conflito.atual)[campo]),
            meu: conflito.meus[campo] !== conflito.original[campo]
              ? formatar(conflito.meus[campo])
              : null,
          };
        })
    : [];

  async function mudarEstagio(opp: OportunidadeBanco, novoEstagio: string) {
    // Só o estágio vai no pedido: valor e probabilidade não são relidos
    // do formulário nem arredondados na troca.
    try {
      const { status, corpo } = await pedirApi(`/api/oportunidades/${opp.id}`, "PATCH", {
        estagio: novoEstagio,
        versao: opp.versao,
      });
      setAvisoLista(
        status === 200
          ? `Estágio atualizado para ${STAGE_LABELS[novoEstagio] ?? novoEstagio}.`
          : (corpo.erro ?? AVISO_API_FORA),
      );
    } catch {
      setAvisoLista(AVISO_API_FORA);
    }
    void carregar();
  }

  async function apagar(opp: OportunidadeBanco) {
    setConfirmandoApagar(null);
    try {
      const { status, corpo } = await pedirApi(`/api/oportunidades/${opp.id}`, "DELETE", {
        versao: opp.versao,
      });
      setAvisoLista(
        status === 200
          ? "Oportunidade apagada. Administrador ou diretora pode recuperar na área de apagadas."
          : (corpo.erro ?? AVISO_API_FORA),
      );
    } catch {
      setAvisoLista(AVISO_API_FORA);
    }
    void carregar();
  }

  async function recuperar(opp: OportunidadeBanco) {
    try {
      const { status, corpo } = await pedirApi(`/api/oportunidades/${opp.id}/restaurar`, "POST", {});
      setAvisoLista(status === 200 ? "Oportunidade recuperada." : (corpo.erro ?? AVISO_API_FORA));
    } catch {
      setAvisoLista(AVISO_API_FORA);
    }
    void carregar();
  }

  const podeApagar = (opp: OportunidadeBanco) =>
    permissoes?.apagar === "tudo" ||
    (permissoes?.apagar === "proprio" &&
      (opp.criadoPorId === euId || autoresVinculados.includes(opp.criadoPorId)));

  return (
    <main className="presentation-page pipeline-page">
      <header className="top">
        <h1>Pipeline <span>Intelligence</span></h1>
        <p>Exclusiva Frictape vive aqui · forecast só sobre valor informado · oportunidades compartilhadas com a equipe</p>
      </header>

      <section className="grid pipeline-kpis">
        <article className="card kpi"><div className="value">{estadoLista === "ok" ? opportunities.length : "—"}</div><div className="label">Oportunidades</div></article>
        <article className="card kpi"><div className="value">{estadoLista === "ok" ? brl(totals.grossBrl) : "—"}</div><div className="label">Forecast bruto</div><div className="detail">{estadoLista === "ok" ? `${totals.counted} com valor informado` : "aguardando a lista"}</div></article>
        <article className="card kpi"><div className="value">{estadoLista === "ok" ? brl(totals.weightedBrl) : "—"}</div><div className="label">Forecast ponderado</div></article>
      </section>

      <h2>{edicao ? "Editar oportunidade" : "Nova oportunidade"}</h2>
      <form className="stack card pipeline-form" onSubmit={(e) => e.preventDefault()}>
        <label>Conta<input value={accountName} onChange={(e) => setAccountName(e.target.value)} /></label>
        <label>Título<input value={title} onChange={(e) => setTitle(e.target.value)} /></label>
        <label>
          Estágio
          <select value={stage} onChange={(e) => setStage(e.target.value)}>
            {PIPELINE_STAGES.map((s) => <option key={s} value={s}>{STAGE_LABELS[s]}</option>)}
          </select>
        </label>
        <label>Valor (R$, opcional)<input inputMode="decimal" value={value} onChange={(e) => setValue(e.target.value)} placeholder="Deixe vazio se não houver valor real" /></label>
        <label>Probabilidade (%) — informe, sem padrão inventado<input inputMode="numeric" value={probability} onChange={(e) => setProbability(e.target.value)} placeholder="Ex.: 50" /></label>
        <label className="checkbox-label">
          <input type="checkbox" className="auto-width" checked={exclusive} onChange={(e) => setExclusive(e.target.checked)} />
          Proposta exclusiva/single-source Frictape (inbound, não caçada)
        </label>
        <label>Próxima ação<input value={nextAction} onChange={(e) => setNextAction(e.target.value)} /></label>
        <label>Data de follow-up<input type="date" value={followUpDate} onChange={(e) => setFollowUpDate(e.target.value)} /></label>
        {duplicate && <p className="warn">Já existe uma oportunidade com esta conta e este título.</p>}
        {conflito && (
          <ConflitoItem
            resumo={`${conflito.atual.accountName} · ${conflito.atual.title} · ${STAGE_LABELS[conflito.atual.stage] ?? conflito.atual.stage} · alterada por ${conflito.atual.atualizadoPorNome} em ${quando(conflito.atual.atualizadoEm)}.`}
            campos={camposConflito}
            reaplicado={conflito.reaplicado}
            onReaplicar={reaplicar}
            desabilitado={salvando}
          />
        )}
        <div className="row-actions">
          <button type="button" className="btn primary" disabled={salvando} onClick={() => void add()}>
            {edicao ? "Salvar alterações" : "Adicionar ao Pipeline"}
          </button>
          {edicao && (
            <button type="button" className="btn" onClick={limparFormulario}>
              Cancelar edição
            </button>
          )}
        </div>
        {notice && <p className="warn">{notice}</p>}
      </form>

      <div className="section-head"><h2>Oportunidades da equipe</h2><span>Colunas por estágio · sem arrastar · mudança pelo seletor ou formulário</span></div>
      <div className="row-actions">
        <button type="button" className="btn" onClick={() => void carregar(true)}>
          Atualizar
        </button>
      </div>
      <section className="pipeline-board" aria-label="Pipeline por estágio">
        {[...PIPELINE_STAGES, ...(opportunities.some((opp) => !PIPELINE_STAGES.includes(opp.stage as typeof PIPELINE_STAGES[number])) ? ["desconhecido"] : [])].map((estagio) => {
          const doEstagio = estagio === "desconhecido" ? opportunities.filter((opp) => !PIPELINE_STAGES.includes(opp.stage as typeof PIPELINE_STAGES[number])) : opportunities.filter((opp) => opp.stage === estagio);
          const rotuloEstagio = estagio === "desconhecido" ? "Estágio não reconhecido" : STAGE_LABELS[estagio as keyof typeof STAGE_LABELS];
          return (
            <section className={`pipeline-column pipeline-column-${estagio}`} key={estagio} aria-label={`Coluna ${rotuloEstagio}`}>
              <div className="pipeline-column-head">
                <h3>{rotuloEstagio}</h3>
                <span>{doEstagio.length}</span>
              </div>
              <div className="pipeline-cards">
        {doEstagio.map((opp) => (
          <article className="card pipeline-card" key={opp.id}>
            <strong className="pipeline-card-title">{opp.title}</strong>
            <span className="muted">
              {opp.accountName} · {STAGE_LABELS[opp.stage] ?? opp.stage} · {opp.valueBrl !== null ? brl(opp.valueBrl) : "sem valor informado"} · {opp.probability === null ? "probabilidade não informada" : `${Math.round(opp.probability * 100)}%`}
              {opp.exclusiveFrictape ? " · EXCLUSIVA FRICTAPE (inbound)" : ""}{opp.nextAction ? ` · próxima ação: ${opp.nextAction}` : ""}{opp.followUpDate ? ` · follow-up ${opp.followUpDate}` : ""}
            </span>
            <span className="muted">{linhaAutoria(opp)}</span>
            {opp.cotacaoStatus && (
              <span className="muted">
                Cotação: {ROTULO_STATUS_COTACAO[opp.cotacaoStatus as StatusCotacao] ?? opp.cotacaoStatus}
              </span>
            )}
            <div className="row-actions">
              <select
                aria-label={`Estágio de ${opp.title}`}
                value={opp.stage}
                onChange={(e) => void mudarEstagio(opp, e.target.value)}
                className="auto-width"
              >
                {!PIPELINE_STAGES.includes(opp.stage as typeof PIPELINE_STAGES[number]) && <option value={opp.stage}>{opp.stage} (não reconhecido)</option>}
                {PIPELINE_STAGES.map((s) => <option key={s} value={s}>{STAGE_LABELS[s]}</option>)}
              </select>
              <button type="button" className="btn" onClick={() => pedirEditar(opp)}>Editar</button>
              {["administrador", "diretora", "comercial"].includes(papel) && (
                <Link className="btn" href={`/cotacoes?origemTipo=oportunidade&origemId=${opp.id}`}>
                  Pedir cotação
                </Link>
              )}
              {podeApagar(opp) && confirmandoApagar !== opp.id && (
                <button type="button" className="btn" onClick={() => setConfirmandoApagar(opp.id)}>
                  Apagar
                </button>
              )}
              {pendenteEditar?.id === opp.id && (
                <>
                  <span>Editar esta oportunidade vai descartar o que está no formulário. Continuar?</span>
                  <button type="button" className="btn" onClick={() => editar(opp)}>
                    Descartar e editar
                  </button>
                  <button type="button" className="btn" onClick={() => setPendenteEditar(null)}>
                    Manter o que digitei
                  </button>
                </>
              )}
              {confirmandoApagar === opp.id && (
                <>
                  <span>Apagar esta oportunidade para toda a equipe?</span>
                  <button type="button" className="btn" onClick={() => void apagar(opp)}>
                    Confirmar apagar
                  </button>
                  <button type="button" className="btn" onClick={() => setConfirmandoApagar(null)}>
                    Cancelar
                  </button>
                </>
              )}
            </div>
          </article>
        ))}
              {estadoLista === "ok" && doEstagio.length === 0 && (
                <p className="muted pipeline-empty">Nenhuma oportunidade neste estágio.</p>
              )}
              </div>
            </section>
          );
        })}
      </section>
        {estadoLista === "carregando" && <p className="muted">Carregando oportunidades…</p>}
        {estadoLista === "erro" && (
          <p className="muted">Não foi possível carregar as oportunidades. Confira a conexão e toque em Atualizar.</p>
        )}
        {estadoLista === "ok" && opportunities.length === 0 && (
          <p className="muted">Pipeline compartilhado vazio. Nenhum valor de exemplo é tratado como real.</p>
        )}

      <AvisoLista texto={avisoLista} onFechar={() => setAvisoLista("")} />
      {permissoes?.restaurar && apagadas.length > 0 && (
        <>
          <h2>Oportunidades apagadas</h2>
          <section className="account-list">
            {apagadas.map((opp) => (
              <article className="card" key={opp.id}>
                <strong className="pipeline-card-title">{opp.title}</strong>
                <span className="muted">
                  {opp.accountName} · apagada por {opp.apagadoPorNome ?? "equipe"}
                  {opp.apagadoEm ? ` em ${quando(opp.apagadoEm)}` : ""}
                </span>
                <div className="row-actions">
                  <button type="button" className="btn" onClick={() => void recuperar(opp)}>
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
