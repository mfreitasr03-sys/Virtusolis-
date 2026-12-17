"use client";

import { useRef, useState } from "react";
import {
  applyRestore,
  backupFileName,
  collectBackup,
  parseBackupFile,
  restorePreview,
  ROTULOS_IGNORADOS,
  type BackupData,
  type RestorePreviewLine,
  type RestoreSnapshot,
} from "./backup";
import { BACKUP_DATA_TYPES, type BackupDataKey, type LocalDataKey } from "./localStore";

interface PendingRestore {
  dados: BackupData;
  ausentes: BackupDataKey[];
  ignorados: LocalDataKey[];
  lines: RestorePreviewLine[];
  snapshot: RestoreSnapshot;
}

/** Seção de backup do Dashboard; só ela roda no navegador. */
export default function BackupSection() {
  const [notice, setNotice] = useState("");
  const [pending, setPending] = useState<PendingRestore | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);

  function exportBackup() {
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
    const blob = new Blob([JSON.stringify(result.file, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = backupFileName(new Date());
    link.click();
    // 60s: no iPhone o Safari pede confirmação antes de salvar, e descartar o
    // endereço cedo demais pode cancelar o download.
    window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
    const leftOut = result.file.ausentes.map((key) => BACKUP_DATA_TYPES[key]);
    setNotice(
      leftOut.length
        ? `Arquivo de backup gerado. Confira se ele foi salvo no aparelho. Ficaram de fora por estarem ilegíveis neste navegador: ${leftOut.join(", ")}. Isso ficou registrado no arquivo.`
        : "Arquivo de backup gerado. Confira se ele foi salvo no aparelho.",
    );
  }

  async function chooseFile(file: File) {
    let text: string;
    try {
      text = await file.text();
    } catch {
      setPending(null);
      setNotice("Não foi possível ler o arquivo. Nada foi alterado.");
      return;
    }
    const parsed = parseBackupFile(text);
    if (!parsed.ok) {
      setPending(null);
      setNotice(parsed.error);
      return;
    }
    const preview = restorePreview(parsed.dados, parsed.ausentes);
    if (!preview.ok) {
      setPending(null);
      setNotice("Não foi possível ler os dados atuais neste navegador (acesso bloqueado). Nada foi alterado.");
      return;
    }
    setNotice("");
    setPending({ dados: parsed.dados, ausentes: parsed.ausentes, ignorados: parsed.ignorados, lines: preview.lines, snapshot: preview.snapshot });
  }

  function confirmRestore() {
    if (!pending) return;
    const result = applyRestore(pending.dados, undefined, pending.snapshot);
    if (!result.ok && result.reason === "changed") {
      const preview = restorePreview(pending.dados, pending.ausentes);
      if (!preview.ok) {
        setPending(null);
        setNotice("Não foi possível ler os dados atuais neste navegador (acesso bloqueado). Nada foi alterado.");
        return;
      }
      setPending({ ...pending, lines: preview.lines, snapshot: preview.snapshot });
      setNotice("Os dados mudaram desde a conferência. Confira de novo.");
      return;
    }
    const ignorados = pending.ignorados;
    setPending(null);
    if (result.ok) {
      setNotice(
        ignorados.length
          ? `Backup restaurado (mensagens e cards). Ignorados do arquivo antigo, porque hoje estão no banco: ${ignorados.map((key) => ROTULOS_IGNORADOS[key]).join(", ")}.`
          : "Backup restaurado. As telas já mostram os dados do arquivo.",
      );
    } else if (result.reason === "blocked") {
      setNotice("Não foi possível ler os dados atuais neste navegador (acesso bloqueado). Nada foi alterado.");
    } else if (result.reason === "rollback-failed") {
      setNotice("Não foi possível gravar nem desfazer por completo. Confira os dados nas telas antes de continuar.");
    } else {
      setNotice("Não foi possível gravar neste navegador. Os dados anteriores foram mantidos.");
    }
  }

  return (
    <section aria-label="Backup dos dados">
      <h2>Backup dos dados</h2>
      <article className="card">
        <p>
          Até a etapa (4), o backup cobre só o que ainda está neste navegador:
          mensagens e cards do Workspace. RFQs e Pipeline já estão no banco,
          compartilhados com a equipe, e não entram neste arquivo. Exporte e
          guarde onde quiser; restaurar substitui mensagens e cards pelos do
          arquivo. A base de contas e contatos não entra no backup.
        </p>
        <div className="row-actions">
          <button type="button" className="btn primary" onClick={exportBackup}>
            Exportar backup
          </button>
          <button type="button" className="btn" onClick={() => fileInput.current?.click()}>
            Restaurar backup
          </button>
          <input
            ref={fileInput}
            type="file"
            accept="application/json,.json"
            aria-label="Arquivo de backup para restaurar"
            hidden
            onChange={(event) => {
              const file = event.target.files?.[0];
              // Limpa a escolha para o mesmo arquivo poder ser escolhido de novo.
              event.target.value = "";
              if (file) void chooseFile(file);
            }}
          />
        </div>
        {pending && (
          <div>
            <p><strong>Confira antes de restaurar. Nada foi gravado ainda.</strong></p>
            <ul>
              {pending.lines.map((line) => (
                <li key={line.key}>
                  {line.inFile === null
                    ? `${line.label}: não veio no arquivo (estava ilegível na exportação) e não será alterado.`
                    : `${line.label}: ${line.inFile} no arquivo · ${
                        line.current === "ilegível"
                          ? "dado atual ilegível será substituído"
                          : `substitui ${line.current} atuais`
                      }.`}
                </li>
              ))}
            </ul>
            {pending.ignorados.length > 0 && (
              <p className="warn">
                Arquivo antigo: {pending.ignorados.map((key) => ROTULOS_IGNORADOS[key]).join(", ")}{" "}
                hoje estão no banco e serão ignorados nesta restauração. Só mensagens
                e cards serão restaurados.
              </p>
            )}
            <div className="row-actions">
              <button type="button" className="btn primary" onClick={confirmRestore}>
                Confirmar restauração
              </button>
              <button
                type="button"
                className="btn"
                onClick={() => {
                  setPending(null);
                  setNotice("Restauração cancelada. Nada foi alterado.");
                }}
              >
                Cancelar
              </button>
            </div>
          </div>
        )}
        {notice && <p className="warn">{notice}</p>}
      </article>
    </section>
  );
}
