import {
  BACKUP_DATA_TYPES,
  CHANNELS,
  LOCAL_KEYS,
  notifyLocalDataChanged,
  readLocalDataRaw,
  writeLocalRaw,
  type BackupDataKey,
  type LocalDataKey,
  type LocalStorageLike,
} from "./localStore";

/**
 * Backup do que ainda está no navegador (mensagens e cards do Workspace;
 * RFQs e Pipeline estão no banco e fora do backup até a etapa 4).
 * Exportar gera um arquivo JSON que o usuário guarda onde quiser;
 * restaurar valida o arquivo antes de gravar. Arquivo antigo com RFQs e
 * Pipeline restaura só mensagens e cards e avisa o que foi ignorado, sem
 * apagar os dados antigos do navegador. Nada sai do sistema sozinho.
 */
const BACKUP_SYSTEM = "virtusolis-ai-hub";
const BACKUP_VERSION = 1;

export type BackupData = Partial<Record<BackupDataKey, unknown[]>>;

interface BackupFile {
  sistema: string;
  versao: number;
  exportadoEm: string;
  dados: BackupData;
  /** Tipos que estavam ilegíveis na exportação e ficaram fora do arquivo. */
  ausentes: BackupDataKey[];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function stringFields(record: Record<string, unknown>, fields: string[]): string | null {
  for (const field of fields) {
    if (typeof record[field] !== "string") return `campo "${field}" ausente ou não é texto`;
  }
  return null;
}

/** Valida um registro; retorna o motivo da recusa ou null se estiver válido. */
function validateRecord(key: BackupDataKey, record: unknown): string | null {
  if (!isRecord(record)) return "registro não é um objeto";
  if (typeof record.id !== "string" || record.id === "") return 'campo "id" ausente ou vazio';
  switch (key) {
    case LOCAL_KEYS.messages: {
      const bad = stringFields(record, ["author", "text", "createdAt"]);
      if (bad) return bad;
      if (!(CHANNELS as readonly string[]).includes(record.channel as string)) {
        return 'campo "channel" não é um canal existente';
      }
      return null;
    }
    case LOCAL_KEYS.cards: {
      const bad = stringFields(record, ["title", "body", "createdAt"]);
      if (bad) return bad;
      if (!(CHANNELS as readonly string[]).includes(record.channel as string)) {
        return 'campo "channel" não é um canal existente';
      }
      return null;
    }
  }
}

/** Valida a lista de um tipo; retorna motivo com posição ou null se válida. */
function validateList(key: BackupDataKey, value: unknown): string | null {
  if (!Array.isArray(value)) return "não é uma lista de registros";
  const ids = new Set<string>();
  for (let i = 0; i < value.length; i++) {
    const bad = validateRecord(key, value[i]);
    if (bad) return `posição ${i + 1}: ${bad}`;
    const id = (value[i] as Record<string, unknown>).id as string;
    if (ids.has(id)) return `posição ${i + 1}: id repetido`;
    ids.add(id);
  }
  return null;
}

const BACKUP_ENTRIES = Object.entries(BACKUP_DATA_TYPES) as [BackupDataKey, string][];

function labelOf(key: BackupDataKey): string {
  return BACKUP_DATA_TYPES[key];
}

/** Nome do arquivo com a data local do aparelho, não UTC. */
export function backupFileName(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `virtusolis-backup-${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}.json`;
}

export type CollectResult =
  | { ok: true; file: BackupFile }
  | { ok: false; reason: "blocked" | "empty" }
  | { ok: false; reason: "only-corrupted"; ausentes: BackupDataKey[] };

/**
 * Monta o backup a partir do navegador. Leitura bloqueada não gera arquivo
 * (bloqueado não é vazio); tipo ilegível fica fora e é registrado em
 * `ausentes`, para a restauração não tocar nele.
 */
export function collectBackup(now: Date, storage?: LocalStorageLike): CollectResult {
  const dados: BackupData = {};
  const ausentes: BackupDataKey[] = [];
  let records = 0;
  for (const [key] of BACKUP_ENTRIES) {
    const read = readLocalDataRaw(key, storage);
    if (read.blocked) return { ok: false, reason: "blocked" };
    if (read.raw === null) {
      dados[key] = [];
      continue;
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(read.raw);
    } catch {
      ausentes.push(key);
      continue;
    }
    if (validateList(key, parsed)) {
      ausentes.push(key);
      continue;
    }
    dados[key] = parsed as unknown[];
    records += (parsed as unknown[]).length;
  }
  // Sem nenhum registro legível não há o que exportar: listas vazias dizem
  // "não há dados"; só corrompido avisa quais tipos estão ilegíveis.
  if (records === 0) {
    return ausentes.length
      ? { ok: false, reason: "only-corrupted", ausentes }
      : { ok: false, reason: "empty" };
  }
  return {
    ok: true,
    file: {
      sistema: BACKUP_SYSTEM,
      versao: BACKUP_VERSION,
      exportadoEm: now.toISOString(),
      dados,
      ausentes,
    },
  };
}

export type ParseResult =
  | { ok: true; dados: BackupData; ausentes: BackupDataKey[]; ignorados: LocalDataKey[] }
  | { ok: false; error: string };

/** Tipos de arquivo antigo que hoje moram no banco e são ignorados. */
const TIPOS_IGNORADOS: LocalDataKey[] = [LOCAL_KEYS.rfqs, LOCAL_KEYS.pipeline];
export const ROTULOS_IGNORADOS: Record<string, string> = {
  [LOCAL_KEYS.rfqs]: "RFQs manuais",
  [LOCAL_KEYS.pipeline]: "Oportunidades do Pipeline",
};

/** Valida o arquivo inteiro; um registro inválido recusa o arquivo todo. */
export function parseBackupFile(text: string): ParseResult {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return { ok: false, error: "Arquivo inválido: não é um JSON válido. Nada foi alterado." };
  }
  if (!isRecord(parsed) || parsed.sistema !== BACKUP_SYSTEM) {
    return { ok: false, error: "Arquivo de outro sistema: não é um backup do Virtusolis. Nada foi alterado." };
  }
  if (parsed.versao !== BACKUP_VERSION) {
    return { ok: false, error: "Versão de backup desconhecida. Nada foi alterado." };
  }
  if (!isRecord(parsed.dados) || !Array.isArray(parsed.ausentes)) {
    return { ok: false, error: "Arquivo inválido: estrutura de backup incompleta. Nada foi alterado." };
  }
  const known = new Set<string>(Object.keys(BACKUP_DATA_TYPES));
  const ignoradosSet = new Set<string>(TIPOS_IGNORADOS);
  const ausentes: BackupDataKey[] = [];
  const ignorados: LocalDataKey[] = [];
  for (const entry of parsed.ausentes) {
    if (typeof entry !== "string" || (!known.has(entry) && !ignoradosSet.has(entry))) {
      return { ok: false, error: "Arquivo inválido: lista de tipos ausentes incorreta. Nada foi alterado." };
    }
    if (ignoradosSet.has(entry)) {
      if (!ignorados.includes(entry as LocalDataKey)) ignorados.push(entry as LocalDataKey);
    } else if (!ausentes.includes(entry as BackupDataKey)) {
      ausentes.push(entry as BackupDataKey);
    } else {
      return { ok: false, error: "Arquivo inválido: lista de tipos ausentes incorreta. Nada foi alterado." };
    }
  }
  const dados: BackupData = {};
  for (const key of Object.keys(parsed.dados)) {
    if (ignoradosSet.has(key)) {
      // Arquivo antigo: RFQs e Pipeline hoje estão no banco; o conteúdo é
      // ignorado e os dados antigos do navegador ficam como estão.
      if (!ignorados.includes(key as LocalDataKey)) ignorados.push(key as LocalDataKey);
      continue;
    }
    if (!known.has(key)) {
      return { ok: false, error: "Arquivo inválido: contém um tipo de dado desconhecido. Nada foi alterado." };
    }
  }
  for (const [key] of BACKUP_ENTRIES) {
    const inData = key in parsed.dados;
    const inAbsent = ausentes.includes(key);
    if (inData === inAbsent) {
      return {
        ok: false,
        error: `Arquivo inválido: ${labelOf(key)} deveria estar nos dados ou nos ausentes, não nos dois nem em nenhum. Nada foi alterado.`,
      };
    }
    if (!inData) continue;
    const bad = validateList(key, parsed.dados[key]);
    if (bad) {
      return {
        ok: false,
        error: `Registro inválido em ${labelOf(key)}, ${bad}. O arquivo inteiro foi recusado e nada foi alterado.`,
      };
    }
    dados[key] = parsed.dados[key] as unknown[];
  }
  return { ok: true, dados, ausentes, ignorados };
}

export interface RestorePreviewLine {
  key: BackupDataKey;
  label: string;
  /** Itens no arquivo; null quando o tipo não veio no arquivo. */
  inFile: number | null;
  /** Itens atuais que serão substituídos; "ilegível" quando não dá para contar. */
  current: number | "ilegível";
}

/** Texto bruto de cada tipo no momento da prévia, para conferir na confirmação. */
export type RestoreSnapshot = Partial<Record<BackupDataKey, string | null>>;

/** Contagem para a tela de confirmação, sem gravar nada. */
export function restorePreview(
  dados: BackupData,
  ausentes: BackupDataKey[],
  storage?: LocalStorageLike,
):
  | { ok: true; lines: RestorePreviewLine[]; snapshot: RestoreSnapshot }
  | { ok: false; reason: "blocked" } {
  const lines: RestorePreviewLine[] = [];
  const snapshot = {} as RestoreSnapshot;
  for (const [key, label] of BACKUP_ENTRIES) {
    const read = readLocalDataRaw(key, storage);
    if (read.blocked) return { ok: false, reason: "blocked" };
    snapshot[key] = read.raw;
    let current: number | "ilegível" = 0;
    if (read.raw !== null) {
      try {
        const parsed: unknown = JSON.parse(read.raw);
        current = Array.isArray(parsed) ? parsed.length : "ilegível";
      } catch {
        current = "ilegível";
      }
    }
    lines.push({
      key,
      label,
      inFile: ausentes.includes(key) ? null : (dados[key]?.length ?? 0),
      current,
    });
  }
  return { ok: true, lines, snapshot };
}

export type RestoreResult =
  | { ok: true }
  | { ok: false; reason: "blocked" | "changed" | "write-failed" | "rollback-failed" };

/**
 * Substitui os tipos presentes no arquivo, tudo ou nada: guarda o texto
 * bruto original de cada tipo (inclusive o que não existia) e, se uma
 * gravação falhar no meio, remove primeiro o que foi gravado de novo e só
 * depois regrava o original, para não faltar espaço.
 */
export function applyRestore(
  dados: BackupData,
  storage?: LocalStorageLike,
  snapshot?: RestoreSnapshot,
): RestoreResult {
  const keys = BACKUP_ENTRIES.map(([key]) => key).filter((key) => key in dados);
  const originals = new Map<BackupDataKey, string | null>();
  for (const key of keys) {
    const read = readLocalDataRaw(key, storage);
    if (read.blocked) return { ok: false, reason: "blocked" };
    // Outra aba pode ter editado desde a prévia: não sobrescrever sem nova
    // conferência do que será substituído.
    if (snapshot && read.raw !== snapshot[key]) return { ok: false, reason: "changed" };
    originals.set(key, read.raw);
  }
  const written: BackupDataKey[] = [];
  for (const key of keys) {
    if (!writeLocalRaw(key, JSON.stringify(dados[key]), storage)) {
      let rollbackOk = true;
      for (const done of written) {
        if (!writeLocalRaw(done, null, storage)) rollbackOk = false;
      }
      for (const done of written) {
        const original = originals.get(done) ?? null;
        if (original !== null && !writeLocalRaw(done, original, storage)) rollbackOk = false;
      }
      if (!storage) for (const done of written) notifyLocalDataChanged(done);
      return { ok: false, reason: rollbackOk ? "write-failed" : "rollback-failed" };
    }
    written.push(key);
  }
  if (!storage) for (const key of written) notifyLocalDataChanged(key);
  return { ok: true };
}
