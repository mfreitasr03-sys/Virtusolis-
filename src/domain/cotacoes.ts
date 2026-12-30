/**
 * Regras de Cotações compartilhadas entre tela e servidor: status,
 * transições e alertas de data. Permissão por papel é conferida no
 * servidor; aqui fica só a regra do fluxo, num lugar só.
 */

export const STATUS_COTACAO = [
  "nova",
  "solicitada",
  "em-cotacao",
  "devolvida",
  "cotada",
  "cancelada",
] as const;
export type StatusCotacao = (typeof STATUS_COTACAO)[number];

export const ROTULO_STATUS_COTACAO: Record<StatusCotacao, string> = {
  nova: "Nova",
  solicitada: "Solicitada",
  "em-cotacao": "Em cotação",
  devolvida: "Devolvida",
  cotada: "Cotada",
  cancelada: "Cancelada",
};

/** Lado responsável pela ação: Comercial pede, Compras cota. */
type LadoCotacao = "comercial" | "compras";

export interface TransicaoCotacao {
  de: StatusCotacao[];
  lado: LadoCotacao;
  motivoObrigatorio?: boolean;
}

const TRANSICOES_COTACAO: Partial<Record<StatusCotacao, TransicaoCotacao>> = {
  solicitada: { de: ["nova", "devolvida"], lado: "comercial" },
  "em-cotacao": { de: ["solicitada"], lado: "compras" },
  devolvida: { de: ["solicitada", "em-cotacao"], lado: "compras", motivoObrigatorio: true },
  cotada: { de: ["em-cotacao"], lado: "compras" },
  cancelada: {
    de: ["nova", "solicitada", "em-cotacao", "devolvida"],
    lado: "comercial",
    motivoObrigatorio: true,
  },
};

export function transicaoCotacao(
  de: StatusCotacao,
  para: StatusCotacao,
): TransicaoCotacao | null {
  const transicao = TRANSICOES_COTACAO[para];
  return transicao && transicao.de.includes(de) ? transicao : null;
}

/** Data limite vencida: aberta e a data de resposta já passou. */
export function cotacaoVencida(
  status: StatusCotacao,
  dataResposta: string,
  hoje: string,
): boolean {
  return (
    status !== "cotada" &&
    status !== "cancelada" &&
    dataResposta !== "" &&
    dataResposta < hoje
  );
}

/** Validade da cotação vencida: cotada e a validade já passou. */
export function validadeCotacaoVencida(
  status: StatusCotacao,
  validade: string,
  hoje: string,
): boolean {
  return status === "cotada" && validade !== "" && validade < hoje;
}

/** Hoje em AAAA-MM-DD no fuso de quem usa a tela. */
export function hojeLocal(agora = new Date()): string {
  const mes = String(agora.getMonth() + 1).padStart(2, "0");
  const dia = String(agora.getDate()).padStart(2, "0");
  return `${agora.getFullYear()}-${mes}-${dia}`;
}
