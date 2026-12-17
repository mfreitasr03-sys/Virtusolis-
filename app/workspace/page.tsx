"use client";

import { useState } from "react";
import {
  CHANNELS,
  LOCAL_KEYS,
  useLocalState,
  type SharedCard,
} from "../../src/components/localStore";

interface Message {
  id: string;
  channel: string;
  author: string;
  text: string;
  createdAt: string;
}

const AUTHORS = ["Marlon", "Fernanda", "Vendedor Técnico", "Analista de Procurement", "Processos"];

export default function WorkspacePage() {
  const [channel, setChannel] = useState<string>(CHANNELS[0]);
  const [author, setAuthor] = useState(AUTHORS[0]);
  const [text, setText] = useState("");
  const [notice, setNotice] = useState("");
  const [messages, setMessages] = useLocalState<Message[]>(LOCAL_KEYS.messages, []);
  const [cards] = useLocalState<SharedCard[]>(LOCAL_KEYS.cards, []);

  function send() {
    if (!text.trim()) return;
    const next = [
      { id: `msg-${crypto.randomUUID()}`, channel, author, text, createdAt: new Date().toISOString() },
      ...messages,
    ];
    if (!setMessages(next)) {
      setNotice("Não foi possível gravar neste navegador. A mensagem não foi enviada.");
      return;
    }
    setNotice("");
    setText("");
  }

  const channelMessages = messages.filter((m) => m.channel === channel);
  const channelCards = cards.filter((c) => c.channel === channel);

  return (
    <main>
      <header className="top">
        <h1>Work<span>space</span></h1>
        <p>Canais internos locais · cards dos módulos caem aqui · nada sai do sistema</p>
      </header>

      <div className="nav" role="group" aria-label="Canais">
        {CHANNELS.map((c) => (
          <button
            key={c}
            type="button"
            className={channel === c ? "btn primary" : "btn"}
            aria-pressed={channel === c}
            onClick={() => setChannel(c)}
          >
            {c}
          </button>
        ))}
      </div>

      <form className="stack" onSubmit={(e) => e.preventDefault()}>
        <label>
          Autor (persona local DEMO — não é login nem identidade real)
          <select value={author} onChange={(e) => setAuthor(e.target.value)}>
            {AUTHORS.map((a) => <option key={a}>{a}</option>)}
          </select>
        </label>
        <label>Mensagem em {channel}<textarea value={text} onChange={(e) => setText(e.target.value)} /></label>
        <button type="button" className="btn primary" onClick={send}>Enviar no canal</button>
        {notice && <p className="warn">{notice}</p>}
      </form>

      <h2>Cards compartilhados em {channel}</h2>
      <section className="account-list">
        {channelCards.map((card) => (
          <article className="card" key={card.id}>
            <strong>{card.title}</strong>
            <pre className="draft">{card.body}</pre>
            <span className="muted">{new Date(card.createdAt).toLocaleString("pt-BR")}</span>
          </article>
        ))}
        {channelCards.length === 0 && <p className="muted">Nenhum card neste canal ainda. Compartilhe a partir de Radar, RFQ, Translator ou Dicas da tela.</p>}
      </section>

      <h2>Mensagens em {channel}</h2>
      <section>
        {channelMessages.map((message) => (
          <article className="msg" key={message.id}>
            <div><span className="who">{message.author} (DEMO)</span>{" "}
              <span className="when">{new Date(message.createdAt).toLocaleString("pt-BR")}</span></div>
            <div>{message.text}</div>
          </article>
        ))}
        {channelMessages.length === 0 && <p className="muted">Sem mensagens neste canal ainda.</p>}
      </section>
    </main>
  );
}
