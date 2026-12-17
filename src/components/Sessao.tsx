"use client";

import Link from "next/link";
import { useEffect, useState, type ReactNode } from "react";

interface Eu {
  estado: string;
  aviso?: string;
  email?: string;
  pessoa?: { nome: string; email: string; papel: string };
}

const ROTULO_PAPEL: Record<string, string> = {
  administrador: "administrador",
  diretora: "diretora",
  comercial: "comercial",
  procurement: "procurement",
  processos: "processos",
  estagiaria: "estagiária",
};

/**
 * Quem está conectado, segundo o servidor. Sem cadastro ou desativada, a
 * pessoa vê só o aviso. Se a API estiver fora do ar (ou sem configuração),
 * avisa e mantém as telas; RFQ, Pipeline e Workspace avisam e não gravam no
 * navegador como alternativa.
 */
export function Sessao({ children }: { children: ReactNode }) {
  const [eu, setEu] = useState<Eu | null>(null);

  useEffect(() => {
    const controle = new AbortController();
    const prazo = setTimeout(() => controle.abort(), 5000);
    fetch("/api/eu", { cache: "no-store", signal: controle.signal })
      .then(async (resposta) => {
        if (!resposta.ok) throw new Error("api");
        setEu((await resposta.json()) as Eu);
      })
      .catch(() => {
        setEu({
          estado: "api-fora",
          aviso:
            "Não foi possível confirmar quem está conectado (API fora do ar). RFQs, Pipeline e Workspace não gravam neste navegador como alternativa.",
        });
      })
      .finally(() => clearTimeout(prazo));
    return () => {
      clearTimeout(prazo);
      controle.abort();
    };
  }, []);

  if (!eu) {
    return (
      <main>
        <p className="muted">Conferindo acesso…</p>
      </main>
    );
  }

  if (eu.estado === "sem-cadastro" || eu.estado === "desativada") {
    return (
      <main>
        <h1>Virtusolis AI Hub</h1>
        <p className="warn">{eu.aviso}</p>
        {eu.email && <p className="muted">Login: {eu.email}</p>}
      </main>
    );
  }

  return (
    <>
      <div className="sessao-barra">
        {eu.estado === "ok" && eu.pessoa ? (
          <>
            <span>
              Conectado: <strong>{eu.pessoa.nome}</strong> (
              {ROTULO_PAPEL[eu.pessoa.papel] ?? eu.pessoa.papel})
            </span>
            {eu.pessoa.papel === "administrador" && (
              <Link className="nav-link" href="/pessoas">
                Pessoas e papéis
              </Link>
            )}
          </>
        ) : (
          <span className="warn">{eu.aviso}</span>
        )}
      </div>
      {children}
    </>
  );
}
