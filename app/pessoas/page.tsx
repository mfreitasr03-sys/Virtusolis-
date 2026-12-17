"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { createSubmitGuard } from "../../src/components/submitGuard";

interface Pessoa {
  id: string;
  email: string;
  nome: string;
  papel: string;
  ativo: boolean;
}

const PAPEIS = [
  { valor: "administrador", rotulo: "Administrador" },
  { valor: "diretora", rotulo: "Diretora" },
  { valor: "comercial", rotulo: "Comercial" },
  { valor: "procurement", rotulo: "Procurement" },
  { valor: "processos", rotulo: "Processos" },
  { valor: "estagiaria", rotulo: "Estagiária" },
];

async function pedir(url: string, metodo: string, corpo?: unknown): Promise<unknown> {
  const resposta = await fetch(url, {
    method: metodo,
    cache: "no-store",
    headers: corpo ? { "content-type": "application/json" } : undefined,
    body: corpo ? JSON.stringify(corpo) : undefined,
  });
  const dados = (await resposta.json().catch(() => ({}))) as { erro?: string };
  if (!resposta.ok) throw new Error(dados.erro ?? "Não foi possível concluir. Nada foi alterado.");
  return dados;
}

/** Tela simples do administrador: cadastrar, trocar papel e desativar. */
export default function PessoasPage() {
  const [pessoas, setPessoas] = useState<Pessoa[] | null>(null);
  const [aviso, setAviso] = useState("");
  const [nome, setNome] = useState("");
  const [email, setEmail] = useState("");
  const [papel, setPapel] = useState("comercial");
  const trava = useRef(createSubmitGuard());

  const carregar = useCallback(async () => {
    try {
      const dados = (await pedir("/api/pessoas", "GET")) as { pessoas: Pessoa[] };
      setPessoas(dados.pessoas);
    } catch (problema) {
      setAviso(problema instanceof Error ? problema.message : "Não foi possível carregar.");
      setPessoas([]);
    }
  }, []);

  useEffect(() => {
    let ativo = true;
    pedir("/api/pessoas", "GET")
      .then((dados) => {
        if (ativo) setPessoas((dados as { pessoas: Pessoa[] }).pessoas);
      })
      .catch((problema: unknown) => {
        if (!ativo) return;
        setAviso(problema instanceof Error ? problema.message : "Não foi possível carregar.");
        setPessoas([]);
      });
    return () => {
      ativo = false;
    };
  }, []);

  async function cadastrar() {
    if (!trava.current.tryAcquire()) return;
    setAviso("");
    try {
      await pedir("/api/pessoas", "POST", { nome, email, papel });
      setNome("");
      setEmail("");
      setAviso("Pessoa cadastrada.");
      await carregar();
    } catch (problema) {
      setAviso(problema instanceof Error ? problema.message : "Não foi possível cadastrar.");
    } finally {
      trava.current.release();
    }
  }

  async function alterar(pessoa: Pessoa, mudanca: Partial<Pessoa>) {
    if (!trava.current.tryAcquire()) return;
    setAviso("");
    try {
      await pedir(`/api/pessoas/${pessoa.id}`, "PATCH", {
        nome: mudanca.nome ?? pessoa.nome,
        email: mudanca.email ?? pessoa.email,
        papel: mudanca.papel ?? pessoa.papel,
        ativo: mudanca.ativo ?? pessoa.ativo,
      });
      setAviso("Alteração salva.");
      await carregar();
    } catch (problema) {
      setAviso(problema instanceof Error ? problema.message : "Não foi possível alterar.");
      await carregar();
    } finally {
      trava.current.release();
    }
  }

  return (
    <main>
      <header className="top">
        <h1>
          Pessoas <span>e papéis</span>
        </h1>
        <p>Só o administrador vê esta tela. Desativar corta o acesso na próxima ação da pessoa.</p>
      </header>

      {aviso && <p className="warn">{aviso}</p>}

      <h2>Cadastrar pessoa</h2>
      <form
        className="stack"
        onSubmit={(evento) => {
          evento.preventDefault();
          void cadastrar();
        }}
      >
        <label>
          Nome
          <input value={nome} onChange={(evento) => setNome(evento.target.value)} />
        </label>
        <label>
          E-mail do login
          <input
            type="email"
            value={email}
            onChange={(evento) => setEmail(evento.target.value)}
          />
        </label>
        <label>
          Papel
          <select value={papel} onChange={(evento) => setPapel(evento.target.value)}>
            {PAPEIS.map((opcao) => (
              <option key={opcao.valor} value={opcao.valor}>
                {opcao.rotulo}
              </option>
            ))}
          </select>
        </label>
        <button className="btn primary" type="submit">
          Cadastrar
        </button>
      </form>

      <h2>Equipe cadastrada</h2>
      {pessoas === null ? (
        <p className="muted">Carregando…</p>
      ) : pessoas.length === 0 ? (
        <p className="muted">Nenhuma pessoa carregada.</p>
      ) : (
        <div className="stack">
          {pessoas.map((pessoa) => (
            <article className="card stack" key={pessoa.id}>
              <strong>
                {pessoa.nome} {pessoa.ativo ? "" : "(desativada)"}
              </strong>
              <label>
                Nome de {pessoa.email}
                <input
                  defaultValue={pessoa.nome}
                  id={`nome-${pessoa.id}`}
                />
              </label>
              <label>
                E-mail de {pessoa.nome}
                <input type="email" defaultValue={pessoa.email} id={`email-${pessoa.id}`} />
              </label>
              <label>
                Papel de {pessoa.nome}
                <select
                  defaultValue={pessoa.papel}
                  id={`papel-${pessoa.id}`}
                >
                  {PAPEIS.map((opcao) => (
                    <option key={opcao.valor} value={opcao.valor}>
                      {opcao.rotulo}
                    </option>
                  ))}
                </select>
              </label>
              <div className="row-actions">
                <button
                  className="btn"
                  type="button"
                  onClick={() => {
                    const nomeNovo = (
                      document.getElementById(`nome-${pessoa.id}`) as HTMLInputElement
                    ).value;
                    const emailNovo = (
                      document.getElementById(`email-${pessoa.id}`) as HTMLInputElement
                    ).value;
                    const papelNovo = (
                      document.getElementById(`papel-${pessoa.id}`) as HTMLSelectElement
                    ).value;
                    void alterar(pessoa, { nome: nomeNovo, email: emailNovo, papel: papelNovo });
                  }}
                >
                  Salvar {pessoa.nome}
                </button>
                <button
                  className="btn"
                  type="button"
                  onClick={() => void alterar(pessoa, { ativo: !pessoa.ativo })}
                >
                  {pessoa.ativo ? `Desativar ${pessoa.nome}` : `Reativar ${pessoa.nome}`}
                </button>
              </div>
            </article>
          ))}
        </div>
      )}
    </main>
  );
}
