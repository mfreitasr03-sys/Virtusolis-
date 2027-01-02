"use client";

import { useEffect, useRef, useState } from "react";
import { backupFileName, collectBackup } from "./backup";
import {
  cancelarRestauracao,
  confirmarRestauracao,
  exportarBackupCompartilhado,
  lerArquivoBackup,
  prepararRestauracao,
  TIPOS_BACKUP,
  type Conferencia,
  type TipoBackup,
} from "./backupCompartilhado";
import { BACKUP_DATA_TYPES } from "./localStore";
import { createSubmitGuard } from "./submitGuard";

const ROTULO_TIPO: Record<TipoBackup, string> = {
  rfqs: "RFQs",
  oportunidades: "Pipeline",
  workspace: "Workspace",
  autores: "Autores (id e nome)",
  vinculos: "Vínculos de autor restaurado",
  gestao90: "Gestão 90 dias",
  cotacoes: "Cotações",
  cotacoesHistorico: "Histórico de cotações",
  feedItens: "Feed Offshore (itens)",
  feedSalvos: "Feed Offshore (salvos e sinais)",
  inteligenciaOffshore: "Inteligência Offshore",
};

function baixarJson(conteudo: string, nome: string) {
  const blob = new Blob([conteudo], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = nome;
  link.click();
  // 60s: no iPhone o Safari pede confirmação antes de salvar, e descartar o
  // endereço cedo demais pode cancelar o download.
  window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

/** Seção de backup da tela própria; só ela roda no navegador. */
export default function BackupSection() {
  const [notice, setNotice] = useState("");
  const [administrador, setAdministrador] = useState<boolean | null>(null);
  const [erroIdentidade, setErroIdentidade] = useState(false);
  const [ocupado, setOcupado] = useState(false);
  const [restauracaoId, setRestauracaoId] = useState("");
  const [conferencia, setConferencia] = useState<Conferencia | null>(null);
  const [confirmacaoExtra, setConfirmacaoExtra] = useState(false);
  const trava = useRef(createSubmitGuard());
  const arquivoRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    let vivo = true;
    fetch("/api/eu", { cache: "no-store" })
      .then((resposta) => {
        if (!resposta.ok) throw new Error("identidade indisponível");
        return resposta.json();
      })
      .then((corpo: { estado?: string; pessoa?: { papel?: string } }) => {
        if (!vivo) return;
        if (corpo.estado !== "ok") {
          setErroIdentidade(true);
          return;
        }
        setAdministrador(corpo.pessoa?.papel === "administrador");
      })
      .catch(() => {
        if (vivo) setErroIdentidade(true);
      });
    return () => {
      vivo = false;
    };
  }, []);

  function exportBackupAntigo() {
    const result = collectBackup(new Date());
    if (!result.ok) {
      if (result.reason === "blocked") {
        setNotice("Não foi possível ler os dados salvos neste navegador (acesso bloqueado). Nenhum arquivo foi gerado.");
      } else if (result.reason === "only-corrupted") {
        const labels = result.ausentes.map((key) => BACKUP_DATA_TYPES[key]);
        setNotice(`Não há registros legíveis para exportar. Estão ilegíveis neste navegador: ${labels.join(", ")}. Nenhum arquivo foi gerado.`);
      } else {
        setNotice("Não há dados para exportar.");
      }
      return;
    }
    baixarJson(JSON.stringify(result.file, null, 2), backupFileName(new Date()));
    const leftOut = result.file.ausentes.map((key) => BACKUP_DATA_TYPES[key]);
    setNotice(
      leftOut.length
        ? `Arquivo de backup antigo gerado. Confira se ele foi salvo no aparelho. Ficaram de fora por estarem ilegíveis neste navegador: ${leftOut.join(", ")}. Isso ficou registrado no arquivo.`
        : "Arquivo de backup antigo gerado. Confira se ele foi salvo no aparelho.",
    );
  }

  async function exportarCompartilhado() {
    if (!trava.current.tryAcquire()) return;
    setOcupado(true);
    try {
      const resultado = await exportarBackupCompartilhado();
      if (!resultado.ok) {
        setNotice(resultado.aviso);
        return;
      }
      baixarJson(
        JSON.stringify(resultado.arquivo, null, 2),
        backupFileName(new Date()),
      );
      const totais = TIPOS_BACKUP.map(
        (tipo) => `${ROTULO_TIPO[tipo]}: ${resultado.arquivo.dados[tipo].length}`,
      ).join(" · ");
      setNotice(
        `Backup compartilhado gerado (${totais}). Confira se ele foi salvo no aparelho e guarde em local seguro: o arquivo contém dados da empresa.`,
      );
    } catch {
      setNotice("Não foi possível falar com o servidor. Nenhum arquivo foi gerado.");
    } finally {
      trava.current.release();
      setOcupado(false);
    }
  }

  async function escolherArquivo(arquivo: File | undefined) {
    if (!arquivo || !trava.current.tryAcquire()) return;
    setOcupado(true);
    setConferencia(null);
    setRestauracaoId("");
    setConfirmacaoExtra(false);
    try {
      const lido = lerArquivoBackup(await arquivo.text());
      if ("aviso" in lido) {
        setNotice(lido.aviso);
        return;
      }
      const preparada = await prepararRestauracao(lido, (parte, total) =>
        setNotice(`Enviando o arquivo para conferência: parte ${parte} de ${total}…`),
      );
      if ("aviso" in preparada) {
        setNotice(preparada.aviso);
        return;
      }
      setRestauracaoId(preparada.restauracaoId);
      setConferencia(preparada.conferencia);
      setNotice(
        preparada.conferencia.invalidos > 0
          ? "Conferência pronta: o arquivo tem itens inválidos e a restauração está bloqueada. Nada foi gravado."
          : "Conferência pronta. Confira os totais e confirme para restaurar; nada foi gravado ainda.",
      );
    } catch {
      setNotice("Não foi possível falar com o servidor. Nada foi restaurado.");
    } finally {
      trava.current.release();
      setOcupado(false);
      if (arquivoRef.current) arquivoRef.current.value = "";
    }
  }

  async function confirmar() {
    if (!restauracaoId || !trava.current.tryAcquire()) return;
    setOcupado(true);
    try {
      const resultado = await confirmarRestauracao(restauracaoId, confirmacaoExtra);
      setNotice(resultado.aviso);
      if (resultado.ok) {
        setConferencia(null);
        setRestauracaoId("");
      }
    } catch {
      setNotice(
        "A resposta se perdeu no caminho. Toque em Confirmar restauração de novo: repetir não duplica e o sistema informa se já foi concluída.",
      );
    } finally {
      trava.current.release();
      setOcupado(false);
    }
  }

  async function cancelar() {
    if (!restauracaoId || !trava.current.tryAcquire()) return;
    setOcupado(true);
    try {
      const resultado = await cancelarRestauracao(restauracaoId);
      setNotice(resultado.aviso);
      if (resultado.ok) {
        setConferencia(null);
        setRestauracaoId("");
      }
    } catch {
      setNotice("Não foi possível falar com o servidor para cancelar.");
    } finally {
      trava.current.release();
      setOcupado(false);
    }
  }

  return (
    <section id="backup" aria-label="Backup dos dados">
      <h2>Backup dos dados</h2>
      {administrador === false && (
        <p className="warn">Somente o administrador pode exportar ou restaurar o backup compartilhado.</p>
      )}
      {erroIdentidade && (
        <p className="warn">Não foi possível confirmar seu papel agora; o backup compartilhado fica indisponível até recarregar.</p>
      )}
      {administrador && (
        <article className="card">
          <h3>Backup compartilhado (administrador)</h3>
          <p>
            Exporta RFQs com texto completo, Pipeline, Workspace, Gestão 90 dias,
            Cotações com o histórico delas e os vínculos de autor restaurado
            do banco, incluindo apagados,
            autoria, datas e versões. Não leva e-mails,
            papéis nem a lista de pessoas: só id e nome de quem aparece como
            autor, editor ou quem apagou. A base de contas e contatos do
            Radar não entra neste backup: ela se recupera reimportando a
            planilha oficial no BD Radar. A tarefa pessoal Frictape não entra, por ser individual. Fila, candidatos e auditoria do Caçador também não entram: candidato aprovado já vive como RFQ no backup e pendente se recupera refazendo a busca. O arquivo contém dados da empresa
            e deve ser
            guardado em local seguro.
          </p>
          <p>
            Restaurar só acrescenta o que falta, pelo id: nunca sobrescreve
            nem apaga o que já está no banco. Item existente e diferente do
            arquivo é contado na conferência e não é alterado. O arquivo
            pode ter sido alterado à mão, então a autoria dele é exibida,
            mas não vale como prova; item restaurado fica marcado com quem
            restaurou e quando.
          </p>
          <div className="row-actions">
            <button
              type="button"
              className="btn primary"
              disabled={ocupado}
              onClick={() => void exportarCompartilhado()}
            >
              Exportar backup compartilhado
            </button>
            <label className="btn">
              Restaurar backup compartilhado
              <input
                ref={arquivoRef}
                type="file"
                accept="application/json,.json"
                disabled={ocupado}
                style={{ display: "none" }}
                onChange={(evento) => void escolherArquivo(evento.target.files?.[0])}
              />
            </label>
          </div>
          {conferencia && (
            <div>
              <h4>Conferência da restauração</h4>
              <ul>
                {TIPOS_BACKUP.map((tipo) => {
                  const totais = conferencia.totais[tipo];
                  return (
                    <li key={tipo}>
                      {ROTULO_TIPO[tipo]}: {totais.total} no arquivo ·{" "}
                      {totais.novos} novos · {totais.iguais} iguais ·{" "}
                      {totais.diferentes} diferentes (não serão alterados) ·{" "}
                      {totais.invalidos} inválidos
                      {totais.regraDiferente > 0
                        ? ` · ${totais.regraDiferente} com regra de negócio diferente da atual (valor do arquivo mantido)`
                        : ""}
                    </li>
                  );
                })}
              </ul>
              {conferencia.problemas?.map((problema) => (
                <p className="warn" key={problema}>{problema}</p>
              ))}
              {conferencia.seqRemanejados > 0 && (
                <p>
                  {conferencia.seqRemanejados} item(ns) do Workspace entram no
                  fim do canal, porque a posição original está ocupada.
                </p>
              )}
              <p>
                Estimativa de linhas gravadas:{" "}
                {conferencia.estimativaLinhasGravadas.toLocaleString("pt-BR")}.
              </p>
              {conferencia.exigeConfirmacaoExtra && (
                <label>
                  <input
                    type="checkbox"
                    checked={confirmacaoExtra}
                    onChange={(evento) => setConfirmacaoExtra(evento.target.checked)}
                  />{" "}
                  Entendo que esta restauração pode parar o sistema até 00:00
                  UTC por passar do limite diário do plano gratuito.
                </label>
              )}
              <div className="row-actions">
                <button
                  type="button"
                  className="btn primary"
                  disabled={
                    ocupado ||
                    conferencia.invalidos > 0 ||
                    (conferencia.exigeConfirmacaoExtra && !confirmacaoExtra)
                  }
                  onClick={() => void confirmar()}
                >
                  Confirmar restauração
                </button>
                <button
                  type="button"
                  className="btn"
                  disabled={ocupado}
                  onClick={() => void cancelar()}
                >
                  Cancelar restauração
                </button>
              </div>
            </div>
          )}
        </article>
      )}
      <article className="card">
        <p>
          Dados antigos deste navegador (mensagens e cards do Workspace de
          antes do banco) continuam só exportáveis, se existirem; esse
          arquivo antigo não entra na restauração compartilhada e os dados
          antigos não são apagados.
        </p>
        <div className="row-actions">
          <button type="button" className="btn" onClick={exportBackupAntigo}>
            Exportar backup antigo do navegador
          </button>
        </div>
      </article>
      {notice && <p className="warn">{notice}</p>}
    </section>
  );
}
