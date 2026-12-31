"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { foldText } from "../../src/domain/text";

interface ItemFeed {
  id: string; titulo: string; link: string; fonte: string; tipoFonte: string;
  categoria: string; relevancia: number; contaCitada: string | null;
  produto: string | null; publicadoEm: string | null; salvo: boolean; sinal: boolean;
}

const ABAS: { id: string; rotulo: string }[] = [
  { id: "tudo", rotulo: "Tudo" },
  { id: "brasil", rotulo: "Brasil" },
  { id: "internacional", rotulo: "Internacional" },
  { id: "regulatorio", rotulo: "Regulatório" },
  { id: "contratos", rotulo: "Contratos" },
  { id: "fpso-naval", rotulo: "FPSO/Naval" },
  { id: "seguranca", rotulo: "Segurança" },
  { id: "x", rotulo: "X" },
];

const SELO: Record<string, string> = {
  primaria: "Fonte primária", imprensa: "Imprensa", descoberta: "Descoberta (GDELT)",
};

export default function FeedOffshore() {
  const [itens, setItens] = useState<ItemFeed[]>([]);
  const [avisoX, setAvisoX] = useState("");
  const [aba, setAba] = useState("tudo");
  const [busca, setBusca] = useState("");
  const [soBase, setSoBase] = useState(false);
  const [estado, setEstado] = useState("Carregando o feed…");
  const [atualizando, setAtualizando] = useState(false);

  const carregar = useCallback(async () => {
    try {
      const resposta = await fetch("/api/feed-offshore", { cache: "no-store" });
      const dados = await resposta.json();
      if (!resposta.ok) throw new Error(dados.erro ?? "Falha ao carregar o feed.");
      setItens(dados.itens);
      setAvisoX(dados.avisoX ?? "");
      setEstado(dados.itens.length ? "" : "Nenhum item coletado ainda. Use Atualizar agora.");
    } catch (problema) {
      setEstado(problema instanceof Error ? problema.message : "Falha ao carregar o feed.");
    }
  }, []);

  useEffect(() => {
    fetch("/api/feed-offshore", { cache: "no-store" })
      .then(async (resposta) => {
        const dados = await resposta.json();
        if (!resposta.ok) throw new Error(dados.erro ?? "Falha ao carregar o feed.");
        setItens(dados.itens);
        setAvisoX(dados.avisoX ?? "");
        setEstado(dados.itens.length ? "" : "Nenhum item coletado ainda. Use Atualizar agora.");
      })
      .catch((problema) => {
        setEstado(problema instanceof Error ? problema.message : "Falha ao carregar o feed.");
      });
  }, []);

  const visiveis = useMemo(() => {
    const termo = foldText(busca.trim());
    return itens.filter((item) =>
      (aba === "tudo" || item.categoria === aba) &&
      (!soBase || item.contaCitada) &&
      (!termo || foldText(`${item.titulo} ${item.contaCitada ?? ""} ${item.produto ?? ""}`).includes(termo)),
    );
  }, [itens, aba, busca, soBase]);

  async function atualizar() {
    setAtualizando(true);
    try {
      const resposta = await fetch("/api/feed-offshore/atualizar", {
        method: "POST", headers: { "content-type": "application/json" }, body: "{}",
      });
      const dados = await resposta.json();
      const mensagem = resposta.ok ? dados.aviso : (dados.erro ?? "Falha na coleta.");
      await carregar();
      // Depois de recarregar, para o aviso (ex.: cooldown) não sumir.
      setEstado(mensagem);
    } finally {
      setAtualizando(false);
    }
  }

  async function alternar(item: ItemFeed, campo: "salvo" | "sinal") {
    const novo = { ...item, [campo]: !item[campo] };
    setItens((atuais) => atuais.map((i) => (i.id === item.id ? novo : i)));
    const resposta = await fetch("/api/feed-offshore/salvar", {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ itemId: item.id, salvo: novo.salvo, sinal: novo.sinal }),
    });
    if (!resposta.ok) {
      setItens((atuais) => atuais.map((i) => (i.id === item.id ? item : i)));
      setEstado("Não foi possível salvar. Nada foi alterado.");
    }
  }

  return (
    <main>
      <header className="top">
        <div>
          <h1>Feed Offshore</h1>
          <p className="muted">
            Sinal de mercado das fontes verdes (ANP, Splash247, Offshore Energy e
            GDELT). Só título, fonte, data e link original.
          </p>
        </div>
        <button type="button" className="btn primary" onClick={atualizar} disabled={atualizando}>
          {atualizando ? "Coletando…" : "Atualizar agora"}
        </button>
      </header>

      <div className="row-actions" role="tablist" aria-label="Categorias do feed">
        {ABAS.map((a) => (
          <button key={a.id} type="button" role="tab" aria-selected={aba === a.id}
            className={`btn${aba === a.id ? " primary" : ""}`} onClick={() => setAba(a.id)}>
            {a.rotulo}
          </button>
        ))}
      </div>

      <div className="row-actions row-actions-spaced">
        <input aria-label="Buscar por empresa, campo, FPSO ou produto"
          placeholder="Buscar empresa, campo, FPSO, produto…"
          value={busca} onChange={(e) => setBusca(e.target.value)} />
        <label>
          <input type="checkbox" checked={soBase} onChange={(e) => setSoBase(e.target.checked)} />
          {" "}Só contas da base
        </label>
      </div>

      {estado && <p className="warn">{estado}</p>}
      {aba === "x" && <p className="muted">{avisoX || "X entra na fase 2."}</p>}

      {aba !== "x" && visiveis.map((item) => (
        <article className="card card-top-space" key={item.id}>
          <p className="muted">
            {item.fonte} · {SELO[item.tipoFonte] ?? item.tipoFonte}
            {item.publicadoEm ? ` · ${new Date(item.publicadoEm).toLocaleDateString("pt-BR")}` : ""}
            {item.contaCitada ? ` · Conta da base: ${item.contaCitada}` : ""}
            {item.produto ? ` · ${item.produto}` : ""}
          </p>
          <h2><a href={item.link} target="_blank" rel="noreferrer">{item.titulo}</a></h2>
          <div className="row-actions">
            <button type="button" className="btn" onClick={() => alternar(item, "salvo")}>
              {item.salvo ? "Salvo ✓" : "Salvar"}
            </button>
            <button type="button" className="btn" onClick={() => alternar(item, "sinal")}>
              {item.sinal ? "Sinal marcado ✓" : "Marcar como sinal"}
            </button>
          </div>
        </article>
      ))}
      {aba !== "x" && !estado && visiveis.length === 0 && (
        <p className="muted">Nada nesta categoria com esse filtro.</p>
      )}
    </main>
  );
}
