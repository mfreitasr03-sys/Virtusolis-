"use client";

import { useRef, useState } from "react";
import {
  clientDraftPt,
  factoryEmailEn,
  hasMarginLeak,
  initialTranslatorProduct,
  TRANSLATOR_PRODUCTS,
} from "../../src/domain/translator";
import {
  useAccountNameField,
  useInitialParam,
  useInitialParamField,
} from "../../src/components/localStore";
import { compartilharCard } from "../../src/components/apiItens";
import { createSubmitGuard } from "../../src/components/submitGuard";

export default function TranslatorPage() {
  const [accountName, setAccountName] = useAccountNameField();
  const productParam = useInitialParam("produto");
  const [productInput, setProductInput] = useState<string | null>(null);
  const product = productInput ?? initialTranslatorProduct(productParam);
  const [rfqTitle, setRfqTitle] = useInitialParamField("titulo");
  const [processRef, setProcessRef] = useInitialParamField("referencia");
  const [deadline, setDeadline] = useInitialParamField("prazo");
  const [scopeNotes, setScopeNotes] = useState("");
  const [notice, setNotice] = useState("");
  const submitGuard = useRef(createSubmitGuard());
  const tentativaCompartilhar = useRef({ chave: crypto.randomUUID() });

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
          <select value={product} onChange={(e) => setProductInput(e.target.value)}>
            {product === "" && <option value="">Escolha o produto</option>}
            {TRANSLATOR_PRODUCTS.map((name) => (
              <option key={name}>{name}</option>
            ))}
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
      <textarea aria-label="Minuta EN editável" className="draft-en" value={en} onChange={(e) => setEnDraft(e.target.value)} />
      <div className="row-actions">
        <button type="button" className="btn" onClick={() => copy(en, "Minuta EN")}>Copiar EN</button>
        <button
          type="button"
          className="btn"
          onClick={() => {
            if (marginLeak) {
              setNotice("Bloqueado: a minuta EN contém margem/desconto. Remova antes de compartilhar.");
              return;
            }
            if (!submitGuard.current.tryAcquire()) return;
            void compartilharCard(tentativaCompartilhar.current, "translator", "#comex-importacao", {
              produto: product,
              conta: accountName,
              minuta: en,
            })
              .then((resultado) => setNotice(resultado.aviso))
              .finally(() => submitGuard.current.release());
          }}
        >
          Compartilhar em #comex-importacao
        </button>
      </div>

      <h2>Minuta para o cliente (PT)</h2>
      {marginLeakPt && <p className="warn">Bloqueio: a minuta PT cita margem/desconto. Remova antes de copiar.</p>}
      <textarea aria-label="Minuta PT editável" className="draft-pt" value={pt} onChange={(e) => setPtDraft(e.target.value)} />
      <button type="button" className="btn" onClick={() => copy(pt, "Minuta PT")}>Copiar PT</button>
      {notice && <p className="ok">{notice}</p>}
      <p className="muted">Envio é humano, fora do sistema, após revisão. Nada é enviado automaticamente.</p>
    </main>
  );
}
