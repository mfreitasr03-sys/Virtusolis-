"use client";

/**
 * Cliente da API de itens compartilhados (RFQs, Pipeline e Workspace no D1).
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
  restauradoPorNome: string | null;
  restauradoEm: string | null;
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
  cotacaoId?: string | null;
  cotacaoStatus?: string | null;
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
  cotacaoId?: string | null;
  cotacaoStatus?: string | null;
}

export interface CotacaoBanco extends Autoria {
  id: string;
  origemTipo: "rfq" | "oportunidade";
  origemId: string;
  status: string;
  conta: string;
  titulo: string;
  referencia: string;
  produtos: string;
  itens: string;
  quantidade: string;
  especificacao: string;
  certificacoes: string;
  localEntrega: string;
  prazoRfq: string;
  dataResposta: string;
  linkAnexos: string;
  observacoesComercial: string;
  fabricante: string;
  custo: number | null;
  moeda: string;
  incoterm: string;
  leadTime: string;
  validadeCotacao: string;
  observacoesCompras: string;
}

export interface HistoricoCotacao {
  acao: string;
  deStatus: string | null;
  paraStatus: string | null;
  motivo: string;
  feitoPorNome: string;
  feitoEm: string;
}

export interface ListaCotacoes {
  itens: CotacaoBanco[];
  apagados?: CotacaoBanco[];
  permissoes: {
    cotacoes: "comercial" | "compras" | "ambos" | "nenhum";
    apagar: "tudo" | "proprio" | "nada";
    restaurar: boolean;
  };
  euId: string;
  papel: string;
  autoresVinculados: string[];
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
  papel?: string;
  autoresVinculados: string[];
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
  const base = `criado por ${item.criadoPorNome} em ${quando(item.criadoEm)} · alterado por ${item.atualizadoPorNome} em ${quando(item.atualizadoEm)}`;
  return item.restauradoEm
    ? `${base} · restaurado de backup por ${item.restauradoPorNome ?? "administrador"} em ${quando(item.restauradoEm)}`
    : base;
}

/** Data ISO (AAAA-MM-DD) no formato brasileiro; outro texto volta como veio. */
export function dataBR(valor: string): string {
  const partes = /^(\d{4})-(\d{2})-(\d{2})$/.exec(valor);
  return partes ? `${partes[3]}/${partes[2]}/${partes[1]}` : valor;
}

export interface WorkspaceBanco {
  seq: number;
  id: string;
  canal: string;
  tipo: "mensagem" | "card";
  origem: string | null;
  titulo: string;
  texto: string;
  versao: number;
  criadoPorId: string;
  criadoPorNome: string;
  criadoEm: string;
  atualizadoPorNome: string;
  atualizadoEm: string;
  apagadoPorNome: string | null;
  apagadoEm: string | null;
  restauradoPorNome: string | null;
  restauradoEm: string | null;
}

export interface ListaWorkspace {
  erro?: string;
  itens: WorkspaceBanco[];
  apagados?: WorkspaceBanco[];
  apagadosTemMais?: boolean;
  apagadosProximoCursor?: string | null;
  temMais: boolean;
  proximoCursor: number | null;
  permissoes: { apagar: "tudo" | "proprio" | "nada"; restaurar: boolean };
  euId: string;
  autoresVinculados: string[];
}

export interface TentativaEnvio {
  chave: string;
  ultimoSucesso?: { assinatura: string; em: number; aviso: string };
}

/** Janela em que repetir o mesmo card é clique repetido, não decisão. */
const JANELA_CLIQUE_REPETIDO_MS = 1200;

/**
 * Compartilha card automático gravando no banco: só confirma depois da
 * resposta do servidor. A chave fica na tentativa: falha de rede mantém a
 * mesma chave (repetir não duplica); sucesso, conteúdo mudado ou item
 * apagado encerram a tentativa e a próxima ganha chave nova.
 */
export async function compartilharCard(
  tentativa: TentativaEnvio,
  origem: string,
  canal: string,
  campos: Record<string, unknown>,
): Promise<{ ok: boolean; aviso: string }> {
  // Um lugar só para as quatro origens: a trava de clique solta quando o
  // servidor responde, então repetir o mesmo conteúdo no mesmo canal logo
  // após o sucesso não cria outro card. Depois da janela, compartilhar de
  // propósito continua possível.
  const assinatura = JSON.stringify({ origem, canal, campos });
  const ultimo = tentativa.ultimoSucesso;
  if (ultimo && ultimo.assinatura === assinatura &&
      Date.now() - ultimo.em < JANELA_CLIQUE_REPETIDO_MS) {
    return { ok: true, aviso: ultimo.aviso };
  }
  try {
    const { status, corpo } = await pedirApi<{ item: WorkspaceBanco }>("/api/workspace", "POST", {
      chaveEnvio: tentativa.chave,
      canal,
      tipo: "card",
      origem,
      campos,
    });
    if (status === 200 || status === 201) {
      tentativa.chave = crypto.randomUUID();
      const aviso = corpo.aviso
        ? `Compartilhado em ${canal}. ${corpo.aviso}`
        : `Compartilhado em ${canal}.`;
      tentativa.ultimoSucesso = { assinatura, em: Date.now(), aviso };
      return { ok: true, aviso };
    }
    if (corpo.repetidoDiferente || corpo.apagado) tentativa.chave = crypto.randomUUID();
    return { ok: false, aviso: corpo.erro ?? AVISO_API_FORA };
  } catch {
    return { ok: false, aviso: AVISO_API_FORA };
  }
}
