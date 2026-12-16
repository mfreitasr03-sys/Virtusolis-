"use client";

import { useState, useSyncExternalStore } from "react";
import { forecast, parseBrl } from "../../src/domain/rules";
import type { Opportunity } from "../../src/domain/types";
import { useLocalState } from "../../src/components/localStore";

const STAGES = ["qualificacao", "proposta", "negociacao", "fechamento", "ganha", "perdida"];
const STAGE_LABELS: Record<string, string> = {
  qualificacao: "Qualificação", proposta: "Proposta", negociacao: "Negociação",
  fechamento: "Fechamento", ganha: "Ganha", perdida: "Perdida",
};

const brl = (value: number) =>
  value.toLocaleString("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 0 });

export default function PipelinePage() {
  const contaParam = useSyncExternalStore(
    () => () => {},
    () => new URLSearchParams(window.location.search).get("conta") ?? "",
    () => "",
  );
  const [opportunities, setOpportunities] = useLocalState<Opportunity[]>("pipeline", []);
  const [accountNameInput, setAccountName] = useState("");
  const accountName = accountNameInput || contaParam;
  const [nextAction, setNextAction] = useState("");
  const [followUpDate, setFollowUpDate] = useState("");
  const [title, setTitle] = useState("");
  const [stage, setStage] = useState(STAGES[0]);
  const [value, setValue] = useState("");
  const [probability, setProbability] = useState("");
  const [exclusive, setExclusive] = useState(false);


  const totals = forecast(opportunities);

  function persist(next: Opportunity[]) {
    setOpportunities(next);
  }

  const [notice, setNotice] = useState("");
  function add() {
    if (!title.trim()) {
      setNotice("Informe o título da oportunidade.");
      return;
    }
    setNotice("");
    const parsedValue = value.trim() ? parseBrl(value) : null;
    persist([
      {
        id: `opp-${crypto.randomUUID()}`,
        accountName: accountName || "Conta a confirmar",
        title,
        stage,
        valueBrl: parsedValue !== null && Number.isFinite(parsedValue) ? parsedValue : null,
        probability: probability.trim() ? Math.min(100, Math.max(0, Number(probability) || 0)) / 100 : null,
        exclusiveFrictape: exclusive,
        nextAction: nextAction || undefined,
        followUpDate: followUpDate || undefined,
      },
      ...opportunities,
    ]);
    setTitle("");
    setValue("");
    setExclusive(false);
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
        <label style={{ display: "flex", gap: 8, alignItems: "center" }}>
          <input type="checkbox" checked={exclusive} onChange={(e) => setExclusive(e.target.checked)} style={{ width: "auto" }} />
          Proposta exclusiva/single-source Frictape (inbound, não caçada)
        </label>
        <label>Próxima ação<input value={nextAction} onChange={(e) => setNextAction(e.target.value)} /></label>
        <label>Data de follow-up<input type="date" value={followUpDate} onChange={(e) => setFollowUpDate(e.target.value)} /></label>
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
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
              <select
                aria-label={`Estágio de ${opp.title}`}
                value={opp.stage}
                onChange={(e) => persist(opportunities.map((o) => o.id === opp.id ? { ...o, stage: e.target.value } : o))}
                style={{ width: "auto" }}
              >
                {STAGES.map((s) => <option key={s} value={s}>{STAGE_LABELS[s]}</option>)}
              </select>
              <button type="button" className="btn" onClick={() => persist(opportunities.filter((o) => o.id !== opp.id))}>Remover</button>
            </div>
          </article>
        ))}
        {opportunities.length === 0 && <p className="muted">Pipeline vazio neste navegador. Nenhum valor de exemplo é tratado como real.</p>}
      </section>
    </main>
  );
}
