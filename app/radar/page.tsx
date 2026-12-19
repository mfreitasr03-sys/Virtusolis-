"use client";

import { Suspense, useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { ShareAccountButton } from "../../src/components/ShareAccountButton";
import { ImportarBaseSection } from "../../src/components/ImportarBaseSection";
import { pedirApi } from "../../src/components/apiItens";

interface ContaLista {
  id: string;
  name: string;
  priority: string;
  segment: string;
  portalName: string;
  strongestFit: string | null;
  openingOffer: string | null;
}

interface ContatoRadar {
  name: string;
  role: string;
  buyingRole: string;
  empresaNome?: string;
}

interface ContaDetalhe {
  id: string;
  name: string;
  priority: string;
  segment: string;
  potential: string;
  portal: { name: string; identified: boolean; confidence: string; note: string | null };
  strongestFit: string;
  openingOffer: string;
  crossSell: string;
  nextListAction: string;
  modalidade: { label: string; estrategiaMargem?: string };
  buyerContact?: string;
  specifierContact?: string;
  contatos?: ContatoRadar[];
}

interface RespostaRadar {
  carregada: boolean;
  podeImportar: boolean;
  verContatos: boolean;
  verMargem: boolean;
  contas: ContaLista[];
  selecionada: ContaDetalhe | null;
  orfaos: ContatoRadar[];
}

function RadarContent() {
  const search = useSearchParams();
  const params = {
    q: search.get("q") ?? undefined,
    prioridade: search.get("prioridade") ?? undefined,
    aderencia: search.get("aderencia") ?? undefined,
    portal: search.get("portal") ?? undefined,
    conta: search.get("conta") ?? undefined,
  };
  const [dados, setDados] = useState<RespostaRadar | null>(null);
  const [erro, setErro] = useState("");

  const buscaEndereco = search.toString();
  const carregar = useCallback(() => {
    pedirApi<RespostaRadar>(`/api/radar${buscaEndereco ? `?${buscaEndereco}` : ""}`)
      .then(({ status, corpo }) => {
        if (status !== 200) {
          setErro(corpo.erro ?? "Não foi possível carregar a base do Radar.");
          return;
        }
        setErro("");
        setDados(corpo);
      })
      .catch(() => {
        setErro("Não foi possível falar com o servidor para carregar a base do Radar.");
      });
  }, [buscaEndereco]);

  useEffect(() => {
    carregar();
  }, [carregar]);

  const selected = dados?.selecionada ?? null;

  return (
    <main className="presentation-page radar-page">
      <header className="top">
        <h1>BD <span>Radar</span></h1>
        <p>
          {dados
            ? dados.carregada
              ? `${dados.contas.length} conta(s) ativa(s) · base no banco · ninguém é abordado pelo sistema`
              : "Base ainda não carregada"
            : "Carregando contas…"}
        </p>
      </header>

      {erro && <p className="warn">{erro}</p>}

      {dados && !dados.carregada && (
        <section className="card card-bottom-space">
          <h2>Base ainda não carregada</h2>
          <p className="muted">
            {dados.podeImportar
              ? "Carregue a planilha oficial na seção abaixo para a base do Radar entrar no banco."
              : "A base do Radar ainda não foi carregada pelo administrador."}
          </p>
        </section>
      )}

      {dados?.podeImportar && <ImportarBaseSection aoConcluir={carregar} />}

      {dados?.carregada && (
        <>
          <form className="filters card radar-filters" method="get" key={search.toString()}>
            <label>
              Buscar conta
              <input name="q" defaultValue={params.q ?? ""} placeholder="Ex.: Equinor" />
            </label>
            <label>
              Prioridade
              <select name="prioridade" defaultValue={params.prioridade ?? ""}>
                <option value="">Todas</option>
                <option value="A">A</option>
                <option value="B">B</option>
                <option value="C">C</option>
              </select>
            </label>
            <label>
              Maior aderência
              <select name="aderencia" defaultValue={params.aderencia ?? ""}>
                <option value="">Todas</option>
                <option value="Frictape">Frictape</option>
                <option value="Frictape (condicional)">Frictape (condicional)</option>
                <option value="Roxtec">Roxtec</option>
                <option value="Dropsafe">Dropsafe</option>
              </select>
            </label>
            <label>
              Portal de RFQ
              <select name="portal" defaultValue={params.portal ?? ""}>
                <option value="">Todos</option>
                <option value="identificado">Identificado</option>
                <option value="nao-identificado">Não identificado publicamente</option>
              </select>
            </label>
            <button className="btn primary" type="submit">Filtrar</button>
            <Link className="btn" href="/radar">Limpar filtros</Link>
          </form>

          <div className="radar-layout">
          <section className="account-list radar-list" aria-label="Contas">
            <div className="section-head"><h2>Contas priorizadas</h2><span>{dados.contas.length} conta(s)</span></div>
            {dados.contas.map((account) => (
              <article className="card radar-account" key={account.id}>
                <Link href={`/radar?${new URLSearchParams({ ...(params.q ? { q: params.q } : {}), ...(params.prioridade ? { prioridade: params.prioridade } : {}), ...(params.aderencia ? { aderencia: params.aderencia } : {}), ...(params.portal ? { portal: params.portal } : {}), conta: account.id }).toString()}`}>{account.name}</Link>
                <span className="radar-account-meta">
                  <span className="priority-badge">{account.priority}</span> {account.segment} · maior aderência{" "}
                  {account.strongestFit ?? "—"} · portal {account.portalName}
                </span>
                <span className="muted">{account.openingOffer}</span>
              </article>
            ))}
            {dados.contas.length === 0 && <p className="muted">Nenhuma conta com esses filtros.</p>}
          </section>
          {selected && (
            <article className="card radar-detail" aria-label="Detalhe da conta">
              <span className="tag">
                PRIORIDADE {selected.priority} · {selected.segment.toUpperCase()}
              </span>
              <h2 className="title-tight">{selected.name}</h2>
              <p className="muted">{selected.potential}</p>
              <p><strong>Modalidade:</strong> {selected.modalidade.label}</p>
              {selected.modalidade.estrategiaMargem && (
                <p><strong>Estratégia de margem:</strong> {selected.modalidade.estrategiaMargem}</p>
              )}
              <p><strong>Maior aderência:</strong> {selected.strongestFit} — {selected.openingOffer}</p>
              <p><strong>Cross-sell:</strong> {selected.crossSell}</p>
              <p>
                <strong>Portal:</strong> {selected.portal.name}
                {selected.portal.identified && ` (confiança ${selected.portal.confidence.toLowerCase()})`}
                {selected.portal.note && ` — ${selected.portal.note}`}
              </p>
              <p><strong>Próxima ação de lista:</strong> {selected.nextListAction}</p>
              <p className="muted">Lista não é autorização de contato: nenhuma abordagem sem palavra expressa de Marlon.</p>
              <p className="row-actions">
                <Link className="btn" href={`/rfq?conta=${encodeURIComponent(selected.name)}`}>Registrar RFQ manual</Link>
                <Link className="btn" href={`/pipeline?conta=${encodeURIComponent(selected.name)}`}>Criar oportunidade</Link>
                <ShareAccountButton key={selected.id} contaId={selected.id} />
              </p>
              {dados.verContatos && (
                <>
                  <h3>Contatos (nome · cargo · papel no ciclo de compra)</h3>
                  {!selected.contatos || selected.contatos.length === 0 ? (
                    <p className="muted">Sem contato nomeado vinculado nesta conta.</p>
                  ) : (
                    <div className="table-scroll"><table>
                      <thead><tr><th>Nome</th><th>Cargo</th><th>Papel</th></tr></thead>
                      <tbody>
                        {selected.contatos.map((contact) => (
                          <tr key={`${contact.name}-${contact.role}`}>
                            <td>{contact.name}</td>
                            <td>{contact.role}</td>
                            <td>{contact.buyingRole}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table></div>
                  )}
                </>
              )}
            </article>
          )}

          </div>

          {dados.verContatos && dados.orfaos.length > 0 && (
            <section className="card" aria-label="Contatos sem conta">
              <h2>Contatos sem conta correspondente</h2>
              <p className="muted">
                Pendência de lista: o contato só se liga a uma conta numa
                próxima importação da planilha, sem edição por esta tela.
              </p>
              <div className="table-scroll"><table>
                <thead><tr><th>Nome</th><th>Cargo</th><th>Papel</th><th>Empresa na planilha</th></tr></thead>
                <tbody>
                  {dados.orfaos.map((contact) => (
                    <tr key={`${contact.name}-${contact.empresaNome}`}>
                      <td>{contact.name}</td>
                      <td>{contact.role}</td>
                      <td>{contact.buyingRole}</td>
                      <td>{contact.empresaNome}</td>
                    </tr>
                  ))}
                </tbody>
              </table></div>
            </section>
          )}
        </>
      )}
    </main>
  );
}

export default function RadarPage() {
  return (
    <Suspense
      fallback={
        <main>
          <header className="top">
            <h1>BD <span>Radar</span></h1>
            <p>Carregando contas…</p>
          </header>
        </main>
      }
    >
      <RadarContent />
    </Suspense>
  );
}
