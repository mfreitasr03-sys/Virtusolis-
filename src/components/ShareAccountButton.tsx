"use client";

import { useRef, useState } from "react";
import { compartilharCard } from "./apiItens";
import { createSubmitGuard } from "./submitGuard";
import type { AccountCardFields } from "../domain/radarCard";

/**
 * Botão do detalhe da conta: recebe só os campos fechados do card, grava
 * no banco e confirma apenas depois da resposta do servidor. A chave por
 * conta no pai apaga a confirmação ao trocar de conta.
 */
export function ShareAccountButton({ campos }: { campos: AccountCardFields }) {
  const submitGuard = useRef(createSubmitGuard());
  const tentativa = useRef({ chave: crypto.randomUUID() });
  const [notice, setNotice] = useState("");

  async function share() {
    if (!submitGuard.current.tryAcquire()) return;
    try {
      const resultado = await compartilharCard(
        tentativa.current,
        "radar",
        "#bd-operadoras",
        { ...campos },
      );
      setNotice(resultado.aviso);
    } finally {
      submitGuard.current.release();
    }
  }

  return (
    <>
      <button type="button" className="btn" onClick={() => void share()}>
        Compartilhar em #bd-operadoras
      </button>
      {notice && <span className="muted">{notice}</span>}
    </>
  );
}
