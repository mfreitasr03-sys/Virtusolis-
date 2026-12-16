"use client";

import { useState, useSyncExternalStore } from "react";
import { classifyRfqText, isHuntable, modalityForAccount } from "../../src/domain/rules";
import { shareToWorkspace, useLocalState } from "../../src/components/localStore";

interface ManualRfq {
  id: string;
  accountName: string;
  title: string;
  processRef: string;
  deadline: string;
  text: string;
  products: string[];
  createdAt: string;
}

export default function RfqPage() {
  const contaParam = useSyncExternalStore(
    () => () => {},
    () => new URLSearchParams(window.location.search).get("conta") ?? "",
    () => "",
  );
  const [accountNameInput, setAccountName] = useState("");
  const accountName = accountNameInput || contaParam;
  const [exclusive, setExclusive] = useState(false);
  const [title, setTitle] = useState("");
  const [processRef, setProcessRef] = useState("");
  const [deadline, setDeadline] = useState("");
  const [text, setText] = useState("");
  const [rfqs, setRfqs] = useLocalState<ManualRfq[]>("rfqs-manuais", []);
  const [notice, setNotice] = useState("");


  const products = classifyRfqText(`${title} ${text}`);
  const modality = accountName ? modalityForAccount(accountName) : null;

  const autoExclusive = modality?.modality === "single-source-exclusividade";
  const huntable = isHuntable({ id: "draft", accountName, product: "Frictape", exclusiveFrictape: exclusive || autoExclusive, source: "manual" });

  function save() {
    if (!huntable) {
      setNotice("Exclusiva Frictape não se caça: registre no Pipeline/propostas, não como RFQ caçada.");
      return;
    }
    if (!title.trim()) {
      setNotice("Informe ao menos o título da RFQ.");
      return;
    }
    const rfq: ManualRfq = {
      id: `rfq-${crypto.randomUUID()}`,
      accountName: accountName || "Conta a confirmar",
      title,
      processRef,
      deadline,
      text,
      products,
      createdAt: new Date().toISOString(),
    };
    const next = [rfq, ...rfqs];
    setRfqs(next);
    setNotice("RFQ salva localmente. Análise assistiva, sem preço ou prazo afirmados.");
  }

  return (
    <main>
      <header className="top">
        <h1>RFQ <span>Intelligence</span></h1>
        <p>Humano caça a RFQ e traz para cá · análise assistiva · exclusiva Frictape vive no Pipeline</p>
      </header>

      <article className="card rfq-real" style={{ marginBottom: 20 }}>
        <span className="badge">EXEMPLO REAL · FONTE PÚBLICA 16/12/2026</span>
        <h3>Petrobras via Petronect — 7004707427</h3>
        <p>Iluminação industrial para área classificada (Wolf Safety), prazo até <strong>04/01/2027</strong>.</p>
      </article>

      <form className="stack" onSubmit={(e) => e.preventDefault()}>
        <label>Conta<input value={accountName} onChange={(e) => setAccountName(e.target.value)} placeholder="Ex.: PRIO, Equinor Brasil, Petrobras" /></label>
        <label>Título da RFQ<input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Ex.: Iluminação industrial para área classificada" /></label>
        <label>Referência do processo<input value={processRef} onChange={(e) => setProcessRef(e.target.value)} placeholder="Ex.: 7004707427" /></label>
        <label>Prazo de submissão<input value={deadline} onChange={(e) => setDeadline(e.target.value)} placeholder="Ex.: 04/01/2027" /></label>
        <label>Texto da RFQ (cole o que você caçou)<textarea value={text} onChange={(e) => setText(e.target.value)} /></label>
        <label style={{ display: "flex", gap: 8, alignItems: "center" }}>
          <input type="checkbox" checked={exclusive} onChange={(e) => setExclusive(e.target.checked)} style={{ width: "auto" }} />
          Proposta exclusiva/single-source Frictape (inbound)
        </label>
      </form>

      <article className="card" style={{ marginTop: 16 }}>
        <h3>Análise assistiva</h3>
        <p className="muted">
          Produtos do portfólio detectados: {products.length ? products.join(", ") : "nenhum detectado — validar manualmente"}.
        </p>
        {modality && (
          <>
            <p><strong>Modalidade:</strong> {modality.label}</p>
            <p><strong>Estratégia de margem:</strong> {modality.marginStrategy}</p>
          </>
        )}
        {!huntable && <p className="ok">Regra dura aplicada: exclusiva Frictape fora da caça — destino é o Pipeline.</p>}
        <p className="muted">Checklist: confirmar especificação e certificação exigidas; validar cadastro/qualificação no portal; confirmar contato comprador e especificador; não comprometer preço/prazo antes da fábrica.</p>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          <button type="button" className="btn primary" onClick={save}>Salvar RFQ</button>
          <button
            type="button"
            className="btn"
            onClick={() => {
              if (!huntable) {
                setNotice("Exclusiva Frictape não vai para #cotacoes-rfq como caça: ela vive no Pipeline.");
                return;
              }
              shareToWorkspace("#cotacoes-rfq", `RFQ: ${title || "sem título"}`, `${accountName} · ${processRef} · prazo ${deadline} · produtos: ${products.join(", ") || "a validar"}`);
              setNotice("Compartilhado em #cotacoes-rfq.");
            }}
          >
            Enviar para #cotacoes-rfq
          </button>
        </div>
        {notice && <p className="ok">{notice}</p>}
      </article>

      <h2>RFQs manuais salvas</h2>
      <section className="account-list">
        {rfqs.map((rfq) => (
          <article className="card" key={rfq.id}>
            <strong>{rfq.title}</strong>
            <span className="muted">{rfq.accountName} · {rfq.processRef || "sem referência"} · prazo {rfq.deadline || "a confirmar"} · {rfq.products.join(", ") || "produto a validar"}</span>
          </article>
        ))}
        {rfqs.length === 0 && <p className="muted">Nenhuma RFQ manual salva ainda neste navegador.</p>}
      </section>
    </main>
  );
}
