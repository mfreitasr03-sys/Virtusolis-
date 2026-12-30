"use client";

import { Suspense, useCallback, useEffect, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { CANAIS_PROCUREMENT, CHANNELS } from "../../src/domain/workspace";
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
  // Menor seq do trecho que o servidor já confirmou inteiro daí para cima
  // (1 quando cobre o canal todo). Item incluído localmente nunca muda
  // este limite: só resposta do servidor muda. Null = sem trecho
  // confirmado (canal vazio ou primeira carga com falha).
  limiteConfirmado: number | null;
  temMais: boolean;
  proximoCursor: number | null;
  apagadosTemMais: boolean;
  apagadosCursor: string | null;
  estado: "carregando" | "ok" | "erro";
}

const ordenarItens = (itens: WorkspaceBanco[]) =>
  [...itens].sort((a, b) => b.seq - a.seq);
const ordenarApagados = (itens: WorkspaceBanco[]) =>
  [...itens].sort((a, b) =>
    (b.apagadoEm ?? "").localeCompare(a.apagadoEm ?? "") || b.seq - a.seq);

function WorkspaceConteudo() {
  const router = useRouter();
  const search = useSearchParams();
  const [papel, setPapel] = useState<string | null>(null);
  useEffect(() => {
    const controle = new AbortController();
    const prazo = setTimeout(() => controle.abort(), 5000);
    fetch("/api/eu", { cache: "no-store", signal: controle.signal })
      .then(async (resposta) => {
        if (!resposta.ok) throw new Error("api");
        const eu = (await resposta.json()) as { pessoa?: { papel?: string } };
        setPapel(eu.pessoa?.papel ?? "");
      })
      .catch(() => setPapel(""))
      .finally(() => clearTimeout(prazo));
    return () => {
      clearTimeout(prazo);
      controle.abort();
    };
  }, []);
  const canais = papel !== null && papel !== "procurement" && papel !== "" ? CHANNELS : CANAIS_PROCUREMENT;
  const canalInformado = search.get("canal") ?? "";
  const canalValido = (canais as readonly string[]).includes(canalInformado);
  const channel = canalValido ? canalInformado : canais[0];
  const setChannel = (canal: string) =>
    router.push(`/workspace?canal=${encodeURIComponent(canal)}`, { scroll: false });
  const [rascunhos, setRascunhos] = useState<Record<string, string>>({});
  const [notice, setNotice] = useState("");
  const [avisoLista, setAvisoLista] = useState("");
  const [paginas, setPaginas] = useState<Record<string, PaginaCanal>>({});
  const [permissoes, setPermissoes] = useState<ListaWorkspace["permissoes"] | null>(null);
  const [euId, setEuId] = useState("");
  const [autoresVinculados, setAutoresVinculados] = useState<string[]>([]);
  const [confirmandoApagar, setConfirmandoApagar] = useState<{ canal: string; id: string } | null>(null);
  const [carregandoAntigas, setCarregandoAntigas] = useState(false);
  const [carregandoApagados, setCarregandoApagados] = useState(false);
  const submitGuard = useRef(createSubmitGuard());
  const tentativas = useRef<Record<string, { chave: string }>>({});
  const canalRef = useRef(channel);
  const paginasRef = useRef(paginas);
  // Geração por canal: resposta de atualização antiga não sobrescreve a
  // nova, e "carregar anteriores" iniciado antes de uma atualização é
  // descartado ao chegar, para não abrir buraco nem trazer dado velho.
  const geracaoAtualizar = useRef<Record<string, number>>({});

  useEffect(() => {
    paginasRef.current = paginas;
  }, [paginas]);


  const text = rascunhos[channel] ?? "";
  const pagina = paginas[channel];
  const itens = pagina?.itens ?? [];
  const apagados = pagina?.apagados ?? [];

  // Buscar não mexe na tela; aplicar é que grava o resultado no estado.
  // Atualizar funde com o já carregado: novos entram, apagados saem,
  // recuperados voltam na posição e nada do histórico some.
  const aplicarBusca = useCallback(
    (
      canal: string,
      resultado: { status: number; corpo: ListaWorkspace } | null,
      avisarFalha: boolean,
      desde: number | null,
    ) => {
      if (!resultado || resultado.status !== 200) {
        setPaginas((atuais) => ({
          ...atuais,
          [canal]: {
            itens: atuais[canal]?.itens ?? [],
            apagados: atuais[canal]?.apagados ?? [],
            limiteConfirmado: atuais[canal]?.limiteConfirmado ?? null,
            temMais: atuais[canal]?.temMais ?? false,
            proximoCursor: atuais[canal]?.proximoCursor ?? null,
            apagadosTemMais: atuais[canal]?.apagadosTemMais ?? false,
            apagadosCursor: atuais[canal]?.apagadosCursor ?? null,
            estado: atuais[canal]?.estado === "ok" ? "ok" : "erro",
          },
        }));
        if (avisarFalha) setNotice(resultado?.corpo.erro ?? AVISO_API_FORA);
        return false;
      }
      const { corpo } = resultado;
      setPermissoes(corpo.permissoes);
      setEuId(corpo.euId);
      setAutoresVinculados(corpo.autoresVinculados ?? []);
      setPaginas((atuais) => {
        const atual = atuais[canal];
        // A resposta cobre o trecho todo a partir de "desde" (ou a primeira
        // página, sem "desde"): temMais e cursor dela valem como vieram.
        const temMais = corpo.temMais;
        const proximoCursor = corpo.proximoCursor;
        const recebidos = new Set(corpo.itens.map((item) => item.id));
        // Mantém só o trecho antigo já carregado, abaixo do que a resposta
        // cobre. Item que o servidor não devolveu dentro do trecho foi
        // apagado, inclusive o mais recente. Item incluído localmente não
        // precisa de proteção aqui: enviar e recuperar chamam carregar
        // logo depois, e a geração descarta a resposta antiga.
        const mantidos = (atual?.itens ?? []).filter(
          (item) => !recebidos.has(item.id) && desde !== null && item.seq < desde,
        );
        const itens = ordenarItens([...corpo.itens, ...mantidos]);
        // Limite novo só da resposta: sem mais antigos, cobre o canal todo;
        // página vazia não confirma trecho nenhum.
        const limiteConfirmado = !corpo.temMais
          ? (corpo.itens.length > 0 || desde !== null ? 1 : null)
          : desde !== null
            ? desde
            : Math.min(...corpo.itens.map((item) => item.seq));
        const ativos = new Set(itens.map((item) => item.id));
        const apagadosRecebidos = corpo.apagados ?? [];
        const recebidosIds = new Set(apagadosRecebidos.map((item) => item.id));
        // Apagado que sumiu da primeira página foi recuperado: não volta
        // pela união. Os já carregados além da página ficam.
        const limite = apagadosRecebidos[apagadosRecebidos.length - 1];
        const apagadosMantidos = (atual?.apagados ?? []).filter((item) => {
          if (recebidosIds.has(item.id) || ativos.has(item.id)) return false;
          if (!corpo.apagadosTemMais) return false;
          if (!limite) return true;
          const ordem = (item.apagadoEm ?? "").localeCompare(limite.apagadoEm ?? "");
          return ordem < 0 || (ordem === 0 && item.seq < limite.seq);
        });
        const apagados = ordenarApagados([...apagadosRecebidos, ...apagadosMantidos])
          .filter((item) => !ativos.has(item.id));
        const extrasCarregados = apagadosMantidos.length > 0;
        return {
          ...atuais,
          [canal]: {
            itens,
            apagados,
            limiteConfirmado,
            temMais,
            proximoCursor,
            apagadosTemMais: extrasCarregados
              ? (atual?.apagadosTemMais ?? false)
              : (corpo.apagadosTemMais ?? false),
            apagadosCursor: extrasCarregados
              ? (atual?.apagadosCursor ?? null)
              : (corpo.apagadosProximoCursor ?? null),
            estado: "ok",
          },
        };
      });
      return true;
    },
    [],
  );

  const carregar = useCallback(
    async (canal: string, avisarFalha = false) => {
      const geracao = (geracaoAtualizar.current[canal] ?? 0) + 1;
      geracaoAtualizar.current[canal] = geracao;
      // Sem trecho confirmado, busca a primeira página completa; com
      // trecho, pede do limite confirmado para cima.
      const desde = paginasRef.current[canal]?.limiteConfirmado ?? null;
      let resultado: { status: number; corpo: ListaWorkspace } | null;
      try {
        resultado = await pedirApi<ListaWorkspace>(
          `/api/workspace?canal=${encodeURIComponent(canal)}${desde === null ? "" : `&desde=${desde}`}`,
        );
      } catch {
        resultado = null;
      }
      if (geracaoAtualizar.current[canal] !== geracao) return false;
      return aplicarBusca(canal, resultado, avisarFalha, desde);
    },
    [aplicarBusca],
  );

  useEffect(() => {
    if (papel === null) return;
    canalRef.current = channel;
    void carregar(channel, true);
    const aoVoltar = () => {
      if (document.visibilityState === "visible") {
        void carregar(canalRef.current, false);
      }
    };
    document.addEventListener("visibilitychange", aoVoltar);
    window.addEventListener("focus", aoVoltar);
    return () => {
      document.removeEventListener("visibilitychange", aoVoltar);
      window.removeEventListener("focus", aoVoltar);
    };
  }, [channel, carregar, papel]);

  async function carregarAntigas() {
    const cursor = pagina?.proximoCursor;
    if (!cursor || carregandoAntigas) return;
    const canal = channel;
    const geracao = geracaoAtualizar.current[canal] ?? 0;
    setCarregandoAntigas(true);
    try {
      const { status, corpo } = await pedirApi<ListaWorkspace>(
        `/api/workspace?canal=${encodeURIComponent(canal)}&antes=${cursor}`,
      );
      // Atualizou no meio: esta página é de antes e pode ter buraco ou
      // item já apagado; descarta e o botão continua disponível.
      if ((geracaoAtualizar.current[canal] ?? 0) !== geracao) return;
      if (status !== 200) {
        setAvisoLista(corpo.erro ?? AVISO_API_FORA);
        return;
      }
      setPaginas((atuais) => {
        const atual = atuais[canal];
        if (!atual) return atuais;
        const conhecidos = new Set(atual.itens.map((item) => item.id));
        const antigas = corpo.itens.filter((item) => !conhecidos.has(item.id));
        return {
          ...atuais,
          [canal]: {
            ...atual,
            itens: ordenarItens([...atual.itens, ...antigas]),
            limiteConfirmado: corpo.temMais
              ? Math.min(...corpo.itens.map((item) => item.seq))
              : 1,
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

  async function carregarApagadosAntigos() {
    const cursor = pagina?.apagadosCursor;
    if (!cursor || carregandoApagados) return;
    const canal = channel;
    const geracao = geracaoAtualizar.current[canal] ?? 0;
    setCarregandoApagados(true);
    try {
      const { status, corpo } = await pedirApi<ListaWorkspace>(
        `/api/workspace?canal=${encodeURIComponent(canal)}&apagadosAntes=${encodeURIComponent(cursor)}`,
      );
      // Atualizou ou recuperou no meio: esta página é de antes e pode
      // trazer de volta item já recuperado; descarta.
      if ((geracaoAtualizar.current[canal] ?? 0) !== geracao) return;
      if (status !== 200) {
        setAvisoLista(corpo.erro ?? AVISO_API_FORA);
        return;
      }
      setPaginas((atuais) => {
        const atual = atuais[canal];
        if (!atual) return atuais;
        const conhecidos = new Set(atual.apagados.map((item) => item.id));
        const ativos = new Set(atual.itens.map((item) => item.id));
        const antigos = (corpo.apagados ?? []).filter(
          (item) => !conhecidos.has(item.id) && !ativos.has(item.id),
        );
        return {
          ...atuais,
          [canal]: {
            ...atual,
            apagados: ordenarApagados([...atual.apagados, ...antigos]),
            apagadosTemMais: corpo.apagadosTemMais ?? false,
            apagadosCursor: corpo.apagadosProximoCursor ?? null,
          },
        };
      });
    } catch {
      setAvisoLista(AVISO_API_FORA);
    } finally {
      setCarregandoApagados(false);
    }
  }

  // Ação própria reflete na hora sem trocar a lista pela primeira página;
  // a atualização seguinte funde com o servidor.
  function aplicarItemLocal(item: WorkspaceBanco, apagado: boolean) {
    setPaginas((atuais) => {
      const atual = atuais[item.canal];
      if (!atual) return atuais;
      const itens = apagado
        ? atual.itens.filter((existente) => existente.id !== item.id)
        : ordenarItens([
            item,
            ...atual.itens.filter((existente) => existente.id !== item.id),
          ]);
      const apagados = apagado
        ? ordenarApagados([
            item,
            ...atual.apagados.filter((existente) => existente.id !== item.id),
          ])
        : atual.apagados.filter((existente) => existente.id !== item.id);
      return { ...atuais, [item.canal]: { ...atual, itens, apagados } };
    });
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
        if (corpo.item) aplicarItemLocal(corpo.item, false);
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
      const { status, corpo } = await pedirApi<{ item: WorkspaceBanco }>(
        `/api/workspace/${item.id}`,
        "DELETE",
        { versao: item.versao },
      );
      if (status === 200 && corpo.item) aplicarItemLocal(corpo.item, true);
      setAvisoLista(
        status === 200
          ? `${item.tipo === "card" ? "Card apagado" : "Mensagem apagada"} em ${item.canal}. Administrador ou diretora pode recuperar na área de apagados.`
          : (corpo.erro ?? AVISO_API_FORA),
      );
    } catch {
      setAvisoLista(AVISO_API_FORA);
    }
    void carregar(channel);
  }

  async function recuperar(item: WorkspaceBanco) {
    try {
      const { status, corpo } = await pedirApi<{ item: WorkspaceBanco }>(
        `/api/workspace/${item.id}/restaurar`,
        "POST",
        {},
      );
      // Recuperado anterior ao trecho confirmado não entra na lista:
      // entraria com um buraco sem indicação entre ele e o carregado.
      const limite = paginasRef.current[item.canal]?.limiteConfirmado ?? null;
      const anteriorAoTrecho =
        status === 200 && corpo.item !== undefined &&
        (limite === null || corpo.item.seq < limite);
      if (status === 200 && corpo.item && !anteriorAoTrecho) {
        aplicarItemLocal(corpo.item, false);
      }
      if (status === 200 && anteriorAoTrecho) {
        setPaginas((atuais) => {
          const atual = atuais[item.canal];
          if (!atual) return atuais;
          return {
            ...atuais,
            [item.canal]: {
              ...atual,
              apagados: atual.apagados.filter((existente) => existente.id !== item.id),
            },
          };
        });
      }
      setAvisoLista(
        status === 200
          ? anteriorAoTrecho
            ? `${item.tipo === "card" ? "Card recuperado" : "Mensagem recuperada"} em ${item.canal}. ` +
              "É anterior ao trecho carregado e aparece ao carregar as mensagens anteriores."
            : `${item.tipo === "card" ? "Card recuperado" : "Mensagem recuperada"} em ${item.canal}.`
          : (corpo.erro ?? AVISO_API_FORA),
      );
    } catch {
      setAvisoLista(AVISO_API_FORA);
    }
    void carregar(channel);
  }

  const podeApagar = (item: WorkspaceBanco) =>
    permissoes?.apagar === "tudo" ||
    (permissoes?.apagar === "proprio" &&
      (item.criadoPorId === euId || autoresVinculados.includes(item.criadoPorId)));

  function botoesApagar(item: WorkspaceBanco) {
    if (!podeApagar(item)) return null;
    if (confirmandoApagar?.canal !== channel || confirmandoApagar.id !== item.id) {
      return (
        <button type="button" className="btn" onClick={() => setConfirmandoApagar({ canal: channel, id: item.id })}>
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
    <main className="presentation-page workspace-page">
      <header className="top">
        <h1>Work<span>space</span></h1>
        <p>Canais compartilhados com a equipe · autor é a pessoa conectada · nada sai do sistema</p>
      </header>

      {canalInformado && !canalValido && (
        <p className="warn">Canal informado não existe ou não é do seu papel; mostrando {canais[0]}.</p>
      )}
      <div className="workspace-layout">
      <aside className="card workspace-channels" aria-label="Canais e regra do Workspace">
        <h2>Canais</h2>
      <div className="canais-tabs" role="group" aria-label="Canais">
        {canais.map((c) => (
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
        <p className="workspace-rule">Proposta exclusiva Frictape não entra em #cotacoes-rfq.</p>
      </aside>
      <section className="card workspace-conversation" aria-label={`Conversa em ${channel}`}>
      <div className="section-head"><h2>{channel}</h2><span>{itens.length} item(ns) carregado(s)</span></div>
      <form className="stack workspace-composer" onSubmit={(e) => e.preventDefault()}>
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

      <h3 className="workspace-history-title">Histórico em {channel}</h3>
      <section className="workspace-history">
        {itens.map((item) =>
          item.tipo === "card" ? (
            <article className="card workspace-card" key={item.id}>
              <span className="tag">CARD COMPARTILHADO</span>
              <strong>{item.titulo}</strong>
              <pre className="draft">{item.texto}</pre>
              <span className="muted">
                compartilhado por {item.criadoPorNome} em {quando(item.criadoEm)}
                {item.restauradoEm
                  ? ` · restaurado de backup por ${item.restauradoPorNome ?? "administrador"} em ${quando(item.restauradoEm)}`
                  : ""}
              </span>
              <div className="row-actions">{botoesApagar(item)}</div>
            </article>
          ) : (
            <article className="msg" key={item.id}>
              <div>
                <span className="who">{item.criadoPorNome}</span>{" "}
                <span className="when">{quando(item.criadoEm)}</span>
                {item.restauradoEm && (
                  <span className="when">
                    {" "}· restaurado de backup por {item.restauradoPorNome ?? "administrador"} em{" "}
                    {quando(item.restauradoEm)}
                  </span>
                )}
              </div>
              <div className="workspace-message-text">{item.texto}</div>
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
      {pagina?.temMais && (
        <div className="row-actions">
          <button type="button" className="btn" onClick={() => void carregarAntigas()}>
            {carregandoAntigas ? "Carregando…" : "Carregar mensagens anteriores"}
          </button>
        </div>
      )}


      </section>
      </div>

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
          {pagina?.apagadosTemMais && (
            <div className="row-actions">
              <button type="button" className="btn" onClick={() => void carregarApagadosAntigos()}>
                {carregandoApagados ? "Carregando…" : "Carregar apagados anteriores"}
              </button>
            </div>
          )}
        </>
      )}
    </main>
  );
}

export default function WorkspacePage() {
  return (
    <Suspense fallback={<main><p className="muted">Carregando o Workspace…</p></main>}>
      <WorkspaceConteudo />
    </Suspense>
  );
}
