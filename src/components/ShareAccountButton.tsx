"use client";

import { useRef, useState } from "react";
import { shareToWorkspace } from "./localStore";
import { createSubmitGuard } from "./submitGuard";

/**
 * Botão do detalhe da conta: recebe só os dados do card e confirma apenas
 * se gravou de verdade. A chave por conta no pai apaga a confirmação ao
 * trocar de conta.
 */
export function ShareAccountButton({ title, body }: { title: string; body: string }) {
  const submitGuard = useRef(createSubmitGuard());
  const [notice, setNotice] = useState("");

  function share() {
    if (!submitGuard.current.tryAcquire()) return;
    try {
      const shared = shareToWorkspace("#bd-operadoras", title, body);
      setNotice(
        shared
          ? "Compartilhado em #bd-operadoras."
          : "Não foi possível gravar neste navegador. Nada foi compartilhado.",
      );
    } finally {
      window.setTimeout(() => submitGuard.current.release(), 300);
    }
  }

  return (
    <>
      <button type="button" className="btn" onClick={share}>
        Compartilhar em #bd-operadoras
      </button>
      {notice && <span className="muted">{notice}</span>}
    </>
  );
}
