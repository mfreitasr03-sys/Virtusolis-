"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { CHANNELS } from "../../src/domain/workspace";
import { AvisoLista } from "../../src/components/AvisoLista";
import {
  AVISO_API_FORA,
  pedirApi,
  quando,
  type ListaWorkspace,
  type WorkspaceBanco,
} from "../../src/components/apiItens";
import { createSubmitGuard } from "../../src/components/submitGuard";

interface PaginaCanal {
  itens: WorkspaceBanco[];
  apagados: WorkspaceBanco[];
  temMais: boolean;
  proximoCursor: number | null;
  estado: "carregando" | "ok" | "erro";
}

export default function WorkspacePage() {
  const [channel, setChannel] = useState<string>(CHANNELS[0]);
  const [rascunhos, setRascunhos] = useState<Record<string, string>>({});
  const [notice, setNotice] = useState("");
  const [avisoLista, setAvisoLista] = useState("");
  const [paginas, setPaginas] = useState<Record<string, PaginaCanal>>({});
  const [permissoes, setPermissoes] = useState<ListaWorkspace["permissoes"] | null>(null);
  const [euId, setEuId] = useState("");
  const [confirmandoApagar, setConfirmandoApagar] = useState<string | null>(null);
  const [carregandoAntigas, setCarregandoAntigas] = useState(false);
  const submitGuard = useRef(createSubmitGuard());
  const tentativas = useRef<Record<string, { chave: string }>>({});
  const canalRef = useRef(channel);

  const text = rascunhos[channel] ?? "";
  const pagina = paginas[channel];
  const itens = pagina?.itens ?? [];
  const apagados = pagina?.apagados ?? [];

  // Buscar não mexe na tela; aplicar é que grava o resultado no estado.
  const aplicarBusca = useCallback(
    (canal: string, resultado: { status: number; corpo: ListaWorkspace } | null, avisarFalha: boolean) => {
      if (!resultado || resultado.status !== 200) {
        setPaginas((atuais) => ({
          ...atuais,
          [canal]: {
            itens: atuais[canal]?.itens ?? [],
            apagados: atuais[canal]?.apagados ?? [],
            temMais: atuais[canal]?.temMais ?? false,
            proximoCursor: atuais[canal]?.proximoCursor ?? null,
            estado: atuais[canal]?.estado === "ok" ? "ok" : "erro",
          },
        }));
        if (avisarFalha) setNotice(resultado?.corpo.erro ?? AVISO_API_FORA);
        return false;
      }
      const { corpo } = resultado;
      setPermissoes(corpo.permissoes);
      setEuId(corpo.euId);
      setPaginas((atuais) => ({
        ...atuais,
        [canal]: {
          // Servidor manda do mais novo ao mais antigo; a tela lê em ordem.
          itens: [...corpo.itens].reverse(),
          apagados: corpo.apagados ?? [],
          temMais: corpo.temMais,
          proximoCursor: corpo.proximoCursor,
          estado: "ok",
        },
      }));
      return true;
    },
    [],
  );

  const buscar = useCallback(async (canal: string) => {
    try {
      return await pedirApi<ListaWorkspace>(
        `/api/workspace?canal=${encodeURIComponent(canal)}`,
      );
    } catch {
      return null;
    }
  }, []);

  const carregar = useCallback(
    async (canal: string, avisarFalha = false) =>
      aplicarBusca(canal, await buscar(canal), avisarFalha),
    [aplicarBusca, buscar],
  );

  useEffect(() => {
    canalRef.current = channel;
    void buscar(channel).then((resultado) => aplicarBusca(channel, resultado, true));
    const aoVoltar = () => {
      if (document.visibilityState === "visible") {
        const canal = canalRef.current;
        void buscar(canal).then((resultado) => aplicarBusca(canal, resultado, false));
      }
    };
    document.addEventListener("visibilitychange", aoVoltar);
    window.addEventListener("focus", aoVoltar);
    return () => {
      document.removeEventListener("visibilitychange", aoVoltar);
      window.removeEventListener("focus", aoVoltar);
    };
  }, [channel, aplicarBusca, buscar]);

  async function carregarAntigas() {
    const cursor = pagina?.proximoCursor;
    if (!cursor || carregandoAntigas) return;
    const canal = channel;
    setCarregandoAntigas(true);
    try {
      const { status, corpo } = await pedirApi<ListaWorkspace>(
        `/api/workspace?canal=${encodeURIComponent(canal)}&antes=${cursor}`,
      );
      if (status !== 200) {
        setAvisoLista(corpo.erro ?? AVISO_API_FORA);
        return;
      }
      setPaginas((atuais) => {
        const atual = atuais[canal];
        if (!atual) return atuais;
        const conhecidos = new Set(atual.itens.map((item) => item.id));
        const antigas = [...corpo.itens].reverse().filter((item) => !conhecidos.has(item.id));
        return {
          ...atuais,
          [canal]: {
            ...atual,
            itens: [...antigas, ...atual.itens],
            temMais: corpo.temMais,
            proximoCursor: corpo.proximoCursor,
          },
        };
      });
    } catch {
      setAvisoLista(AVISO_API_FORA);
    } finally {
      setCarregandoAntigas(false);
    }
  }

  async function send() {
    const destino = channel;
    const enviado = text;
    if (!enviado.trim()) return;
    if (Array.from(enviado).length > 5_000) {
      setNotice(
        "Mensagem longa demais: o limite é 5000 caracteres e nada foi cortado nem enviado. Encurte a mensagem e tente de novo.",
      );
      return;
    }
    if (!submitGuard.current.tryAcquire()) return;
    tentativas.current[destino] ??= { chave: crypto.randomUUID() };
    const tentativa = tentativas.current[destino];
    try {
      const { status, corpo } = await pedirApi<{ item: WorkspaceBanco }>("/api/workspace", "POST", {
        chaveEnvio: tentativa.chave,
        canal: destino,
        tipo: "mensagem",
        texto: enviado,
      });
      if (status === 200 || status === 201) {
        tentativa.chave = crypto.randomUUID();
        setRascunhos((atuais) =>
          atuais[destino] === enviado ? { ...atuais, [destino]: "" } : atuais,
        );
        setNotice(`Mensagem gravada em ${destino}.`);
        void carregar(destino);
        return;
      }
      if (corpo.repetidoDiferente || corpo.apagado) {
        // Primeiro envio já está no canal; o texto novo fica para decidir.
        tentativa.chave = crypto.randomUUID();
        void carregar(destino);
      }
      setNotice(corpo.erro ?? AVISO_API_FORA);
    } catch {
      setNotice(AVISO_API_FORA);
    } finally {
      submitGuard.current.release();
    }
  }

  async function apagar(item: WorkspaceBanco) {
    setConfirmandoApagar(null);
    try {
      const { status, corpo } = await pedirApi(`/api/workspace/${item.id}`, "DELETE", {
        versao: item.versao,
      });
      setAvisoLista(
        status === 200
          ? `${item.tipo === "card" ? "Card" : "Mensagem"} apagado em ${item.canal}. Administrador ou diretora pode recuperar na área de apagados.`
          : (corpo.erro ?? AVISO_API_FORA),
      );
    } catch {
      setAvisoLista(AVISO_API_FORA);
    }
    void carregar(channel);
  }

  async function recuperar(item: WorkspaceBanco) {
    try {
      const { status, corpo } = await pedirApi(`/api/workspace/${item.id}/restaurar`, "POST", {});
      setAvisoLista(
        status === 200
          ? `${item.tipo === "card" ? "Card" : "Mensagem"} recuperado em ${item.canal}.`
          : (corpo.erro ?? AVISO_API_FORA),
      );
    } catch {
      setAvisoLista(AVISO_API_FORA);
    }
    void carregar(channel);
  }

  const podeApagar = (item: WorkspaceBanco) =>
    permissoes?.apagar === "tudo" ||
    (permissoes?.apagar === "proprio" && item.criadoPorId === euId);

  function botoesApagar(item: WorkspaceBanco) {
    if (!podeApagar(item)) return null;
    if (confirmandoApagar !== item.id) {
      return (
        <button type="button" className="btn" onClick={() => setConfirmandoApagar(item.id)}>
          Apagar
        </button>
      );
    }
    return (
      <>
        <span>Apagar para toda a equipe?</span>
        <button type="button" className="btn" onClick={() => void apagar(item)}>
          Confirmar apagar
        </button>
        <button type="button" className="btn" onClick={() => setConfirmandoApagar(null)}>
          Cancelar
        </button>
      </>
    );
  }

  return (
    <main>
      <header className="top">
        <h1>Work<span>space</span></h1>
        <p>Canais compartilhados com a equipe · autor é a pessoa conectada · nada sai do sistema</p>
      </header>

      <div className="nav" role="group" aria-label="Canais">
        {CHANNELS.map((c) => (
          <button
            key={c}
            type="button"
            className={channel === c ? "btn primary" : "btn"}
            aria-pressed={channel === c}
            onClick={() => {
              setChannel(c);
              setConfirmandoApagar(null);
            }}
          >
            {c}
          </button>
        ))}
      </div>

      <form className="stack" onSubmit={(e) => e.preventDefault()}>
        <label>
          Mensagem em {channel}
          <textarea
            value={text}
            onChange={(e) => setRascunhos((atuais) => ({ ...atuais, [channel]: e.target.value }))}
          />
        </label>
        <div className="row-actions">
          <button type="button" className="btn primary" onClick={() => void send()}>
            Enviar no canal
          </button>
          <button type="button" className="btn" onClick={() => void carregar(channel, true)}>
            Atualizar
          </button>
        </div>
        {notice && <p className="warn">{notice}</p>}
      </form>

      <h2>Histórico em {channel}</h2>
      {pagina?.temMais && (
        <div className="row-actions">
          <button type="button" className="btn" onClick={() => void carregarAntigas()}>
            {carregandoAntigas ? "Carregando…" : "Carregar mensagens anteriores"}
          </button>
        </div>
      )}
      <section>
        {itens.map((item) =>
          item.tipo === "card" ? (
            <article className="card" key={item.id}>
              <strong>{item.titulo}</strong>
              <pre className="draft">{item.texto}</pre>
              <span className="muted">
                compartilhado por {item.criadoPorNome} em {quando(item.criadoEm)}
              </span>
              <div className="row-actions">{botoesApagar(item)}</div>
            </article>
          ) : (
            <article className="msg" key={item.id}>
              <div>
                <span className="who">{item.criadoPorNome}</span>{" "}
                <span className="when">{quando(item.criadoEm)}</span>
              </div>
              <div style={{ whiteSpace: "pre-wrap" }}>{item.texto}</div>
              <div className="row-actions">{botoesApagar(item)}</div>
            </article>
          ),
        )}
        {(!pagina || pagina.estado === "carregando") && (
          <p className="muted">Carregando o canal…</p>
        )}
        {pagina?.estado === "erro" && (
          <p className="muted">
            Não foi possível carregar o canal. Confira a conexão e toque em Atualizar.
          </p>
        )}
        {pagina?.estado === "ok" && itens.length === 0 && (
          <p className="muted">
            Nenhuma mensagem ou card neste canal ainda. Compartilhe a partir de Radar, RFQ,
            Translator ou Dicas da tela.
          </p>
        )}
      </section>

      <AvisoLista texto={avisoLista} onFechar={() => setAvisoLista("")} />
      {permissoes?.restaurar && apagados.length > 0 && (
        <>
          <h2>Apagados em {channel}</h2>
          <section className="account-list">
            {apagados.map((item) => (
              <article className="card" key={item.id}>
                <strong>{item.tipo === "card" ? item.titulo : "Mensagem"}</strong>
                <pre className="draft">{item.texto}</pre>
                <span className="muted">
                  criado por {item.criadoPorNome} · apagado por {item.apagadoPorNome ?? "equipe"}
                  {item.apagadoEm ? ` em ${quando(item.apagadoEm)}` : ""}
                </span>
                <div className="row-actions">
                  <button type="button" className="btn" onClick={() => void recuperar(item)}>
                    Recuperar
                  </button>
                </div>
              </article>
            ))}
          </section>
        </>
      )}
    </main>
  );
}
