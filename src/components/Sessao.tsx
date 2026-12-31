"use client";

import { useEffect, useState, type ReactNode } from "react";
import { usePathname, useRouter } from "next/navigation";
import { Nav, type PermissoesCasca } from "./Nav";

interface Eu {
  estado: string;
  aviso?: string;
  email?: string;
  pessoa?: {
    nome: string;
    papel: string;
    permissoes?: PermissoesCasca;
  };
}

const ROTULO_PAPEL: Record<string, string> = {
  administrador: "Administrador",
  diretora: "Diretora",
  comercial: "Comercial",
  procurement: "Procurement",
  processos: "Processos",
  estagiaria: "Estagiária",
};

/**
 * Quem está conectado, segundo o servidor. Sem cadastro ou desativada, a
 * pessoa vê só o aviso. Se a API estiver fora do ar (ou sem configuração),
 * avisa e mantém as telas; RFQ, Pipeline e Workspace avisam e não gravam no
 * navegador como alternativa.
 */
const TELAS_PROCUREMENT = ["/cotacoes", "/workspace", "/conhecimento"];
const INICIAL_PROCUREMENT = `/workspace?canal=${encodeURIComponent("#cotacoes-rfq")}`;

export function Sessao({ children }: { children: ReactNode }) {
  const [eu, setEu] = useState<Eu | null>(null);
  const pathname = usePathname();
  const router = useRouter();
  const restrito = eu?.estado === "ok" && eu.pessoa?.papel === "procurement";
  const telaNegada = restrito && !TELAS_PROCUREMENT.includes(pathname);

  useEffect(() => {
    if (telaNegada) router.replace(INICIAL_PROCUREMENT);
  }, [telaNegada, router]);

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
      <main className="aviso-shell">
        <p className="muted">Conferindo acesso…</p>
      </main>
    );
  }

  if (pathname === "/entrar") return <>{children}</>;
  if (eu.estado === "sem-identidade" && pathname !== "/entrar") {
    return (
      <main className="aviso-shell">
        <h1>Virtusolis AI Hub</h1>
        <p><a href="/entrar">Entrar ou criar cadastro</a></p>
      </main>
    );
  }
  if (eu.estado === "sem-cadastro" || eu.estado === "desativada" || eu.estado === "aguardando-aprovacao") {
    return (
      <main className="aviso-shell">
        <h1>Virtusolis AI Hub</h1>
        <p className="warn">{eu.aviso}</p>
        {eu.email && <p className="muted">Login: {eu.email}</p>}
      </main>
    );
  }

  const papel = eu.pessoa ? (ROTULO_PAPEL[eu.pessoa.papel] ?? eu.pessoa.papel) : undefined;

  return (
    <div className="app-shell">
      <Nav nome={eu.pessoa?.nome} papel={papel} papelCodigo={eu.pessoa?.papel} permissoes={eu.pessoa?.permissoes} />
      <div className="app-content">
        <header className="sessao-barra">
          <span className="sessao-sistema">
            <strong aria-hidden="true">V</strong> <span>Virtusolis AI Hub</span>
          </span>
          {eu.estado === "ok" && eu.pessoa ? (
            <span className="sessao-usuario">
              Conectado: <strong>{eu.pessoa.nome}</strong> ({papel}){" "}
              <button type="button" onClick={() => {
                void fetch("/api/auth/sair", { method: "POST", headers: { "content-type": "application/json" }, body: "{}" })
                  .finally(() => { window.location.href = "/entrar"; });
              }}>Sair</button>
            </span>
          ) : (
            <span className="warn">{eu.aviso}</span>
          )}
        </header>
        {telaNegada ? (
          <main className="aviso-shell">
            <p className="warn">Seu papel não acessa esta tela. Levando você para o Workspace…</p>
          </main>
        ) : (
          children
        )}
      </div>
    </div>
  );
}
