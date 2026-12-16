"use client";

import { useRef, useState } from "react";
import { forecast, parseProbabilityInput, parseValueInput } from "../../src/domain/rules";
import type { Opportunity } from "../../src/domain/types";
import { useAccountNameField, useInitialParam, useInitialParamField, useLocalState } from "../../src/components/localStore";
import { hasSameAccountAndTitle, UNCONFIRMED_ACCOUNT } from "../../src/domain/pipelineLink";
import { createSubmitGuard } from "../../src/components/submitGuard";

const STAGES = ["qualificacao", "proposta", "negociacao", "fechamento", "ganha", "perdida"];
const STAGE_LABELS: Record<string, string> = {
  qualificacao: "Qualificação", proposta: "Proposta", negociacao: "Negociação",
  fechamento: "Fechamento", ganha: "Ganha", perdida: "Perdida",
};

const brl = (value: number) =>
  value.toLocaleString("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 0 });

export default function PipelinePage() {
  const [opportunities, setOpportunities] = useLocalState<Opportunity[]>("pipeline", []);
  const [accountName, setAccountName] = useAccountNameField();
  const submitGuard = useRef(createSubmitGuard());
  const [nextAction, setNextAction] = useState("");
  const [followUpDate, setFollowUpDate] = useState("");
  const [title, setTitle] = useInitialParamField("titulo");
  const [stage, setStage] = useState(STAGES[0]);
  const [value, setValue] = useState("");
  const [probability, setProbability] = useState("");
  const exclusiveParam = useInitialParam("exclusiva");
  const [exclusiveInput, setExclusive] = useState<boolean | null>(null);
  const exclusive = exclusiveInput ?? exclusiveParam === "1";


  const totals = forecast(opportunities);
  const duplicate = hasSameAccountAndTitle(opportunities, accountName, title);

  const [notice, setNotice] = useState("");
  function add() {
    if (!submitGuard.current.tryAcquire()) return;
    try {
      if (!title.trim()) {
        setNotice("Informe o título da oportunidade.");
        return;
      }
      const parsedValue = parseValueInput(value);
      if (!parsedValue.ok) {
        setNotice("Valor inválido: informe um número (ex.: 150000 ou 1.500,50) ou deixe vazio. Nada foi salvo.");
        return;
      }
      const parsedProbability = parseProbabilityInput(probability);
      if (!parsedProbability.ok) {
        setNotice("Probabilidade inválida: informe um número de 0 a 100 (ex.: 50, 50% ou 12,5%) ou deixe vazio. Nada foi salvo.");
        return;
      }
      const saved = setOpportunities([
        {
          id: `opp-${crypto.randomUUID()}`,
          accountName: accountName || UNCONFIRMED_ACCOUNT,
          title,
          stage,
          valueBrl: parsedValue.value,
          probability: parsedProbability.value,
          exclusiveFrictape: exclusive,
          nextAction: nextAction || undefined,
          followUpDate: followUpDate || undefined,
        },
        ...opportunities,
      ]);
      if (!saved) {
        setNotice("Não foi possível gravar neste navegador. Nada foi confirmado como salvo.");
        return;
      }
      setNotice("Oportunidade salva localmente.");
      setAccountName("");
      setTitle("");
      setStage(STAGES[0]);
      setValue("");
      setProbability("");
      setExclusive(false);
      setNextAction("");
      setFollowUpDate("");
    } finally {
      window.setTimeout(() => submitGuard.current.release(), 300);
    }
  }

  return (
    <main>
      <header className="top">
        <h1>Pipeline <span>Intelligence</span></h1>
        <p>Exclusiva Frictape vive aqui · forecast só sobre valor informado · dados só neste navegador (localStorage), sem backup ainda</p>
      </header>

      <section className="grid">
        <article className="card kpi"><div className="value">{opportunities.length}</div><div className="label">Oportunidades</div></article>
        <article className="card kpi"><div className="value">{brl(totals.grossBrl)}</div><div className="label">Forecast bruto</div><div className="detail">{totals.counted} com valor informado</div></article>
        <article className="card kpi"><div className="value">{brl(totals.weightedBrl)}</div><div className="label">Forecast ponderado</div></article>
      </section>

      <h2>Nova oportunidade</h2>
      <form className="stack" onSubmit={(e) => e.preventDefault()}>
        <label>Conta<input value={accountName} onChange={(e) => setAccountName(e.target.value)} /></label>
        <label>Título<input value={title} onChange={(e) => setTitle(e.target.value)} /></label>
        <label>
          Estágio
          <select value={stage} onChange={(e) => setStage(e.target.value)}>
            {STAGES.map((s) => <option key={s} value={s}>{STAGE_LABELS[s]}</option>)}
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
        <button type="button" className="btn primary" onClick={add}>Adicionar ao Pipeline</button>
        {notice && <p className="warn">{notice}</p>}
      </form>

      <h2>Oportunidades</h2>
      <section className="account-list">
        {opportunities.map((opp) => (
          <article className="card" key={opp.id}>
            <strong>{opp.title}</strong>
            <span className="muted">
              {opp.accountName} · {STAGE_LABELS[opp.stage] ?? opp.stage} · {opp.valueBrl !== null ? brl(opp.valueBrl) : "sem valor informado"} · {opp.probability === null ? "probabilidade não informada" : `${Math.round(opp.probability * 100)}%`}
              {opp.exclusiveFrictape ? " · EXCLUSIVA FRICTAPE (inbound)" : ""}{opp.nextAction ? ` · próxima ação: ${opp.nextAction}` : ""}{opp.followUpDate ? ` · follow-up ${opp.followUpDate}` : ""}
            </span>
            <div className="row-actions">
              <select
                aria-label={`Estágio de ${opp.title}`}
                value={opp.stage}
                onChange={(e) => { if (!setOpportunities(opportunities.map((o) => o.id === opp.id ? { ...o, stage: e.target.value } : o))) setNotice("Não foi possível gravar neste navegador."); }}
                className="auto-width"
              >
                {STAGES.map((s) => <option key={s} value={s}>{STAGE_LABELS[s]}</option>)}
              </select>
              <button type="button" className="btn" onClick={() => { if (!setOpportunities(opportunities.filter((o) => o.id !== opp.id))) setNotice("Não foi possível gravar neste navegador."); }}>Remover</button>
            </div>
          </article>
        ))}
        {opportunities.length === 0 && <p className="muted">Pipeline vazio neste navegador. Nenhum valor de exemplo é tratado como real.</p>}
      </section>
    </main>
  );
}
