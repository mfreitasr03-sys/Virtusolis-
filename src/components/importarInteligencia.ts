"use client";

/**
 * Cliente da importação offshore: a planilha é lida e convertida no
 * navegador; ao servidor vão as partes convertidas para conferência.
 * Nada grava antes da confirmação explícita na tela.
 */
import type { BaseOffshore } from "../domain/inteligenciaOffshore";

interface ItemDiffCliente {
  chave: string; nome: string; pais: string;
  diferencas: { campo: string; antes: string; depois: string }[];
  conflitos: { campo: string; antes: string; depois: string }[];
}

export interface ConferenciaCliente {
  ativos: { total: number; novos: ItemDiffCliente[];
    alterados: ItemDiffCliente[]; inalterados: number;
    removidos: ItemDiffCliente[]; agregados: number };
  projetos: { total: number; novos: ItemDiffCliente[];
    alterados: ItemDiffCliente[]; inalterados: number;
    removidos: ItemDiffCliente[] };
  cobertura: { total: number; novos: string[]; alterados: string[];
    inalterados: number; removidos: string[] };
  duplicados: { nome: string; motivo: string }[];
  placeholders: { total: number;
    porCampo: { rotulo: string; total: number }[] };
  conflitos: ItemDiffCliente[];
  percentualRemocao: number;
  exigeConfirmacaoRemocao: boolean;
  remocoes: {
    ativos: { removidos: number; antes: number };
    individuais: { removidos: number; antes: number };
    agregados: { removidos: number; antes: number };
    individuais: { removidos: number; antes: number };
    agregados: { removidos: number; antes: number };
    projetos: { removidos: number; antes: number };
    cobertura: { removidos: number; antes: number };
  };
  dataReferencia: string;
}

async function pedir(caminho: string, corpo: Record<string, unknown>) {
  const resposta = await fetch(caminho, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(corpo),
  });
  const dados = await resposta.json().catch(() => ({})) as
    Record<string, unknown>;
  return { status: resposta.status, dados };
}

const TETO_PARTE_BYTES = 400_000;

function partirBaseOffshore(base: BaseOffshore): Record<string, unknown>[] {
  const partes: Record<string, unknown>[] = [];
  let atual: Record<string, unknown[]> = {
    ativos: [], projetos: [], cobertura: [], metodologia: [],
  };
  let bytes = 2;
  const fechar = () => {
    partes.push(atual);
    atual = { ativos: [], projetos: [], cobertura: [], metodologia: [] };
    bytes = 2;
  };
  const fila: [string, unknown][] = [
    ...base.metodologia.map((item) => ["metodologia", item] as [string, unknown]),
    ...base.ativos.map((item) => ["ativos", item] as [string, unknown]),
    ...base.projetos.map((item) => ["projetos", item] as [string, unknown]),
    ...base.cobertura.map((item) => ["cobertura", item] as [string, unknown]),
  ];
  for (const [tipo, item] of fila) {
    const tamanho = new TextEncoder().encode(JSON.stringify(item)).length + 1;
    if (bytes > 2 && bytes + tamanho > TETO_PARTE_BYTES) fechar();
    atual[tipo].push(item);
    bytes += tamanho;
  }
  if (bytes > 2 || partes.length === 0) fechar();
  if (partes.length > 0) {
    partes[0] = { ...partes[0], dataReferencia: base.dataReferencia };
  }
  return partes;
}

export async function prepararImportacaoOffshore(
  base: BaseOffshore, arquivoNome: string,
  progresso: (parte: number, total: number) => void,
): Promise<{ importacaoId: string; conferencia: ConferenciaCliente;
    conferenciaHash: string } | { aviso: string }> {
  const partes = partirBaseOffshore(base);
  const inicio = await pedir(
    "/api/inteligencia-offshore/importar/iniciar",
    { arquivoNome, totalPartes: partes.length });
  if (inicio.status !== 200) {
    return { aviso: String(inicio.dados.erro ??
      "Não foi possível iniciar a importação.") };
  }
  const importacaoId = String(inicio.dados.importacaoId);
  for (const [numero, bloco] of partes.entries()) {
    progresso(numero + 1, partes.length);
    const resposta = await pedir(
      "/api/inteligencia-offshore/importar/partes",
      { importacaoId, numero, bloco });
    if (resposta.status !== 200) {
      return { aviso: String(resposta.dados.erro ??
        "Não foi possível enviar a planilha.") };
    }
  }
  const conferencia = await pedir(
    "/api/inteligencia-offshore/importar/conferir", { importacaoId });
  if (conferencia.status !== 200) {
    return { aviso: String(conferencia.dados.erro ??
      "Não foi possível conferir a planilha.") };
  }
  return {
    importacaoId,
    conferencia: conferencia.dados.conferencia as ConferenciaCliente,
    conferenciaHash: String(conferencia.dados.conferenciaHash ?? ""),
  };
}

export async function confirmarImportacaoOffshore(
  importacaoId: string, confirmacaoRemocao: boolean,
  decisoesConflito: Record<string, string>, conferenciaHash: string,
): Promise<{ ok: boolean; aviso: string }> {
  const resposta = await pedir(
    "/api/inteligencia-offshore/importar/confirmar",
    { importacaoId, confirmado: true, confirmacaoRemocao, decisoesConflito,
      conferenciaHash });
  return {
    ok: resposta.status === 200,
    aviso: resposta.status === 200
      ? String(resposta.dados.aviso ?? "Base atualizada.")
      : String(resposta.dados.erro ?? "Não foi possível confirmar."),
  };
}

export async function cancelarImportacaoOffshore(
  importacaoId: string,
): Promise<{ ok: boolean; aviso: string }> {
  const resposta = await pedir(
    "/api/inteligencia-offshore/importar/cancelar", { importacaoId });
  return {
    ok: resposta.status === 200,
    aviso: resposta.status === 200
      ? "Importação cancelada; nada foi gravado."
      : String(resposta.dados.erro ?? "Não foi possível cancelar."),
  };
}

export async function reverterImportacaoOffshore(
  importacaoId: string,
): Promise<{ ok: boolean; aviso: string }> {
  const resposta = await pedir(
    "/api/inteligencia-offshore/importar/reverter",
    { importacaoId, confirmado: true });
  return {
    ok: resposta.status === 200,
    aviso: resposta.status === 200
      ? String(resposta.dados.aviso ?? "Importação revertida.")
      : String(resposta.dados.erro ?? "Não foi possível reverter."),
  };
}
