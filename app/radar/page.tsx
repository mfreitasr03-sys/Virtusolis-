import Link from "next/link";
import { modalityForAccount } from "../../src/domain/rules";
import { repository } from "../../src/data/repository";

interface RadarSearch {
  q?: string;
  prioridade?: string;
  aderencia?: string;
  portal?: string;
  conta?: string;
}

export default async function RadarPage({
  searchParams,
}: {
  searchParams: Promise<RadarSearch>;
}) {
  const params = await searchParams;
  const seed = repository.seed();
  const offerByAccount = new Map(seed.offers.map((o) => [o.accountId, o]));

  const fold = (text: string) =>
    text.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  const filtered = seed.accounts.filter((account) => {
    const offer = offerByAccount.get(account.id);
    if (params.q && !fold(account.name).includes(fold(params.q))) return false;
    if (params.prioridade && account.priority !== params.prioridade) return false;
    if (params.aderencia && offer?.strongestFit !== params.aderencia) return false;
    if (params.portal === "identificado" && !account.portal.identified) return false;
    if (params.portal === "nao-identificado" && account.portal.identified) return false;
    return true;
  });

  const selected = params.conta
    ? seed.accounts.find((a) => a.id === params.conta)
    : undefined;
  const selectedOffer = selected ? offerByAccount.get(selected.id) : undefined;
  const selectedContacts = selected
    ? seed.contacts.filter((c) => c.accountId === selected.id)
    : [];
  const modality = selected ? modalityForAccount(selected.name) : null;

  return (
    <main>
      <header className="top">
        <h1>BD <span>Radar</span></h1>
        <p>{filtered.length} conta(s) · {repository.seedKind() === "real-local" ? "base real local" : "seed sintética de exemplo"} · ninguém é abordado pelo sistema</p>
      </header>

      <form className="filters" method="get">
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

      {selected && selectedOffer && modality && (
        <article className="card" style={{ marginBottom: 20 }}>
          <span className="tag">
            PRIORIDADE {selected.priority} · {selected.segment.toUpperCase()}
          </span>
          <h2 style={{ marginTop: 8 }}>{selected.name}</h2>
          <p className="muted">{selected.potential}</p>
          <p><strong>Modalidade:</strong> {modality.label}</p>
          <p><strong>Estratégia de margem:</strong> {modality.marginStrategy}</p>
          <p><strong>Maior aderência:</strong> {selectedOffer.strongestFit} — {selectedOffer.openingOffer}</p>
          <p><strong>Cross-sell:</strong> {selectedOffer.crossSell}</p>
          <p>
            <strong>Portal:</strong> {selected.portal.name}
            {selected.portal.identified && ` (confiança ${selected.portal.confidence.toLowerCase()})`}
            {selected.portal.note && ` — ${selected.portal.note}`}
          </p>
          <p><strong>Próxima ação de lista:</strong> {selectedOffer.nextListAction.replace(/confirmar canal de compras com o contato mapeado antes de qualquer abordagem/i, "Confirmar canal de compras — sem abordagem; aguardar palavra de Marlon")}</p>
          <p className="muted">Lista não é autorização de contato: nenhuma abordagem sem palavra expressa de Marlon.</p>
          <p style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            <Link className="btn" href={`/rfq?conta=${encodeURIComponent(selected.name)}`}>Registrar RFQ manual</Link>
            <Link className="btn" href={`/pipeline?conta=${encodeURIComponent(selected.name)}`}>Criar oportunidade</Link>
          </p>
          <h3>Contatos (nome · cargo · papel no ciclo de compra)</h3>
          {selectedContacts.length === 0 ? (
            <p className="muted">Sem contato nomeado vinculado nesta conta.</p>
          ) : (
            <div style={{ overflowX: "auto" }}><table>
              <thead><tr><th>Nome</th><th>Cargo</th><th>Papel</th></tr></thead>
              <tbody>
                {selectedContacts.map((contact) => (
                  <tr key={contact.id}>
                    <td>{contact.name}</td>
                    <td>{contact.role}</td>
                    <td>{contact.buyingRole}</td>
                  </tr>
                ))}
              </tbody>
            </table></div>
          )}
        </article>
      )}

      <section className="account-list" aria-label="Contas">
        {filtered.map((account) => {
          const offer = offerByAccount.get(account.id);
          return (
            <article className="card" key={account.id}>
              <Link href={`/radar?${new URLSearchParams({ ...(params.q ? { q: params.q } : {}), ...(params.prioridade ? { prioridade: params.prioridade } : {}), ...(params.aderencia ? { aderencia: params.aderencia } : {}), ...(params.portal ? { portal: params.portal } : {}), conta: account.id }).toString()}`}>{account.name}</Link>
              <span className="muted">
                Prioridade {account.priority} · {account.segment} · maior aderência{" "}
                {offer?.strongestFit ?? "—"} · portal {account.portal.name}
              </span>
              <span className="muted">{offer?.openingOffer}</span>
            </article>
          );
        })}
        {filtered.length === 0 && <p className="muted">Nenhuma conta com esses filtros.</p>}
      </section>
    </main>
  );
}
