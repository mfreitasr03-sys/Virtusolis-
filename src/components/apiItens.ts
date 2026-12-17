"use client";

/**
 * Cliente da API de itens compartilhados (RFQs e Pipeline no D1).
 * API fora do ar nunca vira gravação no navegador: o erro sobe para a
 * tela avisar e manter o que foi digitado.
 */

export interface Autoria {
  versao: number;
  criadoPorId: string;
  criadoPorNome: string;
  criadoEm: string;
  atualizadoPorNome: string;
  atualizadoEm: string;
  apagadoPorNome: string | null;
  apagadoEm: string | null;
}

export interface RfqBanco extends Autoria {
  id: string;
  accountName: string;
  title: string;
  processRef: string;
  deadline: string;
  exclusive: boolean;
  products: string[];
  text?: string;
}

export interface OportunidadeBanco extends Autoria {
  id: string;
  accountName: string;
  title: string;
  stage: string;
  valueBrl: number | null;
  probability: number | null;
  exclusiveFrictape: boolean;
  nextAction?: string;
  followUpDate?: string;
}

export interface PermissoesItens {
  verMargem: boolean;
  apagar: "tudo" | "proprio" | "nada";
  restaurar: boolean;
}

export interface ListaItens<T> {
  itens: T[];
  apagados?: T[];
  permissoes: PermissoesItens;
  euId: string;
}

export interface RespostaApi<T> {
  status: number;
  corpo: T & {
    erro?: string;
    conflito?: boolean;
    apagado?: boolean;
    atual?: unknown;
    aviso?: string | null;
    repetido?: boolean;
    repetidoDiferente?: boolean;
  };
}

/** Lança em falha de rede; resposta do servidor volta com status e corpo. */
export async function pedirApi<T>(
  caminho: string,
  metodo = "GET",
  corpo?: Record<string, unknown>,
): Promise<RespostaApi<T>> {
  const resposta = await fetch(caminho, {
    method: metodo,
    cache: "no-store",
    headers: corpo ? { "content-type": "application/json" } : undefined,
    body: corpo ? JSON.stringify(corpo) : undefined,
  });
  const dados = (await resposta.json().catch(() => ({}))) as RespostaApi<T>["corpo"];
  return { status: resposta.status, corpo: dados };
}

export const AVISO_API_FORA =
  "Não foi possível falar com o servidor (API fora do ar). Nada foi salvo neste navegador; o que você digitou foi mantido.";

/** Data/hora do servidor no formato da equipe, sem inventar fuso. */
export function quando(iso: string): string {
  const data = new Date(iso);
  return Number.isNaN(data.getTime())
    ? iso
    : data.toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" });
}

export function linhaAutoria(item: Autoria): string {
  return `criado por ${item.criadoPorNome} em ${quando(item.criadoEm)} · alterado por ${item.atualizadoPorNome} em ${quando(item.atualizadoEm)}`;
}

/** Data ISO (AAAA-MM-DD) no formato brasileiro; outro texto volta como veio. */
export function dataBR(valor: string): string {
  const partes = /^(\d{4})-(\d{2})-(\d{2})$/.exec(valor);
  return partes ? `${partes[3]}/${partes[2]}/${partes[1]}` : valor;
}
