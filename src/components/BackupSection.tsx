"use client";

import { useRef, useState } from "react";
import {
  applyRestore,
  backupFileName,
  collectBackup,
  parseBackupFile,
  restorePreview,
  type BackupData,
  type RestorePreviewLine,
} from "./backup";
import { LOCAL_DATA_TYPES } from "./localStore";

interface PendingRestore {
  dados: BackupData;
  lines: RestorePreviewLine[];
}

/** Seção de backup do Dashboard; só ela roda no navegador. */
export default function BackupSection() {
  const [notice, setNotice] = useState("");
  const [pending, setPending] = useState<PendingRestore | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);

  function exportBackup() {
    const result = collectBackup(new Date());
    if (!result.ok) {
      setNotice(
        result.reason === "blocked"
          ? "Não foi possível ler os dados salvos neste navegador (acesso bloqueado). Nenhum arquivo foi gerado."
          : "Não há dados para exportar.",
      );
      return;
    }
    const blob = new Blob([JSON.stringify(result.file, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = backupFileName(new Date());
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    const leftOut = result.file.ausentes.map(
      (key) => LOCAL_DATA_TYPES.find((type) => type.key === key)?.label ?? key,
    );
    setNotice(
      leftOut.length
        ? `Backup exportado. Ficaram de fora por estarem ilegíveis neste navegador: ${leftOut.join(", ")}. Isso ficou registrado no arquivo.`
        : "Backup exportado.",
    );
  }

  async function chooseFile(file: File) {
    const parsed = parseBackupFile(await file.text());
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
    setPending({ dados: parsed.dados, lines: preview.lines });
  }

  function confirmRestore() {
    if (!pending) return;
    const result = applyRestore(pending.dados);
    setPending(null);
    if (result.ok) {
      setNotice("Backup restaurado. As telas já mostram os dados do arquivo.");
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
          RFQs, Pipeline, mensagens e cards do Workspace ficam só neste navegador.
          Exporte um arquivo de backup e guarde onde quiser; restaurar substitui
          os dados atuais pelos do arquivo. A base de contas e contatos não entra
          no backup.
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
                          : `${line.current} atual(is) será(ão) substituído(s)`
                      }.`}
                </li>
              ))}
            </ul>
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
