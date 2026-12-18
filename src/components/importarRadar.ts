"use client";

/**
 * Cliente da importação da base do Radar: a planilha é convertida no
 * navegador (src/domain/planilhaRadar.ts) e só os campos permitidos vão
 * ao servidor, em partes, para conferência antes de gravar. Só o
 * administrador importa; o servidor confere o papel em cada pedido.
 */
import { pedirApi } from "./apiItens";
import type { SeedData } from "../domain/types";

export const TIPOS_RADAR_CLIENTE = ["contas", "contatos", "ofertas"] as const;
export type TipoRadarCliente = (typeof TIPOS_RADAR_CLIENTE)[number];

interface TotaisRadarCliente {
  total: number;
  novos: number;
  reativados: number;
  alterados: number;
  iguais: number;
  removidos: number;
}

export interface ConferenciaRadar {
  totais: Record<TipoRadarCliente, TotaisRadarCliente>;
  invalidos: number;
  problemas: string[];
  contasAtivasAntes: number;
  contasRemovidas: number;
  percentualContasRemovidas: number;
  exigeConfirmacaoRemocao: boolean;
  estimativaLinhasGravadas: number;
  exigeConfirmacaoExtra: boolean;
}

type BlocoRadar = Record<TipoRadarCliente, unknown[]>;

// Teto do cliente menor que o do servidor, como no backup: parte de até
// 400 KB e 500 itens, bem abaixo dos limites do plano gratuito.
const TETO_PARTE_BYTES = 400_000;
const TETO_ITENS_PARTE = 500;

export function partirBaseRadar(base: SeedData): BlocoRadar[] {
  const fila: { tipo: TipoRadarCliente; item: unknown }[] = [
    ...base.accounts.map((item) => ({ tipo: "contas" as const, item })),
    ...base.contacts.map((item) => ({ tipo: "contatos" as const, item })),
    ...base.offers.map((item) => ({ tipo: "ofertas" as const, item })),
  ];
  const partes: BlocoRadar[] = [];
  let atual: BlocoRadar = { contas: [], contatos: [], ofertas: [] };
  let itens = 0;
  let bytes = 2;
  const fechar = () => {
    partes.push(atual);
    atual = { contas: [], contatos: [], ofertas: [] };
    itens = 0;
    bytes = 2;
  };
  for (const { tipo, item } of fila) {
    const tamanho = new TextEncoder().encode(JSON.stringify(item)).length + 1;
    if (itens > 0 && (itens >= TETO_ITENS_PARTE || bytes + tamanho > TETO_PARTE_BYTES)) {
      fechar();
    }
    atual[tipo].push(item);
    itens += 1;
    bytes += tamanho;
  }
  if (itens > 0 || partes.length === 0) fechar();
  return partes;
}

export async function prepararImportacaoRadar(
  base: SeedData,
  progresso: (parte: number, total: number) => void,
): Promise<{ importacaoId: string; conferencia: ConferenciaRadar } | { aviso: string }> {
  const partes = partirBaseRadar(base);
  const inicio = await pedirApi<{ importacaoId: string }>(
    "/api/radar/importar/iniciar",
    "POST",
    { totalPartes: partes.length },
  );
  if (inicio.status !== 200) {
    return { aviso: inicio.corpo.erro ?? "Não foi possível iniciar a importação." };
  }
  const importacaoId = inicio.corpo.importacaoId;
  for (const [numero, bloco] of partes.entries()) {
    progresso(numero + 1, partes.length);
    const resposta = await pedirApi("/api/radar/importar/partes", "POST", {
      importacaoId,
      numero,
      bloco: bloco as unknown as Record<string, unknown>,
    });
    if (resposta.status !== 200) {
      return { aviso: resposta.corpo.erro ?? "Não foi possível enviar a planilha." };
    }
  }
  const conferencia = await pedirApi<{ conferencia: ConferenciaRadar }>(
    "/api/radar/importar/conferir",
    "POST",
    { importacaoId },
  );
  if (conferencia.status !== 200) {
    return { aviso: conferencia.corpo.erro ?? "Não foi possível conferir a planilha." };
  }
  return { importacaoId, conferencia: conferencia.corpo.conferencia };
}

export async function confirmarImportacaoRadar(
  importacaoId: string,
  confirmacaoExtra: boolean,
  confirmacaoRemocao = false,
): Promise<{ ok: boolean; aviso: string }> {
  const resposta = await pedirApi<{
    jaConcluida?: boolean;
    linhasGravadas?: number;
  }>("/api/radar/importar/confirmar", "POST", {
    importacaoId, confirmacaoExtra, confirmacaoRemocao,
  });
  if (resposta.status !== 200) {
    return {
      ok: false,
      aviso: resposta.corpo.erro ??
        "Não foi possível confirmar. Se a resposta se perdeu, toque em confirmar de novo: repetir não duplica.",
    };
  }
  return {
    ok: true,
    aviso: resposta.corpo.jaConcluida
      ? "Esta importação já tinha sido concluída; nada foi duplicado."
      : "Base do Radar atualizada a partir da planilha.",
  };
}

export async function cancelarImportacaoRadar(
  importacaoId: string,
): Promise<{ ok: boolean; aviso: string }> {
  const resposta = await pedirApi<{ jaConcluida?: boolean }>(
    "/api/radar/importar/cancelar",
    "POST",
    { importacaoId },
  );
  if (resposta.status !== 200) {
    return { ok: false, aviso: resposta.corpo.erro ?? "Não foi possível cancelar." };
  }
  return {
    ok: true,
    aviso: resposta.corpo.jaConcluida
      ? "Esta importação já tinha sido concluída."
      : "Importação cancelada; nada foi gravado.",
  };
}
