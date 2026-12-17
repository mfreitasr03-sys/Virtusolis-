import { PIPELINE_STAGES } from "../domain/types";
import {
  CHANNELS,
  LOCAL_DATA_TYPES,
  LOCAL_KEYS,
  notifyLocalDataChanged,
  readLocalDataRaw,
  writeLocalRaw,
  type LocalDataKey,
  type LocalStorageLike,
} from "./localStore";

/**
 * Backup dos dados salvos no navegador: exportar gera um arquivo JSON que o
 * usuário guarda onde quiser; restaurar valida o arquivo inteiro antes de
 * gravar qualquer coisa. Nada sai do sistema sozinho.
 */
const BACKUP_SYSTEM = "virtusolis-ai-hub";
const BACKUP_VERSION = 1;

export type BackupData = Partial<Record<LocalDataKey, unknown[]>>;

interface BackupFile {
  sistema: string;
  versao: number;
  exportadoEm: string;
  dados: BackupData;
  /** Tipos que estavam ilegíveis na exportação e ficaram fora do arquivo. */
  ausentes: LocalDataKey[];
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
function validateRecord(key: LocalDataKey, record: unknown): string | null {
  if (!isRecord(record)) return "registro não é um objeto";
  if (typeof record.id !== "string" || record.id === "") return 'campo "id" ausente ou vazio';
  switch (key) {
    case LOCAL_KEYS.rfqs: {
      const bad = stringFields(record, ["accountName", "title", "processRef", "deadline", "text", "createdAt"]);
      if (bad) return bad;
      if (!Array.isArray(record.products) || record.products.some((p) => typeof p !== "string")) {
        return 'campo "products" não é uma lista de textos';
      }
      return null;
    }
    case LOCAL_KEYS.pipeline: {
      const bad = stringFields(record, ["accountName", "title"]);
      if (bad) return bad;
      if (!(PIPELINE_STAGES as readonly string[]).includes(record.stage as string)) {
        return 'campo "stage" não é uma etapa conhecida';
      }
      if (record.valueBrl !== null && (typeof record.valueBrl !== "number" || !Number.isFinite(record.valueBrl))) {
        return 'campo "valueBrl" não é número nem vazio';
      }
      if (
        record.probability !== null &&
        (typeof record.probability !== "number" || record.probability < 0 || record.probability > 1)
      ) {
        return 'campo "probability" fora do intervalo de 0 a 1';
      }
      if (typeof record.exclusiveFrictape !== "boolean") {
        return 'campo "exclusiveFrictape" não é verdadeiro/falso';
      }
      for (const optional of ["nextAction", "followUpDate"]) {
        if (record[optional] !== undefined && typeof record[optional] !== "string") {
          return `campo "${optional}" não é texto`;
        }
      }
      return null;
    }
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
function validateList(key: LocalDataKey, value: unknown): string | null {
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

const LOCAL_DATA_ENTRIES = Object.entries(LOCAL_DATA_TYPES) as [LocalDataKey, string][];

function labelOf(key: LocalDataKey): string {
  return LOCAL_DATA_TYPES[key];
}

/** Nome do arquivo com a data local do aparelho, não UTC. */
export function backupFileName(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `virtusolis-backup-${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}.json`;
}

export type CollectResult =
  | { ok: true; file: BackupFile }
  | { ok: false; reason: "blocked" | "empty" }
  | { ok: false; reason: "only-corrupted"; ausentes: LocalDataKey[] };

/**
 * Monta o backup a partir do navegador. Leitura bloqueada não gera arquivo
 * (bloqueado não é vazio); tipo ilegível fica fora e é registrado em
 * `ausentes`, para a restauração não tocar nele.
 */
export function collectBackup(now: Date, storage?: LocalStorageLike): CollectResult {
  const dados: BackupData = {};
  const ausentes: LocalDataKey[] = [];
  let records = 0;
  for (const [key] of LOCAL_DATA_ENTRIES) {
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
  | { ok: true; dados: BackupData; ausentes: LocalDataKey[] }
  | { ok: false; error: string };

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
  const known = new Set<string>(Object.keys(LOCAL_DATA_TYPES));
  const ausentes: LocalDataKey[] = [];
  for (const entry of parsed.ausentes) {
    if (typeof entry !== "string" || !known.has(entry) || ausentes.includes(entry as LocalDataKey)) {
      return { ok: false, error: "Arquivo inválido: lista de tipos ausentes incorreta. Nada foi alterado." };
    }
    ausentes.push(entry as LocalDataKey);
  }
  const dados: BackupData = {};
  for (const key of Object.keys(parsed.dados)) {
    if (!known.has(key)) {
      return { ok: false, error: "Arquivo inválido: contém um tipo de dado desconhecido. Nada foi alterado." };
    }
  }
  for (const [key] of LOCAL_DATA_ENTRIES) {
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
  return { ok: true, dados, ausentes };
}

export interface RestorePreviewLine {
  key: LocalDataKey;
  label: string;
  /** Itens no arquivo; null quando o tipo não veio no arquivo. */
  inFile: number | null;
  /** Itens atuais que serão substituídos; "ilegível" quando não dá para contar. */
  current: number | "ilegível";
}

/** Texto bruto de cada tipo no momento da prévia, para conferir na confirmação. */
export type RestoreSnapshot = Record<LocalDataKey, string | null>;

/** Contagem para a tela de confirmação, sem gravar nada. */
export function restorePreview(
  dados: BackupData,
  ausentes: LocalDataKey[],
  storage?: LocalStorageLike,
):
  | { ok: true; lines: RestorePreviewLine[]; snapshot: RestoreSnapshot }
  | { ok: false; reason: "blocked" } {
  const lines: RestorePreviewLine[] = [];
  const snapshot = {} as RestoreSnapshot;
  for (const [key, label] of LOCAL_DATA_ENTRIES) {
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
  const keys = LOCAL_DATA_ENTRIES.map(([key]) => key).filter((key) => key in dados);
  const originals = new Map<LocalDataKey, string | null>();
  for (const key of keys) {
    const read = readLocalDataRaw(key, storage);
    if (read.blocked) return { ok: false, reason: "blocked" };
    // Outra aba pode ter editado desde a prévia: não sobrescrever sem nova
    // conferência do que será substituído.
    if (snapshot && read.raw !== snapshot[key]) return { ok: false, reason: "changed" };
    originals.set(key, read.raw);
  }
  const written: LocalDataKey[] = [];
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
