"use client";

import { useRef, useState } from "react";
import { compartilharCard } from "./apiItens";
import { createSubmitGuard } from "./submitGuard";

/**
 * Botão do detalhe da conta: manda só o identificador da conta; o
 * servidor monta o card com o dado atual do banco e recusa conta
 * inativa ou inexistente. Confirma apenas depois da resposta do
 * servidor. A chave por conta no pai apaga a confirmação ao trocar.
 */
export function ShareAccountButton({ contaId }: { contaId: string }) {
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
        { contaId },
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
