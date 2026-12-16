"use client";

import { useState } from "react";
import { answerKnowledge, type KnowledgeAnswer } from "../../src/domain/knowledge";

const EXAMPLES = [
  "Quando Frictape abre a conta?",
  "Como Roxtec entra em estaleiro?",
  "Dropsafe abre conta ou é cross-sell?",
  "Wolf Safety na Petrobras, como funciona?",
];

export default function KnowledgePage() {
  const [question, setQuestion] = useState("");
  const [answer, setAnswer] = useState<KnowledgeAnswer | null>(null);

  function ask(text: string) {
    setQuestion(text);
    setAnswer(answerKnowledge(text));
  }

  return (
    <main>
      <header className="top">
        <h1>Technical <span>Knowledge</span></h1>
        <p>Resposta assistiva sobre o portfólio · especificação fina exige manual oficial</p>
      </header>

      <form className="stack" onSubmit={(e) => { e.preventDefault(); ask(question); }}>
        <label>
          Pergunta técnica/comercial
          <input value={question} onChange={(e) => setQuestion(e.target.value)} placeholder="Ex.: Frictape em embarcação de apoio?" />
        </label>
        <button type="submit" className="btn primary">Perguntar</button>
      </form>

      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 14 }}>
        {EXAMPLES.map((example) => (
          <button key={example} type="button" className="btn" onClick={() => ask(example)}>{example}</button>
        ))}
      </div>

      {answer && (
        <article className="card" style={{ marginTop: 20 }}>
          {answer.product && <span className="tag">{answer.product.toUpperCase()}</span>}
          <p>{answer.answer}</p>
          {answer.crossSell && <p><strong>Cross-sell:</strong> {answer.crossSell}</p>}
          {answer.needsOfficialManual && (
            <p className="muted">Resposta assistiva (DEMO determinístico, sem IA externa nesta etapa). Dependência: confirmar especificação, certificação e limites no manual oficial do fabricante antes de propor.</p>
          )}
        </article>
      )}
    </main>
  );
}
