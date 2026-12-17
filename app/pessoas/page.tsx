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

interface Edicao {
  nome: string;
  email: string;
  papel: string;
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
  const [edicoes, setEdicoes] = useState<Record<string, Edicao>>({});
  const [negado, setNegado] = useState(false);
  const [aviso, setAviso] = useState("");
  const [nome, setNome] = useState("");
  const [email, setEmail] = useState("");
  const [papel, setPapel] = useState("comercial");
  const trava = useRef(createSubmitGuard());

  // Recarregar sempre volta a mostrar o que está no servidor, inclusive
  // depois de uma alteração recusada.
  const aplicarServidor = useCallback((lista: Pessoa[]) => {
    setPessoas(lista);
    setEdicoes(
      Object.fromEntries(
        lista.map((pessoa) => [
          pessoa.id,
          { nome: pessoa.nome, email: pessoa.email, papel: pessoa.papel },
        ]),
      ),
    );
    setNegado(false);
  }, []);

  const carregar = useCallback(async () => {
    try {
      const dados = (await pedir("/api/pessoas", "GET")) as { pessoas: Pessoa[] };
      aplicarServidor(dados.pessoas);
    } catch (problema) {
      setAviso(problema instanceof Error ? problema.message : "Não foi possível carregar.");
      setPessoas([]);
      setNegado(true);
    }
  }, [aplicarServidor]);

  useEffect(() => {
    let ativo = true;
    pedir("/api/pessoas", "GET")
      .then((dados) => {
        if (ativo) aplicarServidor((dados as { pessoas: Pessoa[] }).pessoas);
      })
      .catch((problema: unknown) => {
        if (!ativo) return;
        setAviso(problema instanceof Error ? problema.message : "Não foi possível carregar.");
        setPessoas([]);
        setNegado(true);
      });
    return () => {
      ativo = false;
    };
  }, [aplicarServidor]);

  async function cadastrar() {
    if (!trava.current.tryAcquire()) return;
    setAviso("");
    try {
      await pedir("/api/pessoas", "POST", { nome, email, papel });
      setNome("");
      setEmail("");
      await carregar();
      setAviso("Pessoa cadastrada.");
    } catch (problema) {
      setAviso(problema instanceof Error ? problema.message : "Não foi possível cadastrar.");
    } finally {
      trava.current.release();
    }
  }

  // Envia só o que mudou: uma aba antiga não regrava campo que outra
  // pessoa já alterou no servidor.
  async function alterar(pessoa: Pessoa, mudanca: Partial<Pessoa>) {
    if (!trava.current.tryAcquire()) return;
    setAviso("");
    try {
      await pedir(`/api/pessoas/${pessoa.id}`, "PATCH", mudanca);
      await carregar();
      setAviso("Alteração salva.");
    } catch (problema) {
      await carregar();
      setAviso(problema instanceof Error ? problema.message : "Não foi possível alterar.");
    } finally {
      trava.current.release();
    }
  }

  function salvar(pessoa: Pessoa) {
    const edicao = edicoes[pessoa.id];
    if (!edicao) return;
    const mudanca: Partial<Pessoa> = {};
    if (edicao.nome !== pessoa.nome) mudanca.nome = edicao.nome;
    if (edicao.email !== pessoa.email) mudanca.email = edicao.email;
    if (edicao.papel !== pessoa.papel) mudanca.papel = edicao.papel;
    if (Object.keys(mudanca).length === 0) {
      setAviso("Nada mudou.");
      return;
    }
    void alterar(pessoa, mudanca);
  }

  function editar(id: string, campo: keyof Edicao, valor: string) {
    setEdicoes((atuais) => ({ ...atuais, [id]: { ...atuais[id], [campo]: valor } }));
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

      {negado || pessoas === null ? (
        pessoas === null && !negado ? <p className="muted">Carregando…</p> : null
      ) : (
        <>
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
          {pessoas.length === 0 ? (
            <p className="muted">Nenhuma pessoa carregada.</p>
          ) : (
            <div className="stack">
              {pessoas.map((pessoa) => {
                const edicao = edicoes[pessoa.id] ?? {
                  nome: pessoa.nome,
                  email: pessoa.email,
                  papel: pessoa.papel,
                };
                return (
                  <article className="card stack" key={pessoa.id}>
                    <strong>
                      {pessoa.nome} {pessoa.ativo ? "" : "(desativada)"}
                    </strong>
                    <label>
                      Nome de {pessoa.email}
                      <input
                        value={edicao.nome}
                        onChange={(evento) => editar(pessoa.id, "nome", evento.target.value)}
                      />
                    </label>
                    <label>
                      E-mail de {pessoa.nome}
                      <input
                        type="email"
                        value={edicao.email}
                        onChange={(evento) => editar(pessoa.id, "email", evento.target.value)}
                      />
                    </label>
                    <label>
                      Papel de {pessoa.nome}
                      <select
                        value={edicao.papel}
                        onChange={(evento) => editar(pessoa.id, "papel", evento.target.value)}
                      >
                        {PAPEIS.map((opcao) => (
                          <option key={opcao.valor} value={opcao.valor}>
                            {opcao.rotulo}
                          </option>
                        ))}
                      </select>
                    </label>
                    <div className="row-actions">
                      <button className="btn" type="button" onClick={() => salvar(pessoa)}>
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
                );
              })}
            </div>
          )}
        </>
      )}
    </main>
  );
}
