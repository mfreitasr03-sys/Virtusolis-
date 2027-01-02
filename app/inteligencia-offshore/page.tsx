"use client";

import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { foldText } from "../../src/domain/text";

interface Registro {
  id: string;
  tipo: "ativo" | "projeto";
  dados: Record<string, string>;
  prioridade: string;
  justificativa: string;
  proximaAcao: string;
  observacoes: string;
  atualizadoEm: string;
}

interface Previa {
  novos: number; alterados: number; ausentes: number; inalterados: number;
  idsNovos: string[]; idsAlterados: string[]; idsAusentes: string[];
}

type LinhaPlanilha = { linha: number; dados: Record<string, string> };
type Planilha = { ativos: LinhaPlanilha[]; projetos: LinhaPlanilha[] };

const ABAS = [
  ["ativos", "Ativos em operação"],
  ["projetos", "Projetos e novas unidades"],
] as const;

function campo(registro: Registro, nomes: string[]): string {
  for (const nome of nomes) {
    if (registro.dados[nome]) return registro.dados[nome];
  }
  return "";
}

const nomeDe = (r: Registro) =>
  campo(r, ["Unidade / nome comercial", "Projeto / unidade", "Nome"]) || r.id;
const paisDe = (r: Registro) => campo(r, ["País"]).trim();
const operadoraDe = (r: Registro) =>
  campo(r, ["Operador do campo / ativo", "Operador", "Operadora"]);
const tipoUnidadeDe = (r: Registro) => campo(r, ["Tipo de unidade", "Tipo"]);
const statusDe = (r: Registro) =>
  campo(r, ["Status em 01/01/2027", "Status"]);

function opcoes(registros: Registro[], ler: (r: Registro) => string): string[] {
  return [...new Set(registros.map(ler).filter(Boolean))].sort((a, b) =>
    a.localeCompare(b, "pt-BR"),
  );
}

function converterAba(
  nome: string,
  linhas: unknown[][] | undefined,
): LinhaPlanilha[] | { erro: string } {
  if (!linhas || linhas.length === 0) {
    return { erro: `A aba "${nome}" não foi encontrada na planilha. Nada foi gravado.` };
  }
  const cabecalhos = linhas[0].map((valor) => String(valor ?? "").trim());
  if (!cabecalhos.includes("ID")) {
    return {
      erro: `A aba "${nome}" não tem a coluna ID, que é obrigatória. Acrescente um ID único por linha e importe de novo. Nada foi gravado.`,
    };
  }
  if (new Set(cabecalhos.filter(Boolean)).size !== cabecalhos.filter(Boolean).length) {
    return { erro: `A aba "${nome}" tem cabeçalho repetido. Nada foi gravado.` };
  }
  const convertidas: LinhaPlanilha[] = [];
  linhas.slice(1).forEach((linha, indice) => {
    const dados: Record<string, string> = {};
    cabecalhos.forEach((cabecalho, coluna) => {
      if (!cabecalho) return;
      const valor = linha[coluna];
      dados[cabecalho] = valor instanceof Date
        ? valor.toISOString().slice(0, 10)
        : String(valor ?? "").trim();
    });
    if (Object.values(dados).some(Boolean)) {
      convertidas.push({ linha: indice + 2, dados });
    }
  });
  return convertidas;
}

export default function InteligenciaOffshore() {
  return (
    <Suspense>
      <InteligenciaOffshoreComUrl />
    </Suspense>
  );
}

function InteligenciaOffshoreComUrl() {
  // Filtro de país vindo da URL (marcadores do mapa do Dashboard):
  // sobrevive a atualizar a página e ao botão Voltar. A chave remonta
  // o conteúdo quando o parâmetro muda por navegação.
  const paisDaUrl = useSearchParams().get("pais") ?? "";
  return <InteligenciaOffshoreConteudo key={paisDaUrl} paisInicial={paisDaUrl} />;
}

function InteligenciaOffshoreConteudo({ paisInicial }: { paisInicial: string }) {
  const [registros, setRegistros] = useState<Registro[]>([]);
  const [podeImportar, setPodeImportar] = useState(false);
  const [podeEditar, setPodeEditar] = useState(false);
  const [estado, setEstado] = useState("Carregando…");
  const [busca, setBusca] = useState("");
  const [tipo, setTipo] = useState("");
  const [pais, setPais] = useState(paisInicial);
  const [operadora, setOperadora] = useState("");
  const [tipoUnidade, setTipoUnidade] = useState("");
  const [status, setStatus] = useState("");
  const [prioridade, setPrioridade] = useState("");
  const [selecionado, setSelecionado] = useState<Registro | null>(null);
  const [planilha, setPlanilha] = useState<Planilha | null>(null);
  const [previa, setPrevia] = useState<Previa | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const detalheRef = useRef<HTMLElement | null>(null);

  // O detalhe fica depois da lista inteira; sem rolar até ele, clicar em
  // "Ver detalhe" parece não fazer nada com muitos registros importados.
  // País inexistente nos registros mostra a lista completa.
  const paisEfetivo =
    pais && registros.length > 0 && !registros.some((r) => paisDe(r) === pais) ? "" : pais;

  const trocarPais = (novo: string) => {
    setPais(novo);
    const url = new URL(window.location.href);
    if (novo) url.searchParams.set("pais", novo);
    else url.searchParams.delete("pais");
    window.history.replaceState(null, "", url);
  };

  useEffect(() => {
    if (selecionado) {
      detalheRef.current?.scrollIntoView({ block: "start" });
    }
  }, [selecionado]);

  const carregar = useCallback(async () => {
    const resposta = await fetch("/api/inteligencia-offshore", { cache: "no-store" });
    const dados = await resposta.json();
    if (!resposta.ok) throw new Error(dados.erro ?? "Falha ao carregar.");
    setRegistros(dados.registros);
    setPodeImportar(dados.podeImportar);
    setPodeEditar(dados.podeEditar);
    setEstado(dados.registros.length ? "" : "Nenhum registro importado ainda.");
  }, []);

  useEffect(() => {
    fetch("/api/inteligencia-offshore", { cache: "no-store" })
      .then(async (resposta) => {
        const dados = await resposta.json();
        if (!resposta.ok) throw new Error(dados.erro ?? "Falha ao carregar.");
        setRegistros(dados.registros);
        setPodeImportar(dados.podeImportar);
        setPodeEditar(dados.podeEditar);
        setEstado(dados.registros.length ? "" : "Nenhum registro importado ainda.");
      })
      .catch((problema) =>
        setEstado(problema instanceof Error ? problema.message : "Falha ao carregar."),
      );
  }, []);

  const visiveis = useMemo(() => {
    const termo = foldText(busca.trim());
    return registros.filter((r) =>
      (!tipo || r.tipo === tipo) &&
      (!paisEfetivo || paisDe(r) === paisEfetivo) &&
      (!operadora || operadoraDe(r) === operadora) &&
      (!tipoUnidade || tipoUnidadeDe(r) === tipoUnidade) &&
      (!status || statusDe(r) === status) &&
      (!prioridade || r.prioridade === prioridade) &&
      (!termo || foldText(`${r.id} ${nomeDe(r)} ${Object.values(r.dados).join(" ")}`).includes(termo)),
    );
  }, [registros, busca, tipo, paisEfetivo, operadora, tipoUnidade, status, prioridade]);

  async function escolherArquivo(arquivo: File | undefined) {
    if (!arquivo) return;
    setOcupado(true);
    setPrevia(null);
    setPlanilha(null);
    try {
      const { default: readXlsxFile } = await import("read-excel-file/browser");
      const abasLidas = await readXlsxFile(arquivo);
      const abas = Object.fromEntries(abasLidas.map((aba) => [aba.sheet, aba.data]));
      const convertida = {} as Planilha;
      for (const [chave, nome] of ABAS) {
        const resultado = converterAba(nome, abas[nome]);
        if ("erro" in resultado) {
          setEstado(resultado.erro);
          return;
        }
        convertida[chave] = resultado;
      }
      const resposta = await fetch("/api/inteligencia-offshore/previa", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(convertida),
      });
      const dados = await resposta.json();
      if (!resposta.ok) {
        setEstado(dados.erro ?? "A planilha foi recusada. Nada foi gravado.");
        return;
      }
      setPlanilha(convertida);
      setPrevia(dados.previa);
      setEstado("Prévia pronta. Nada foi gravado ainda.");
    } catch {
      setEstado("Não foi possível ler esta planilha .xlsx. Nada foi gravado.");
    } finally {
      setOcupado(false);
    }
  }

  async function confirmarImportacao() {
    if (!planilha) return;
    setOcupado(true);
    try {
      const resposta = await fetch("/api/inteligencia-offshore/confirmar", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(planilha),
      });
      const dados = await resposta.json();
      if (!resposta.ok) {
        setEstado(dados.erro ?? "Não foi possível importar. Nada foi gravado.");
        return;
      }
      setPlanilha(null);
      setPrevia(null);
      await carregar();
      setEstado(dados.aviso);
    } finally {
      setOcupado(false);
    }
  }

  async function salvarManual(evento: React.FormEvent<HTMLFormElement>) {
    evento.preventDefault();
    if (!selecionado) return;
    const formulario = new FormData(evento.currentTarget);
    const corpo = {
      prioridade: String(formulario.get("prioridade") ?? ""),
      justificativa: String(formulario.get("justificativa") ?? ""),
      proximaAcao: String(formulario.get("proximaAcao") ?? ""),
      observacoes: String(formulario.get("observacoes") ?? ""),
    };
    const resposta = await fetch(
      `/api/inteligencia-offshore/${encodeURIComponent(selecionado.id)}`,
      {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(corpo),
      },
    );
    const dados = await resposta.json();
    if (!resposta.ok) {
      setEstado(dados.erro ?? "Não foi possível salvar. Nada foi alterado.");
      return;
    }
    const atualizado = { ...selecionado, ...corpo };
    setSelecionado(atualizado);
    setRegistros((atuais) => atuais.map((r) => (r.id === atualizado.id ? atualizado : r)));
    setEstado("Salvo.");
  }

  const filtro = (
    rotulo: string,
    valor: string,
    mudar: (v: string) => void,
    valores: string[],
  ) => (
    <label>
      {rotulo}{" "}
      <select aria-label={rotulo} value={valor} onChange={(e) => mudar(e.target.value)}>
        <option value="">Todos</option>
        {valores.map((v) => <option key={v} value={v}>{v}</option>)}
      </select>
    </label>
  );

  return (
    <main>
      <header className="top">
        <div>
          <h1>Inteligência Offshore</h1>
          <p className="muted">
            Ativos em operação e projetos da planilha, identificados pela coluna ID.
            Confiança e fonte aparecem como vieram da planilha.
          </p>
        </div>
      </header>

      {podeImportar && (
        <section className="card card-top-space">
          <h2>Importar planilha</h2>
          <p className="muted">
            Abas “Ativos em operação” e “Projetos e novas unidades”, com ID único
            por linha. A prévia mostra novos, alterados e ausentes antes de gravar;
            ausente não é apagado e campo manual nunca é sobrescrito.
          </p>
          <input
            aria-label="Planilha de Inteligência Offshore"
            type="file"
            accept=".xlsx"
            disabled={ocupado}
            onChange={(e) => escolherArquivo(e.target.files?.[0])}
          />
          {previa && (
            <div>
              <p>
                Novos: {previa.novos} · Alterados: {previa.alterados} ·{" "}
                Inalterados: {previa.inalterados} · Ausentes mantidos: {previa.ausentes}
              </p>
              {previa.idsNovos.length > 0 && <p className="muted">Novos: {previa.idsNovos.join(", ")}{previa.novos > previa.idsNovos.length ? ` … e mais ${previa.novos - previa.idsNovos.length}` : ""}</p>}
              {previa.idsAlterados.length > 0 && <p className="muted">Alterados: {previa.idsAlterados.join(", ")}{previa.alterados > previa.idsAlterados.length ? ` … e mais ${previa.alterados - previa.idsAlterados.length}` : ""}</p>}
              {previa.idsAusentes.length > 0 && <p className="muted">Ausentes: {previa.idsAusentes.join(", ")}{previa.ausentes > previa.idsAusentes.length ? ` … e mais ${previa.ausentes - previa.idsAusentes.length}` : ""}</p>}
              <div className="row-actions">
                <button type="button" className="btn primary" disabled={ocupado} onClick={confirmarImportacao}>
                  Confirmar importação
                </button>
                <button type="button" className="btn" disabled={ocupado}
                  onClick={() => { setPlanilha(null); setPrevia(null); setEstado("Importação cancelada. Nada foi gravado."); }}>
                  Cancelar
                </button>
              </div>
            </div>
          )}
        </section>
      )}

      <div className="row-actions row-actions-spaced">
        <input aria-label="Buscar ativo ou projeto" placeholder="Buscar nome, campo, operadora…"
          value={busca} onChange={(e) => setBusca(e.target.value)} />
        {filtro("Tipo de registro", tipo, setTipo, ["ativo", "projeto"])}
        {filtro("País", paisEfetivo, trocarPais, opcoes(registros, paisDe))}
        {filtro("Operadora", operadora, setOperadora, opcoes(registros, operadoraDe))}
        {filtro("Tipo de unidade", tipoUnidade, setTipoUnidade, opcoes(registros, tipoUnidadeDe))}
        {filtro("Status", status, setStatus, opcoes(registros, statusDe))}
        {filtro("Prioridade", prioridade, setPrioridade, opcoes(registros, (r) => r.prioridade))}
      </div>

      {estado && <p className="warn">{estado}</p>}
      <p className="muted">{visiveis.length} de {registros.length} registro(s).</p>

      {visiveis.map((registro) => (
        <article className="card card-top-space" key={registro.id}>
          <p className="muted">
            {registro.tipo === "ativo" ? "Ativo em operação" : "Projeto"} · ID {registro.id}
            {paisDe(registro) ? ` · ${paisDe(registro)}` : ""}
            {registro.prioridade ? ` · Prioridade ${registro.prioridade}` : ""}
          </p>
          <h2>{nomeDe(registro)}</h2>
          <p className="muted">
            {[operadoraDe(registro), tipoUnidadeDe(registro), statusDe(registro)]
              .filter(Boolean).join(" · ")}
          </p>
          <button type="button" className="btn" onClick={() => setSelecionado(registro)}>
            Ver detalhe
          </button>
        </article>
      ))}

      {selecionado && (
        <section ref={detalheRef} className="card card-top-space" aria-label={`Detalhe de ${nomeDe(selecionado)}`}>
          <h2>{nomeDe(selecionado)}</h2>
          <p className="muted">ID {selecionado.id} · {selecionado.tipo}</p>
          {Object.entries(selecionado.dados)
            .filter(([, valor]) => valor)
            .map(([nome, valor]) => (
              <p key={nome}><strong>{nome}:</strong> {valor}</p>
            ))}
          <h3>Inteligência comercial</h3>
          {podeEditar ? (
            <form onSubmit={salvarManual} key={selecionado.id}>
              <label>Prioridade{" "}
                <select name="prioridade" defaultValue={selecionado.prioridade}>
                  <option value="">Não avaliada</option>
                  <option>Alta</option><option>Média</option><option>Baixa</option>
                  <option>Não avaliada</option>
                </select>
              </label>
              <label>Justificativa{" "}
                <textarea name="justificativa" defaultValue={selecionado.justificativa} maxLength={2000} />
              </label>
              <label>Próxima ação{" "}
                <input name="proximaAcao" defaultValue={selecionado.proximaAcao} maxLength={1000} />
              </label>
              <label>Observações{" "}
                <textarea name="observacoes" defaultValue={selecionado.observacoes} maxLength={3000} />
              </label>
              <div className="row-actions">
                <button type="submit" className="btn primary">Salvar campos manuais</button>
                <button type="button" className="btn" onClick={() => setSelecionado(null)}>Fechar</button>
              </div>
            </form>
          ) : (
            <div>
              <p><strong>Prioridade:</strong> {selecionado.prioridade || "Não avaliada"}</p>
              <p><strong>Justificativa:</strong> {selecionado.justificativa || "—"}</p>
              <p><strong>Próxima ação:</strong> {selecionado.proximaAcao || "—"}</p>
              <p><strong>Observações:</strong> {selecionado.observacoes || "—"}</p>
              <button type="button" className="btn" onClick={() => setSelecionado(null)}>Fechar</button>
            </div>
          )}
        </section>
      )}
    </main>
  );
}
