"use client";

import { useCallback, useState, useSyncExternalStore } from "react";

/** Dados antigos ainda neste navegador e parâmetros de tela. */
export interface LocalStorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem?(key: string): void;
}

/**
 * Chaves de dado antigo no navegador. RFQs, Pipeline e Workspace moram no
 * banco; as chaves antigas ficam só para os dados já salvos neste
 * navegador não serem apagados e poderem ser exportados até a etapa (4).
 */
export const LOCAL_KEYS = {
  rfqs: "rfqs-manuais",
  pipeline: "pipeline",
  messages: "workspace-messages",
  cards: "workspace-cards",
} as const;

export type LocalDataKey = (typeof LOCAL_KEYS)[keyof typeof LOCAL_KEYS];

/**
 * Tipos que o backup exporta até a etapa (4): só os dados antigos deste
 * navegador (mensagens e cards do Workspace de antes do banco).
 */
export const BACKUP_DATA_TYPES = {
  [LOCAL_KEYS.messages]: "Mensagens do Workspace",
  [LOCAL_KEYS.cards]: "Cards do Workspace",
} as const;

export type BackupDataKey = keyof typeof BACKUP_DATA_TYPES;

/**
 * Leitura bruta distinguindo acesso bloqueado de ausência de dado: para o
 * backup, bloqueado não pode parecer vazio.
 */
export function readLocalDataRaw(
  key: LocalDataKey,
  storage?: LocalStorageLike,
): { blocked: true } | { blocked: false; raw: string | null } {
  try {
    return { blocked: false, raw: (storage ?? window.localStorage).getItem(`virtusolis:${key}`) };
  } catch {
    return { blocked: true };
  }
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
