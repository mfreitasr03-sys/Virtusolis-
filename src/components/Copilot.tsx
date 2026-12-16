"use client";

import { usePathname } from "next/navigation";
import { useState } from "react";
import { featuredRfqSuggestion } from "../domain/featuredRfq";
import { CHANNELS, shareToWorkspace } from "./localStore";

const SUGGESTIONS: Record<string, string[]> = {
  "/": [
    "Comece pelas contas A sem portal identificado: confirmar canal de compra é a próxima ação de lista.",
  ],
  "/radar": [
    "Filtre por prioridade A e maior aderência para montar a primeira onda.",
    "Contato comprador executa a compra; especificador aprova tecnicamente. Leia os dois papéis nesta ordem. Lista não é autorização de contato: ninguém é abordado sem palavra de Marlon.",
  ],
  "/rfq": [
    "Cole a RFQ que você caçou: a classificação é assistiva e não afirma preço nem prazo.",
    "Exclusiva Frictape não entra aqui: ela chega inbound e vive no Pipeline.",
  ],
  "/tradutor": [
    "A minuta para a fábrica nunca leva estratégia de margem.",
    "Campo vazio vira [a confirmar]: melhor lacuna explícita que chute.",
  ],
  "/pipeline": [
    "Forecast ponderado só conta oportunidade com valor informado.",
    "Single-source Frictape fica aqui, com defesa de margem e lead time.",
  ],
  "/conhecimento": [
    "Especificação fina depende de manual oficial: a resposta assistiva sinaliza a lacuna.",
  ],
  "/workspace": [
    "Cards compartilhados dos módulos caem nos canais; nada é enviado para fora do sistema.",
  ],
};

export function Copilot() {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const [channel, setChannel] = useState<string>(CHANNELS[0]);
  const [sharedChannel, setSharedChannel] = useState<string | null>(null);
  const [shareFailed, setShareFailed] = useState(false);

  const [lastPathname, setLastPathname] = useState(pathname);
  if (pathname !== lastPathname) {
    setLastPathname(pathname);
    setSharedChannel(null);
    setShareFailed(false);
  }
  const featuredSuggestion = featuredRfqSuggestion(new Date());
  const suggestions =
    pathname === "/" && featuredSuggestion
      ? [...SUGGESTIONS["/"], featuredSuggestion]
      : (SUGGESTIONS[pathname] ?? SUGGESTIONS["/"]);

  return (
    <aside className="copilot">
      <button type="button" className="btn" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
        AI Copilot (assistivo/DEMO) {open ? "▾" : "▸"}
      </button>
      {open && (
        <div className="card copilot-panel">
          <ul>
            {suggestions.map((suggestion) => (
              <li key={suggestion}>{suggestion}</li>
            ))}
          </ul>
          <label>
            Compartilhar sugestões em
            <select
              value={channel}
              onChange={(e) => {
                setChannel(e.target.value);
                setSharedChannel(null);
                setShareFailed(false);
              }}
            >
              {CHANNELS.map((c) => (
                <option key={c} value={c}>{c}</option>
              ))}
            </select>
          </label>
          <button
            type="button"
            className="btn"
            onClick={() => {
              const shared = shareToWorkspace(channel, "Sugestões do Copilot", suggestions.join("\n"));
              setSharedChannel(shared ? channel : null);
              setShareFailed(!shared);
            }}
          >
            Compartilhar no Workspace
          </button>
          {sharedChannel && <p className="ok">Compartilhado em {sharedChannel}.</p>}
          {shareFailed && <p className="warn">Não foi possível gravar neste navegador. Nada foi compartilhado.</p>}
        </div>
      )}
    </aside>
  );
}
