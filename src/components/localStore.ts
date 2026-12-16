"use client";

import { useState, useSyncExternalStore } from "react";

/** Persistência local da Etapa 1 (navegador). Banco real entra com gate. */
export interface LocalStorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

/**
 * Única rotina de leitura bruta: qualquer falha vira null, inclusive o
 * próprio acesso a window.localStorage lançar (SecurityError).
 */
function readLocalRaw(key: string, storage?: LocalStorageLike): string | null {
  try {
    return (storage ?? window.localStorage).getItem(`virtusolis:${key}`);
  } catch {
    return null;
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
  const cards = loadLocal<SharedCard[]>("workspace-cards", []);
  cards.unshift({
    id: `card-${crypto.randomUUID()}`,
    channel,
    title,
    body,
    createdAt: new Date().toISOString(),
  });
  const saved = saveLocal("workspace-cards", cards);
  if (saved) window.dispatchEvent(new Event("virtusolis:workspace-cards"));
  return saved;
}

export const CHANNELS = [
  "#geral-virtusolis",
  "#cotacoes-rfq",
  "#comex-importacao",
  "#bd-operadoras",
] as const;

const cache = new Map<string, { raw: string | null; value: unknown }>();

function snapshot<T>(key: string, fallback: T): T {
  const raw = readLocalRaw(key);
  const hit = cache.get(key);
  if (hit && hit.raw === raw) return hit.value as T;
  const value = parseLocalRaw(raw, fallback);
  cache.set(key, { raw, value });
  return value;
}

/**
 * Commit do estado local: cache e evento só mudam se a gravação
 * funcionou. Falha mantém lista/KPIs como antes.
 */
export function applyLocalState(effects: {
  save: () => boolean;
  setCache: () => void;
  dispatch: () => void;
}): boolean {
  if (!effects.save()) return false;
  effects.setCache();
  effects.dispatch();
  return true;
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
  const setValue = (next: T): boolean =>
    applyLocalState({
      save: () => saveLocal(key, next),
      setCache: () => cache.set(key, { raw: readLocalRaw(key), value: next }),
      dispatch: () => window.dispatchEvent(new Event(`virtusolis:${key}`)),
    });
  return [value, setValue];
}

/**
 * Campo Conta: ?conta= só preenche o valor inicial; depois o usuário
 * manda no campo, inclusive apagando. Snapshot de servidor vazio evita
 * erro de hidratação.
 */
export function useAccountNameField(): [string, (next: string) => void] {
  const contaParam = useSyncExternalStore(
    () => () => {},
    () => new URLSearchParams(window.location.search).get("conta") ?? "",
    () => "",
  );
  const [input, setInput] = useState<string | null>(null);
  return [input ?? contaParam, setInput];
}
