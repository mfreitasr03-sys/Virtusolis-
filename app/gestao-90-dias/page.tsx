"use client";

import { useEffect, useState } from "react";
import {
  CRITERIOS_90, type Gestao90, type TarefaPessoal90,
} from "../../src/domain/gestao90";

interface Resposta {
  gestao?: Gestao90; versao?: number;
  score?: { score: number | null; pesoAvaliado: number; meta: number; atingiuMeta: boolean };
  tarefaPessoal?: TarefaPessoal90; tarefaVersao?: number; erro?: string;
}
const numero = (valor: string) => valor === "" || !Number.isFinite(Number(valor)) ? null : Number(valor);

export default function Gestao90Page() {
  const [gestao, setGestao] = useState<Gestao90 | null>(null);
  const [versao, setVersao] = useState(0);
  const [score, setScore] = useState<Resposta["score"]>();
  const [tarefa, setTarefa] = useState<TarefaPessoal90 | null>(null);
  const [tarefaVersao, setTarefaVersao] = useState(0);
  const [aviso, setAviso] = useState("Carregando Gestão 90 dias…");
  const [salvando, setSalvando] = useState(false);

  useEffect(() => {
    fetch("/api/gestao-90", { cache: "no-store" })
      .then(async (r) => ({ status: r.status, corpo: await r.json() as Resposta }))
      .then(({ status, corpo }) => {
        if (status !== 200 || !corpo.gestao) {
          setAviso(corpo.erro ?? "Gestão dos 90 dias indisponível para o seu papel.");
          return;
        }
        setGestao(corpo.gestao); setVersao(corpo.versao ?? 0); setScore(corpo.score);
        setTarefa(corpo.tarefaPessoal ?? null); setTarefaVersao(corpo.tarefaVersao ?? 0);
        setAviso("");
      })
      .catch(() => setAviso("Não foi possível carregar a Gestão 90 dias."));
  }, []);

  async function salvar() {
    if (!gestao || salvando) return;
    setSalvando(true);
    try {
      const r = await fetch("/api/gestao-90", {
        method: "PUT", headers: { "content-type": "application/json" },
        body: JSON.stringify({ gestao, versao }),
      });
      const corpo = await r.json() as Resposta;
      if (!r.ok || !corpo.gestao) { setAviso(corpo.erro ?? "Não foi possível gravar."); return; }
      setGestao(corpo.gestao); setVersao(corpo.versao ?? versao + 1); setScore(corpo.score);
      setAviso("Gestão 90 dias gravada.");
    } catch { setAviso("Não foi possível falar com o servidor. Nada foi gravado."); }
    finally { setSalvando(false); }
  }

  async function salvarTarefa() {
    if (!tarefa || salvando) return;
    setSalvando(true);
    try {
      const r = await fetch("/api/gestao-90/tarefa-pessoal", {
        method: "PUT", headers: { "content-type": "application/json" },
        body: JSON.stringify({ tarefa, versao: tarefaVersao }),
      });
      const corpo = await r.json() as Resposta;
      if (!r.ok || !corpo.tarefaPessoal) { setAviso(corpo.erro ?? "Não foi possível gravar a tarefa."); return; }
      setTarefa(corpo.tarefaPessoal); setTarefaVersao(corpo.tarefaVersao ?? tarefaVersao + 1);
      setAviso("Tarefa pessoal gravada. Só você vê.");
    } catch { setAviso("Não foi possível falar com o servidor. Nada foi gravado."); }
    finally { setSalvando(false); }
  }

  if (!gestao) {
    return <main><header className="top"><h1>Gestão 90 dias</h1><p>{aviso}</p></header></main>;
  }
  const atualizar = (novo: Gestao90) => setGestao(novo);

  return (
    <main className="gestao90">
      <header className="top">
        <h1>Gestão 90 dias</h1>
        <p>Meta individual do Coordenador Comercial · acesso só do administrador e da diretora · meta mínima {score?.meta ?? 80}%</p>
      </header>
      {aviso && <p className="warn" role="status">{aviso}</p>}
      <section className="grid" aria-label="Resumo dos 90 dias">
        <article className="card"><h2>Score atual</h2><p className="gestao90-score">{score?.score === null || score?.score === undefined ? "— / 100" : `${score.score} / 100`}</p><p className="muted">{score?.pesoAvaliado ?? 0}% dos pesos avaliados. Sem nota em todos os critérios, não há score final.</p></article>
        <article className="card"><h2>Baseline</h2><p>{gestao.baseline.fonteUnica ? gestao.baseline.fonteUnica : "Fonte única a definir"}</p><p className="muted">CRM, ERP e tributário continuam oficiais; aqui não há integração nem cadastro duplicado.</p></article>
      </section>

      <section className="card card-top-space">
        <h2>Scorecard da avaliação ponderada</h2>
        <div className="stack">
          {CRITERIOS_90.map((criterio) => (
            <div className="gestao90-linha" key={criterio.id}>
              <strong>{criterio.rotulo} · {criterio.peso}%</strong>
              <label>Nota 0 a 100
                <input type="number" min="0" max="100" value={gestao.criterios[criterio.id].nota ?? ""}
                  onChange={(e) => atualizar({ ...gestao, criterios: { ...gestao.criterios, [criterio.id]: { ...gestao.criterios[criterio.id], nota: numero(e.target.value) } } })} />
              </label>
              <label>Evidência
                <input value={gestao.criterios[criterio.id].evidencia}
                  onChange={(e) => atualizar({ ...gestao, criterios: { ...gestao.criterios, [criterio.id]: { ...gestao.criterios[criterio.id], evidencia: e.target.value } } })} />
              </label>
            </div>
          ))}
        </div>
      </section>

      <section className="card card-top-space">
        <h2>Plano 30 / 60 / 90</h2>
        <div className="stack">
          {gestao.entregas.map((entrega, indice) => (
            <div className="gestao90-linha" key={entrega.id}>
              <strong>{entrega.marco} dias</strong>
              <label>Entrega<input value={entrega.titulo} onChange={(e) => {
                const entregas = [...gestao.entregas]; entregas[indice] = { ...entrega, titulo: e.target.value }; atualizar({ ...gestao, entregas });
              }} /></label>
              <label>Responsável<input value={entrega.responsavel} onChange={(e) => {
                const entregas = [...gestao.entregas]; entregas[indice] = { ...entrega, responsavel: e.target.value }; atualizar({ ...gestao, entregas });
              }} /></label>
              <label>Prazo<input type="date" value={entrega.prazo} onChange={(e) => {
                const entregas = [...gestao.entregas]; entregas[indice] = { ...entrega, prazo: e.target.value }; atualizar({ ...gestao, entregas });
              }} /></label>
              <label>Status<select value={entrega.status} onChange={(e) => {
                const entregas = [...gestao.entregas]; entregas[indice] = { ...entrega, status: e.target.value as typeof entrega.status }; atualizar({ ...gestao, entregas });
              }}><option value="pendente">Pendente</option><option value="em-andamento">Em andamento</option><option value="concluida">Concluída</option></select></label>
              <label>Evidência<input value={entrega.evidencia} onChange={(e) => {
                const entregas = [...gestao.entregas]; entregas[indice] = { ...entrega, evidencia: e.target.value }; atualizar({ ...gestao, entregas });
              }} /></label>
              <button type="button" className="btn" onClick={() => atualizar({ ...gestao, entregas: gestao.entregas.filter((_, i) => i !== indice) })}>Remover entrega</button>
            </div>
          ))}
        </div>
        <div className="row-actions">
          {([30, 60, 90] as const).map((marco) => (
            <button key={marco} type="button" className="btn" onClick={() => atualizar({ ...gestao, entregas: [...gestao.entregas, {
              id: `entrega-${crypto.randomUUID()}`, marco, titulo: "Nova entrega", responsavel: "", prazo: "", status: "pendente", evidencia: "",
            }] })}>Adicionar entrega {marco} dias</button>
          ))}
        </div>
      </section>

      <section className="grid card-top-space">
        <article className="card stack">
          <h2>Baseline de indicadores</h2>
          <label>Prazo médio de proposta (dias)<input type="number" min="0" value={gestao.baseline.prazoPropostaDias ?? ""} onChange={(e) => atualizar({ ...gestao, baseline: { ...gestao.baseline, prazoPropostaDias: numero(e.target.value) } })} /></label>
          <label>Taxa de conversão (%)<input type="number" min="0" max="100" value={gestao.baseline.taxaConversaoPct ?? ""} onChange={(e) => atualizar({ ...gestao, baseline: { ...gestao.baseline, taxaConversaoPct: numero(e.target.value) } })} /></label>
          <label>Fonte única<input value={gestao.baseline.fonteUnica} placeholder="CRM, ERP ou registro aqui" onChange={(e) => atualizar({ ...gestao, baseline: { ...gestao.baseline, fonteUnica: e.target.value } })} /></label>
          <label>Período da baseline<input value={gestao.baseline.periodo} onChange={(e) => atualizar({ ...gestao, baseline: { ...gestao.baseline, periodo: e.target.value } })} /></label>
        </article>
        <article className="card stack">
          <h2>Rotina semanal + qualidade do CRM</h2>
          <label>Dia da reunião<input value={gestao.rotina.diaReuniao} onChange={(e) => atualizar({ ...gestao, rotina: { ...gestao.rotina, diaReuniao: e.target.value } })} /></label>
          <label>Pauta<textarea value={gestao.rotina.pauta} onChange={(e) => atualizar({ ...gestao, rotina: { ...gestao.rotina, pauta: e.target.value } })} /></label>
          <label>Qualidade do CRM<textarea value={gestao.rotina.qualidadeCrm} onChange={(e) => atualizar({ ...gestao, rotina: { ...gestao.rotina, qualidadeCrm: e.target.value } })} /></label>
        </article>
      </section>

      <section className="card card-top-space">
        <h2>Handoff Comercial → Compras</h2>
        <div className="stack">
          {gestao.handoffs.map((handoff, indice) => (
            <div className="gestao90-linha" key={handoff.id}>
              <label>Demanda<input value={handoff.demanda} onChange={(e) => {
                const handoffs = [...gestao.handoffs]; handoffs[indice] = { ...handoff, demanda: e.target.value }; atualizar({ ...gestao, handoffs });
              }} /></label>
              <label>Responsável Comercial<input value={handoff.responsavelComercial} onChange={(e) => {
                const handoffs = [...gestao.handoffs]; handoffs[indice] = { ...handoff, responsavelComercial: e.target.value }; atualizar({ ...gestao, handoffs });
              }} /></label>
              <label>Responsável Compras<input value={handoff.responsavelCompras} onChange={(e) => {
                const handoffs = [...gestao.handoffs]; handoffs[indice] = { ...handoff, responsavelCompras: e.target.value }; atualizar({ ...gestao, handoffs });
              }} /></label>
              <label>Etapa<select value={handoff.etapa} onChange={(e) => {
                const handoffs = [...gestao.handoffs]; handoffs[indice] = { ...handoff, etapa: e.target.value as typeof handoff.etapa }; atualizar({ ...gestao, handoffs });
              }}><option value="solicitada">Solicitada</option><option value="em-cotacao">Em cotação</option><option value="devolvida">Devolvida</option><option value="concluida">Concluída</option></select></label>
              <label>SLA (horas)<input type="number" min="0" value={handoff.slaHoras ?? ""} onChange={(e) => {
                const handoffs = [...gestao.handoffs]; handoffs[indice] = { ...handoff, slaHoras: numero(e.target.value) }; atualizar({ ...gestao, handoffs });
              }} /></label>
              <label>Prazo<input type="date" value={handoff.prazo} onChange={(e) => {
                const handoffs = [...gestao.handoffs]; handoffs[indice] = { ...handoff, prazo: e.target.value }; atualizar({ ...gestao, handoffs });
              }} /></label>
              <label>Motivo da devolução<input value={handoff.devolucaoMotivo} onChange={(e) => {
                const handoffs = [...gestao.handoffs]; handoffs[indice] = { ...handoff, devolucaoMotivo: e.target.value }; atualizar({ ...gestao, handoffs });
              }} /></label>
              <button type="button" className="btn" onClick={() => atualizar({ ...gestao, handoffs: gestao.handoffs.filter((_, i) => i !== indice) })}>Remover handoff</button>
            </div>
          ))}
          {gestao.handoffs.length === 0 && <p className="muted">Nenhum handoff registrado. Demanda qualificada entra aqui com responsável, SLA e devolução motivada.</p>}
        </div>
        <button type="button" className="btn" onClick={() => atualizar({ ...gestao, handoffs: [...gestao.handoffs, {
          id: `handoff-${crypto.randomUUID()}`, demanda: "Nova demanda", responsavelComercial: "", responsavelCompras: "",
          etapa: "solicitada", slaHoras: null, prazo: "", devolucaoMotivo: "",
        }] })}>Adicionar handoff</button>
      </section>

      <div className="row-actions card-top-space">
        <button type="button" className="btn primary" disabled={salvando} onClick={() => void salvar()}>Gravar Gestão 90 dias</button>
      </div>

      {tarefa && (
        <section className="card card-top-space stack" aria-label="Minha tarefa individual Frictape">
          <h2>Minha tarefa individual — Frictape</h2>
          <p className="muted">Só a sua conta de administrador vê esta tarefa e o certificado. A diretora vê a nota e a evidência do critério no scorecard, não esta tarefa nem o certificado.</p>
          <label>Título<input value={tarefa.titulo} onChange={(e) => setTarefa({ ...tarefa, titulo: e.target.value })} /></label>
          <label>Percentual concluído<input type="number" min="0" max="100" value={tarefa.percentual ?? ""} onChange={(e) => setTarefa({ ...tarefa, percentual: numero(e.target.value) })} /></label>
          <label>Prazo<input type="date" value={tarefa.prazo} onChange={(e) => setTarefa({ ...tarefa, prazo: e.target.value })} /></label>
          <label>Certificado<input value={tarefa.certificado} onChange={(e) => setTarefa({ ...tarefa, certificado: e.target.value })} /></label>
          <label>Anotação<textarea value={tarefa.anotacao} onChange={(e) => setTarefa({ ...tarefa, anotacao: e.target.value })} /></label>
          <button type="button" className="btn primary" disabled={salvando} onClick={() => void salvarTarefa()}>Gravar minha tarefa</button>
        </section>
      )}
    </main>
  );
}
