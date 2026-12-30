"use client";

import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { CHANNELS, dicasDaTela, telaDasDicas } from "../domain/workspace";
import { compartilharCard } from "./apiItens";
import { createSubmitGuard } from "./submitGuard";

export function Copilot() {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const [channel, setChannel] = useState<string>(CHANNELS[0]);
  const [notice, setNotice] = useState("");
  const [restrito, setRestrito] = useState(true);

  useEffect(() => {
    fetch("/api/eu", { cache: "no-store" })
      .then(async (resposta) => {
        if (!resposta.ok) return;
        const eu = (await resposta.json()) as { pessoa?: { papel?: string } };
        setRestrito(eu.pessoa?.papel === "procurement");
      })
      .catch(() => {});
  }, []);
  const submitGuard = useRef(createSubmitGuard());
  const tentativa = useRef({ chave: crypto.randomUUID() });

  const [lastPathname, setLastPathname] = useState(pathname);
  if (pathname !== lastPathname) {
    setLastPathname(pathname);
    setNotice("");
  }
  const tela = telaDasDicas(pathname);
  const suggestions = dicasDaTela(tela);

  async function share() {
    if (!submitGuard.current.tryAcquire()) return;
    // Canal e dicas ficam fixos no clique: trocar depois não muda o destino.
    const destino = channel;
    try {
      const resultado = await compartilharCard(tentativa.current, "dicas", destino, {
        tela,
        dicas: suggestions.map((dica) => dica.id),
      });
      setNotice(resultado.aviso);
    } finally {
      submitGuard.current.release();
    }
  }

  return (
    <aside className="copilot">
      <button type="button" className="btn" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
        Dicas da tela (assistivo) {open ? "▾" : "▸"}
      </button>
      {open && (
        <div className="card copilot-panel">
          <ul>
            {suggestions.map((suggestion) => (
              <li key={suggestion.id}>{suggestion.texto}</li>
            ))}
          </ul>
          {!restrito && (
            <>
          <label>
            Compartilhar sugestões em
            <select
              value={channel}
              onChange={(e) => {
                setChannel(e.target.value);
                setNotice("");
              }}
            >
              {CHANNELS.map((c) => (
                <option key={c} value={c}>{c}</option>
              ))}
            </select>
          </label>
          <button type="button" className="btn" onClick={() => void share()}>
            Compartilhar no Workspace
          </button>
            </>
          )}
          {notice && <p className="ok">{notice}</p>}
        </div>
      )}
    </aside>
  );
}
