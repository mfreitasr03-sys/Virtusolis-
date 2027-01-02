"use client";

import { useEffect, useState } from "react";
import { PORTAIS_CACADOR, TERMOS_PORTFOLIO, criteriosPadrao } from "../../src/domain/cacador";

interface Tarefa {
  id: string; portal: string; donoId: string; estado: string; resumo: string;
  criterios: { termos: string[]; janelaDias: number; limite: number };
  criadoEm: string;
}
interface Candidato {
  id: string; numero: string; comprador: string; titulo: string;
  descricao: string; prazo: string; termo: string; evidencia: string;
  estado: string; motivoRejeicao: string; rfqId: string | null;
}
interface Resposta {
  nivel?: string; euId?: string; tarefas?: Tarefa[]; candidatos?: Candidato[];
  auditoria?: { acao: string; detalhe: string; atorNome: string | null; criadoEm: string }[];
  erro?: string;
}

const ROTULO_ESTADO: Record<string, string> = {
  aguardando_login: "Aguardando seu login",
  buscando: "Buscando",
  aguardando_revisao: "Aguardando revisão",
  concluida: "Concluída",
  cancelada: "Cancelada",
  novo: "Novo",
  aprovado: "Aprovado, virou RFQ",
  rejeitado: "Rejeitado",
};

export default function CacadorPage() {
  const [dados, setDados] = useState<Resposta | null>(null);
  const [aviso, setAviso] = useState("Carregando Caçador de RFQs…");
  const padrao = criteriosPadrao();
  const [portal, setPortal] = useState<string>(padrao.portal);
  const [termos, setTermos] = useState<string[]>(padrao.termos);
  const [janelaDias, setJanelaDias] = useState(String(padrao.janelaDias));
  const [limite, setLimite] = useState(String(padrao.limite));
  const [motivos, setMotivos] = useState<Record<string, string>>({});
  const [ocupado, setOcupado] = useState(false);

  useEffect(() => {
    fetch("/api/cacador", { cache: "no-store" })
      .then(async (r) => ({ status: r.status, corpo: await r.json() as Resposta }))
      .then(({ status, corpo }) => {
        if (status !== 200) {
          setAviso(corpo.erro ?? "Caçador indisponível para o seu papel.");
          return;
        }
        setDados(corpo); setAviso("");
      })
      .catch(() => setAviso("Não foi possível carregar o Caçador."));
  }, []);

  async function agir(caminho: string, corpo?: unknown, sucesso = "") {
    if (ocupado) return;
    setOcupado(true);
    try {
      const r = await fetch(caminho, {
        method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify(corpo ?? {}),
      });
      const resposta = await r.json() as Resposta;
      if (!r.ok || !resposta.tarefas) {
        setAviso(resposta.erro ?? "Não foi possível concluir.");
        const atual = await fetch("/api/cacador", { cache: "no-store" });
        if (atual.ok) setDados(await atual.json() as Resposta);
        return;
      }
      setDados(resposta); setAviso(sucesso);
    } catch { setAviso("Não foi possível falar com o servidor. Nada foi alterado."); }
    finally { setOcupado(false); }
  }

  if (!dados) {
    return (
      <main>
        <header className="top">
          <h1>Caçador de <span>RFQs</span></h1>
          <p>{aviso}</p>
        </header>
      </main>
    );
  }
  const podeComandar = dados.nivel === "comandar";
  const aguardando = (dados.tarefas ?? []).filter((t) => t.estado === "aguardando_login");

  return (
    <main>
      <header className="top">
        <h1>Caçador de <span>RFQs</span> — Agente</h1>
        <p>Comando → confirmação de login → busca → candidatos para aprovação. Hoje só no portal simulado.</p>
      </header>
      {aviso && <p role="status">{aviso}</p>}

      <section className="card card-bottom-space" aria-label="Nova busca">
        <span className="badge">Portal simulado</span>
        <h2>Nova busca</h2>
        <p className="muted">
          Testes agora no portal simulado, antes do e-mail corporativo.
          Portal real fica desligado até termos revisados e custo confirmado.
          Frictape exclusiva fica fora do Caçador.
        </p>
        <label>
          Portal
          <select value={portal} onChange={(e) => setPortal(e.target.value)} disabled={!podeComandar}>
            {PORTAIS_CACADOR.map((p) => (
              <option key={p.id} value={p.id} disabled={!p.ativo}>{p.rotulo}</option>
            ))}
          </select>
        </label>
        <fieldset>
          <legend>Critérios do portfólio</legend>
          <div className="criterios-portfolio">
            {TERMOS_PORTFOLIO.map((termo) => (
              <label key={termo} className="checkbox-label">
                <input
                  type="checkbox" checked={termos.includes(termo)} disabled={!podeComandar}
                  onChange={(e) => setTermos(e.target.checked
                    ? [...termos, termo] : termos.filter((t) => t !== termo))}
                /> {termo}
              </label>
            ))}
          </div>
        </fieldset>
        <label>
          Janela de publicação (dias)
          <input type="number" min={1} max={90} value={janelaDias} disabled={!podeComandar}
            onChange={(e) => setJanelaDias(e.target.value)} />
        </label>
        <label>
          Limite de resultados
          <input type="number" min={1} max={50} value={limite} disabled={!podeComandar}
            onChange={(e) => setLimite(e.target.value)} />
        </label>
        {podeComandar ? (
          <button type="button" className="btn primary" disabled={ocupado}
            onClick={() => agir("/api/cacador",
              { criterios: { portal, termos, janelaDias: Number(janelaDias), limite: Number(limite) } },
              "Comando registrado. Aguardando seu login no portal.")}>
            Enviar comando
          </button>
        ) : <p className="muted">Seu papel só visualiza o Caçador.</p>}
      </section>

      <section className="card card-bottom-space" aria-label="Sessão e fila">
        <h2>Sessão e fila</h2>
        <p>
          No portal simulado nenhum portal abre e nenhum login acontece:
          confirmar aqui só dispara a busca de teste. No portal real, o
          agente abrirá o portal e parará na tela de login para você
          digitar senha, 2FA e CAPTCHA direto lá. A senha do portal nunca
          é pedida nem salva neste sistema.
        </p>
        {(dados.tarefas ?? []).length === 0 && <p className="muted">Nenhuma busca na fila.</p>}
        {(dados.tarefas ?? []).map((tarefa) => (
          <article key={tarefa.id} className="card card-top-space">
            <span className="badge">{ROTULO_ESTADO[tarefa.estado] ?? tarefa.estado}</span>
            <p>
              {tarefa.portal} · {tarefa.criterios.termos.join(", ")} · janela{" "}
              {tarefa.criterios.janelaDias} dias · máx. {tarefa.criterios.limite}
            </p>
            {tarefa.resumo && <p className="muted">{tarefa.resumo}</p>}
            {podeComandar && tarefa.donoId === dados.euId && tarefa.estado === "aguardando_login" && (
              <div className="row-actions">
                <button type="button" className="btn primary" disabled={ocupado}
                  onClick={() => agir(`/api/cacador/tarefas/${tarefa.id}/confirmar-login`, {},
                    "Busca concluída. Revise os candidatos.")}>
                  Já loguei, pode buscar
                </button>
                <button type="button" className="btn" disabled={ocupado}
                  onClick={() => agir(`/api/cacador/tarefas/${tarefa.id}/cancelar`, {},
                    "Busca cancelada.")}>
                  Parar
                </button>
              </div>
            )}
          </article>
        ))}
        <p className="muted">
          Fila: {aguardando.length} aguardando login ·{" "}
          {(dados.tarefas ?? []).filter((t) => t.estado === "buscando").length} buscando ·{" "}
          {(dados.tarefas ?? []).filter((t) => t.estado === "aguardando_revisao").length} aguardando revisão
        </p>
      </section>

      <section className="card card-bottom-space" aria-label="Candidatos encontrados">
        <h2>Candidatos encontrados</h2>
        <p className="muted">
          Aprovar cria uma única RFQ. Rejeitar exige motivo. Nada entra direto
          no Pipeline. CRM, ERP e sistema tributário não são alterados pelo agente.
        </p>
        {(dados.candidatos ?? []).length === 0 && <p className="muted">Nenhum candidato ainda.</p>}
        {(dados.candidatos ?? []).map((c) => (
          <article key={c.id} className="card card-top-space">
            <span className="badge">{ROTULO_ESTADO[c.estado] ?? c.estado}</span>
            <h3>{c.numero} · {c.titulo}</h3>
            <p>{c.comprador} · {c.termo} · prazo {c.prazo || "a confirmar"}</p>
            <p>{c.descricao}</p>
            <p className="muted">Evidência: {c.evidencia}</p>
            {c.estado === "aprovado" && <p className="muted">RFQ criada: veja em RFQ Intelligence, referência {c.numero}.</p>}
            {c.estado === "rejeitado" && <p className="muted">Motivo: {c.motivoRejeicao}</p>}
            {podeComandar && c.estado === "novo" && (
              <div>
                <label>
                  Motivo da rejeição
                  <input maxLength={500} value={motivos[c.id] ?? ""}
                    onChange={(e) => setMotivos({ ...motivos, [c.id]: e.target.value })} />
                </label>
                <div className="row-actions">
                  <button type="button" className="btn primary" disabled={ocupado}
                    onClick={() => agir(`/api/cacador/candidatos/${c.id}/aprovar`, {},
                      "Candidato aprovado e virado RFQ.")}>
                    Aprovar e virar RFQ
                  </button>
                  <button type="button" className="btn" disabled={ocupado}
                    onClick={() => agir(`/api/cacador/candidatos/${c.id}/rejeitar`,
                      { motivo: motivos[c.id] ?? "" }, "Candidato rejeitado.")}>
                    Rejeitar
                  </button>
                </div>
              </div>
            )}
          </article>
        ))}
      </section>

      <section className="card" aria-label="Auditoria">
        <h2>Auditoria</h2>
        {(dados.auditoria ?? []).length === 0 && <p className="muted">Sem registros ainda.</p>}
        <ul>
          {(dados.auditoria ?? []).map((a, i) => (
            <li key={`${a.criadoEm}-${i}`}>
              {a.acao} · {a.detalhe} {a.atorNome ? `(${a.atorNome})` : ""}
            </li>
          ))}
        </ul>
        <p className="muted">Auditoria sem senha do portal, token ou cookie.</p>
      </section>
    </main>
  );
}
