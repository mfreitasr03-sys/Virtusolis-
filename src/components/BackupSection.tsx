"use client";

import { useState } from "react";
import { backupFileName, collectBackup } from "./backup";
import { BACKUP_DATA_TYPES } from "./localStore";

/** Seção de backup do Dashboard; só ela roda no navegador. */
export default function BackupSection() {
  const [notice, setNotice] = useState("");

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

  return (
    <section aria-label="Backup dos dados">
      <h2>Backup dos dados</h2>
      <article className="card">
        <p>
          Até a etapa (4), o backup só exporta os dados antigos deste
          navegador, se existirem: mensagens e cards do Workspace de antes
          do banco. RFQs, Pipeline e o Workspace atual já estão no banco,
          compartilhados com a equipe, e não entram neste arquivo. Não há
          restauração nesta etapa, porque nada mais mostraria esses dados
          antigos; os dados antigos não são apagados. A base de contas e
          contatos não entra no backup.
        </p>
        <div className="row-actions">
          <button type="button" className="btn primary" onClick={exportBackup}>
            Exportar backup
          </button>
        </div>
        {notice && <p className="warn">{notice}</p>}
      </article>
    </section>
  );
}
