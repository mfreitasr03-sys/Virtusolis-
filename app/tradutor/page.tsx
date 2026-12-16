"use client";

import { useState } from "react";
import { clientDraftPt, factoryEmailEn, hasMarginLeak } from "../../src/domain/translator";
import { shareToWorkspace } from "../../src/components/localStore";

export default function TranslatorPage() {
  const [accountName, setAccountName] = useState("");
  const [product, setProduct] = useState("Wolf Safety");
  const [rfqTitle, setRfqTitle] = useState("");
  const [processRef, setProcessRef] = useState("");
  const [deadline, setDeadline] = useState("");
  const [scopeNotes, setScopeNotes] = useState("");
  const [notice, setNotice] = useState("");

  const input = { accountName, product, rfqTitle, processRef, deadline, scopeNotes };
  const [enDraft, setEnDraft] = useState<string | null>(null);
  const [ptDraft, setPtDraft] = useState<string | null>(null);
  const en = enDraft ?? factoryEmailEn(input);
  const pt = ptDraft ?? clientDraftPt(input);
  const marginLeak = hasMarginLeak(en);
  const marginLeakPt = hasMarginLeak(pt);

  async function copy(text: string, label: string) {
    if (hasMarginLeak(text)) {
      setNotice(`Bloqueado: a ${label.toLowerCase()} contém margem/desconto. Remova antes de copiar ou compartilhar.`);
      return;
    }
    try {
      await navigator.clipboard.writeText(text);
      setNotice(`${label} copiada.`);
    } catch {
      setNotice("Não foi possível copiar automaticamente; selecione o texto manualmente.");
    }
  }

  return (
    <main>
      <header className="top">
        <h1>Technical <span>Translator</span></h1>
        <p>Minuta editável · sem preço/prazo inventado · margem nunca vai para a fábrica</p>
      </header>

      <form className="stack" onSubmit={(e) => e.preventDefault()}>
        <label>Conta<input value={accountName} onChange={(e) => setAccountName(e.target.value)} /></label>
        <label>
          Produto
          <select value={product} onChange={(e) => setProduct(e.target.value)}>
            <option>Frictape</option>
            <option>Roxtec</option>
            <option>Dropsafe</option>
            <option>Wolf Safety</option>
          </select>
        </label>
        <label>Título da RFQ<input value={rfqTitle} onChange={(e) => setRfqTitle(e.target.value)} /></label>
        <label>Referência do processo<input value={processRef} onChange={(e) => setProcessRef(e.target.value)} /></label>
        <label>Prazo de submissão<input value={deadline} onChange={(e) => setDeadline(e.target.value)} /></label>
        <label>Notas de escopo<textarea value={scopeNotes} onChange={(e) => setScopeNotes(e.target.value)} /></label>
      </form>

      <h2>E-mail para a fábrica (EN)</h2>
      {(enDraft !== null || ptDraft !== null) && (
        <p className="warn">
          Minuta editada manualmente: ela não acompanha mudanças nos campos acima.{" "}
          <button type="button" className="btn" onClick={() => { setEnDraft(null); setPtDraft(null); }}>
            Regenerar minutas dos campos
          </button>
        </p>
      )}
      {marginLeak && <p className="warn">Bloqueio: as notas de escopo citam margem/desconto. Remova antes de enviar à fábrica — estratégia de margem nunca vaza.</p>}
      <textarea aria-label="Minuta EN editável" value={en} onChange={(e) => setEnDraft(e.target.value)} style={{ minHeight: 260 }} />
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
        <button type="button" className="btn" onClick={() => copy(en, "Minuta EN")}>Copiar EN</button>
        <button
          type="button"
          className="btn"
          onClick={() => {
            if (marginLeak) {
              setNotice("Bloqueado: a minuta EN contém margem/desconto. Remova antes de compartilhar.");
              return;
            }
            const shared = shareToWorkspace("#comex-importacao", `Minuta fábrica: ${product} — ${accountName}`, en);
            setNotice(shared ? "Compartilhado em #comex-importacao." : "Não foi possível gravar neste navegador. Nada foi compartilhado.");
          }}
        >
          Compartilhar em #comex-importacao
        </button>
      </div>

      <h2>Minuta para o cliente (PT)</h2>
      {marginLeakPt && <p className="warn">Bloqueio: a minuta PT cita margem/desconto. Remova antes de copiar.</p>}
      <textarea aria-label="Minuta PT editável" value={pt} onChange={(e) => setPtDraft(e.target.value)} style={{ minHeight: 220 }} />
      <button type="button" className="btn" onClick={() => copy(pt, "Minuta PT")}>Copiar PT</button>
      {notice && <p className="ok">{notice}</p>}
      <p className="muted">Envio é humano, fora do sistema, após revisão. Nada é enviado automaticamente.</p>
    </main>
  );
}
