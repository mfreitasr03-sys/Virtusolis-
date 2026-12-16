"use client";

/** Persistência local da Etapa 1 (navegador). Banco real entra com gate. */
export function loadLocal<T>(key: string, fallback: T): T {
  try {
    const raw = window.localStorage.getItem(`virtusolis:${key}`);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

export function saveLocal<T>(key: string, value: T): void {
  try {
    window.localStorage.setItem(`virtusolis:${key}`, JSON.stringify(value));
  } catch {
    // Armazenamento indisponível: a tela continua utilizável sem persistir.
  }
}

export interface SharedCard {
  id: string;
  channel: string;
  title: string;
  body: string;
  createdAt: string;
}

export function shareToWorkspace(channel: string, title: string, body: string): void {
  const cards = loadLocal<SharedCard[]>("workspace-cards", []);
  cards.unshift({
    id: `card-${crypto.randomUUID()}`,
    channel,
    title,
    body,
    createdAt: new Date().toISOString(),
  });
  saveLocal("workspace-cards", cards);
  window.dispatchEvent(new Event("virtusolis:workspace-cards"));
}

export const CHANNELS = [
  "#geral-virtusolis",
  "#cotacoes-rfq",
  "#comex-importacao",
  "#bd-operadoras",
] as const;

import { useSyncExternalStore } from "react";

const cache = new Map<string, { raw: string | null; value: unknown }>();

function snapshot<T>(key: string, fallback: T): T {
  let raw: string | null = null;
  try {
    raw = window.localStorage.getItem(`virtusolis:${key}`);
  } catch {
    return fallback;
  }
  const hit = cache.get(key);
  if (hit && hit.raw === raw) return hit.value as T;
  let value: T = fallback;
  try {
    value = raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    value = fallback;
  }
  cache.set(key, { raw, value });
  return value;
}

/** Estado persistido em localStorage, sem efeito de sincronização. */
export function useLocalState<T>(key: string, fallback: T): [T, (next: T) => void] {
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
  const setValue = (next: T) => {
    saveLocal(key, next);
    cache.set(key, { raw: window.localStorage.getItem(`virtusolis:${key}`), value: next });
    window.dispatchEvent(new Event(`virtusolis:${key}`));
  };
  return [value, setValue];
}
