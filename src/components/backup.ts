import { CHANNELS } from "../domain/workspace";
import {
  BACKUP_DATA_TYPES,
  LOCAL_KEYS,
  readLocalDataRaw,
  type BackupDataKey,
  type LocalStorageLike,
} from "./localStore";

/**
 * Backup até a etapa (4): só exportar os dados antigos deste navegador
 * (mensagens e cards do Workspace de antes do banco), se existirem. Não há
 * restauração nesta etapa, porque nada mais mostraria esses dados; os
 * dados antigos não são apagados. Nada sai do sistema sozinho.
 */
const BACKUP_SYSTEM = "virtusolis-ai-hub";
const BACKUP_VERSION = 1;

type BackupData = Partial<Record<BackupDataKey, unknown[]>>;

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
 * `ausentes`, para ficar registrado no arquivo.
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
