"use client";

import { useRef, useState } from "react";
import Link from "next/link";
import { FEATURED_RFQ } from "../../src/domain/featuredRfq";
import { useFeaturedRfqOpen } from "../../src/components/useFeaturedRfqOpen";
import { classifyRfqText, evaluateRfqExclusivity, modalityForAccount } from "../../src/domain/rules";
import { LOCAL_KEYS, shareToWorkspace, useAccountNameField, useLocalState } from "../../src/components/localStore";
import { createSubmitGuard } from "../../src/components/submitGuard";
import { pipelineHrefFromRfq, translatorHrefFromRfq, UNCONFIRMED_ACCOUNT } from "../../src/domain/pipelineLink";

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
  const [accountName, setAccountName] = useAccountNameField();
  const submitGuard = useRef(createSubmitGuard());
  const [exclusive, setExclusive] = useState(false);
  const [title, setTitle] = useState("");
  const [processRef, setProcessRef] = useState("");
  const [deadline, setDeadline] = useState("");
  const [text, setText] = useState("");
  const [rfqs, setRfqs] = useLocalState<ManualRfq[]>(LOCAL_KEYS.rfqs, []);
  const [notice, setNotice] = useState("");


  const featuredOpen = useFeaturedRfqOpen();
  const products = classifyRfqText(`${title} ${text}`);
  const modality = accountName ? modalityForAccount(accountName) : null;

  const singleSourceAccount = modality?.modality === "single-source-exclusividade";
  const exclusivity = evaluateRfqExclusivity({
    exclusiveChecked: exclusive,
    singleSourceAccount,
    products,
  });

  function clearForm() {
    setAccountName("");
    setExclusive(false);
    setTitle("");
    setProcessRef("");
    setDeadline("");
    setText("");
  }

  function save() {
    if (!submitGuard.current.tryAcquire()) return;
    try {
      if (exclusivity.blocked) {
        setNotice("Exclusiva Frictape não se caça: registre no Pipeline/propostas, não como RFQ caçada.");
        return;
      }
      if (!title.trim()) {
        setNotice("Informe ao menos o título da RFQ.");
        return;
      }
      const rfq: ManualRfq = {
        id: `rfq-${crypto.randomUUID()}`,
        accountName: accountName || UNCONFIRMED_ACCOUNT,
        title,
        processRef,
        deadline,
        text,
        products: exclusivity.productsToSave,
        createdAt: new Date().toISOString(),
      };
      if (!setRfqs([rfq, ...rfqs])) {
        setNotice("Não foi possível gravar neste navegador. Nada foi confirmado como salvo.");
        return;
      }
      setNotice(
        exclusivity.warning
          ? `RFQ salva localmente. ${exclusivity.warning}`
          : "RFQ salva localmente. Análise assistiva, sem preço ou prazo afirmados.",
      );
      clearForm();
    } finally {
      window.setTimeout(() => submitGuard.current.release(), 300);
    }
  }

  function share() {
    if (exclusivity.blocked) {
      setNotice("Exclusiva Frictape não vai para #cotacoes-rfq como caça: ela vive no Pipeline.");
      return;
    }
    const shared = shareToWorkspace(
      "#cotacoes-rfq",
      `RFQ: ${title || "sem título"}`,
      `${accountName} · ${processRef} · prazo ${deadline} · produtos: ${exclusivity.productsToSave.join(", ") || "a validar"}`,
    );
    setNotice(
      shared
        ? exclusivity.warning
          ? `Compartilhado em #cotacoes-rfq. ${exclusivity.warning}`
          : "Compartilhado em #cotacoes-rfq."
        : "Não foi possível gravar neste navegador. Nada foi compartilhado.",
    );
  }

  return (
    <main>
      <header className="top">
        <h1>RFQ <span>Intelligence</span></h1>
        <p>Humano caça a RFQ e traz para cá · análise assistiva · exclusiva Frictape vive no Pipeline</p>
      </header>

      <article className="card rfq-real card-bottom-space">
        <span className="badge">
          {featuredOpen
            ? `EXEMPLO REAL · FONTE PÚBLICA ${FEATURED_RFQ.sourceCheckedLabel}`
            : `EXEMPLO REAL ENCERRADO · PRAZO ${FEATURED_RFQ.deadlineLabel}`}
        </span>
        <h3>{FEATURED_RFQ.accountName} via {FEATURED_RFQ.portal} — {FEATURED_RFQ.processRef}</h3>
        <p>
          {FEATURED_RFQ.title} ({FEATURED_RFQ.product}),{" "}
          {featuredOpen ? (
            <>prazo até <strong>{FEATURED_RFQ.deadlineLabel}</strong>.</>
          ) : (
            <>prazo encerrado em <strong>{FEATURED_RFQ.deadlineLabel}</strong>.</>
          )}
        </p>
      </article>

      <form className="stack" onSubmit={(e) => e.preventDefault()}>
        <label>Conta<input value={accountName} onChange={(e) => setAccountName(e.target.value)} placeholder="Ex.: PRIO, Equinor Brasil, Petrobras" /></label>
        <label>Título da RFQ<input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Ex.: Iluminação industrial para área classificada" /></label>
        <label>Referência do processo<input value={processRef} onChange={(e) => setProcessRef(e.target.value)} placeholder="Ex.: 7004707427" /></label>
        <label>Prazo de submissão<input value={deadline} onChange={(e) => setDeadline(e.target.value)} placeholder="Ex.: 04/01/2027" /></label>
        <label>Texto da RFQ (cole o que você caçou)<textarea value={text} onChange={(e) => setText(e.target.value)} /></label>
        <label className="checkbox-label">
          <input type="checkbox" className="auto-width" checked={exclusive} onChange={(e) => setExclusive(e.target.checked)} />
          Proposta exclusiva/single-source Frictape (inbound)
        </label>
      </form>

      <article className="card card-top-space">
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
        {exclusivity.blocked && (
          <p className="ok">
            Regra dura aplicada: exclusiva Frictape fora da caça — destino é o Pipeline.{" "}
            <Link className="btn" href={pipelineHrefFromRfq({ accountName, title, exclusive: true })}>Levar ao Pipeline</Link>
          </p>
        )}
        {!exclusivity.blocked && exclusivity.warning && <p className="warn">{exclusivity.warning}</p>}
        <p className="muted">Checklist: confirmar especificação e certificação exigidas; validar cadastro/qualificação no portal; confirmar contato comprador e especificador; não comprometer preço/prazo antes da fábrica.</p>
        <div className="row-actions">
          <button type="button" className="btn primary" onClick={save}>Salvar RFQ</button>
          <button type="button" className="btn" onClick={share}>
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
            <div className="row-actions">
              <Link className="btn" href={pipelineHrefFromRfq({ accountName: rfq.accountName, title: rfq.title, exclusive: false })}>Levar ao Pipeline</Link>
              <Link
                className="btn"
                href={translatorHrefFromRfq({
                  accountName: rfq.accountName,
                  title: rfq.title,
                  processRef: rfq.processRef,
                  deadline: rfq.deadline,
                  products: rfq.products,
                })}
              >
                Preparar minuta
              </Link>
            </div>
          </article>
        ))}
        {rfqs.length === 0 && <p className="muted">Nenhuma RFQ manual salva ainda neste navegador.</p>}
      </section>
    </main>
  );
}
