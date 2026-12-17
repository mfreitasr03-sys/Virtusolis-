"use client";

import { useCallback, useState, useSyncExternalStore } from "react";

/** Persistência local da Etapa 1 (navegador). Banco real entra com gate. */
export interface LocalStorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem?(key: string): void;
}

/**
 * Tipos de dado salvos no navegador, em um lugar só: as telas gravam por
 * estas chaves e o backup exporta/restaura exatamente esta lista, para um
 * tipo novo não ficar fora do backup sem ninguém perceber.
 */
export const LOCAL_KEYS = {
  rfqs: "rfqs-manuais",
  pipeline: "pipeline",
  messages: "workspace-messages",
  cards: "workspace-cards",
} as const;

export type LocalDataKey = (typeof LOCAL_KEYS)[keyof typeof LOCAL_KEYS];

export const LOCAL_DATA_TYPES: { key: LocalDataKey; label: string }[] = [
  { key: LOCAL_KEYS.rfqs, label: "RFQs manuais" },
  { key: LOCAL_KEYS.pipeline, label: "Oportunidades do Pipeline" },
  { key: LOCAL_KEYS.messages, label: "Mensagens do Workspace" },
  { key: LOCAL_KEYS.cards, label: "Cards do Workspace" },
];

/**
 * Única rotina de leitura bruta: qualquer falha vira null, inclusive o
 * próprio acesso a window.localStorage lançar (SecurityError).
 */
function readLocalRaw(key: string, storage?: LocalStorageLike): string | null {
  const result = readLocalDataRaw(key, storage);
  return result.blocked ? null : result.raw;
}

/**
 * Leitura bruta distinguindo acesso bloqueado de ausência de dado: para o
 * backup, bloqueado não pode parecer vazio.
 */
export function readLocalDataRaw(
  key: string,
  storage?: LocalStorageLike,
): { blocked: true } | { blocked: false; raw: string | null } {
  try {
    return { blocked: false, raw: (storage ?? window.localStorage).getItem(`virtusolis:${key}`) };
  } catch {
    return { blocked: true };
  }
}

/** Grava texto bruto; null remove a chave. Retorna true só se gravou/removeu. */
export function writeLocalRaw(
  key: string,
  raw: string | null,
  storage?: LocalStorageLike,
): boolean {
  try {
    const target = storage ?? window.localStorage;
    if (raw === null) {
      if (!target.removeItem) return false;
      target.removeItem(`virtusolis:${key}`);
    } else {
      target.setItem(`virtusolis:${key}`, raw);
    }
    return true;
  } catch {
    return false;
  }
}

function parseLocalRaw<T>(raw: string | null, fallback: T): T {
  try {
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

export function loadLocal<T>(
  key: string,
  fallback: T,
  storage?: LocalStorageLike,
): T {
  return parseLocalRaw(readLocalRaw(key, storage), fallback);
}

/** Retorna true só se gravou; a tela só confirma nesse caso. */
export function saveLocal<T>(
  key: string,
  value: T,
  storage?: LocalStorageLike,
): boolean {
  try {
    (storage ?? window.localStorage).setItem(`virtusolis:${key}`, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}

export interface SharedCard {
  id: string;
  channel: string;
  title: string;
  body: string;
  createdAt: string;
}

export function shareToWorkspace(channel: string, title: string, body: string): boolean {
  const cards = loadLocal<SharedCard[]>(LOCAL_KEYS.cards, []);
  cards.unshift({
    id: `card-${crypto.randomUUID()}`,
    channel,
    title,
    body,
    createdAt: new Date().toISOString(),
  });
  const saved = saveLocal(LOCAL_KEYS.cards, cards);
  if (saved) notifyLocalDataChanged(LOCAL_KEYS.cards);
  return saved;
}

export const CHANNELS = [
  "#geral-virtusolis",
  "#cotacoes-rfq",
  "#comex-importacao",
  "#bd-operadoras",
] as const;

const cache = new Map<string, { raw: string | null; value: unknown }>();

/** Avisa as telas montadas que o dado local mudou por fora (restauração). */
export function notifyLocalDataChanged(key: string): void {
  cache.delete(key);
  window.dispatchEvent(new Event(`virtusolis:${key}`));
}

function snapshot<T>(key: string, fallback: T): T {
  const raw = readLocalRaw(key);
  const hit = cache.get(key);
  if (hit && hit.raw === raw) return hit.value as T;
  const value = parseLocalRaw(raw, fallback);
  cache.set(key, { raw, value });
  return value;
}

/**
 * Estado persistido em localStorage, sem efeito de sincronização.
 * O setter retorna se a gravação funcionou.
 */
export function useLocalState<T>(key: string, fallback: T): [T, (next: T) => boolean] {
  const value = useSyncExternalStore(
    (onChange) => {
      window.addEventListener("storage", onChange);
      window.addEventListener(`virtusolis:${key}`, onChange);
      return () => {
        window.removeEventListener("storage", onChange);
        window.removeEventListener(`virtusolis:${key}`, onChange);
      };
    },
    () => snapshot(key, fallback),
    () => fallback,
  );
  // Cache e evento só mudam se a gravação funcionou; falha mantém o antes.
  const setValue = (next: T): boolean => {
    if (!saveLocal(key, next)) return false;
    cache.set(key, { raw: readLocalRaw(key), value: next });
    window.dispatchEvent(new Event(`virtusolis:${key}`));
    return true;
  };
  return [value, setValue];
}

/**
 * Parâmetro da URL como valor inicial, lido uma única vez quando a tela
 * abre: reler a URL a cada renderização apagaria os campos ao clicar no
 * menu da própria tela, que remove os parâmetros. Congelar logo após a
 * abertura evita erro de hidratação no link direto e não guarda a URL da
 * tela anterior ao chegar por Link.
 */
export function useInitialParam(param: string): string {
  const [store] = useState<{ frozen: string | null }>(() => ({ frozen: null }));
  const read = useCallback(
    () => new URLSearchParams(window.location.search).get(param) ?? "",
    [param],
  );
  const subscribe = useCallback(
    (onChange: () => void) => {
      const timer = window.setTimeout(() => {
        store.frozen = read();
        onChange();
      }, 0);
      return () => window.clearTimeout(timer);
    },
    [read, store],
  );
  const getSnapshot = useCallback(() => store.frozen ?? read(), [read, store]);
  return useSyncExternalStore(subscribe, getSnapshot, () => "");
}

/**
 * Campo pré-preenchido por parâmetro: o parâmetro só dá o valor inicial;
 * depois o usuário manda no campo, inclusive apagando.
 */
export function useInitialParamField(param: string): [string, (next: string) => void] {
  const initial = useInitialParam(param);
  const [input, setInput] = useState<string | null>(null);
  return [input ?? initial, setInput];
}

/** Campo Conta: ?conta= só preenche o valor inicial. */
export function useAccountNameField(): [string, (next: string) => void] {
  return useInitialParamField("conta");
}
