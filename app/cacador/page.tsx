import Link from "next/link";

export default function CacadorPage() {
  return (
    <main>
      <header className="top">
        <h1>Caçador de <span>RFQs</span></h1>
        <p>Fluxo manual · humano encontra a RFQ, sistema organiza</p>
      </header>

      <section className="card card-bottom-space" aria-label="Como funciona o fluxo manual">
        <span className="badge">Manual</span>
        <h2>Como trabalhar hoje</h2>
        <p>
          O fluxo é manual: esta tela não busca em portais, não faz login e
          não lê RFQs sozinha. Também não há monitoramento ou conector
          ativo aqui.
        </p>
        <ol className="passos-manuais">
          <li>Use o BD Radar para escolher a conta e o canal de compra conhecido.</li>
          <li>Encontre a RFQ pelo caminho manual autorizado da equipe.</li>
          <li>Cole o texto em RFQ Intelligence para estruturar título, referência, prazo e lacunas.</li>
          <li>Compartilhe o andamento no Workspace, sem contato nem margem no card.</li>
        </ol>
        <p className="muted">
          Proposta exclusiva Frictape não se caça: ela chega inbound e vive
          direto no Pipeline.
        </p>
        <div className="row-actions">
          <Link className="btn primary" href="/radar">Abrir BD Radar</Link>
          <Link className="btn" href="/rfq">Registrar RFQ</Link>
          <Link className="btn" href="/pipeline">Abrir Pipeline</Link>
        </div>
      </section>
    </main>
  );
}
