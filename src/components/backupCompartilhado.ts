"use client";

/**
 * Backup compartilhado (etapa 4): o navegador monta o arquivo lendo o
 * banco em páginas por id e comparando a marca no início e no fim; se o
 * banco mudou no meio, refaz até três tentativas e depois avisa que o
 * sistema está em uso, sem gerar arquivo misturado. A restauração envia
 * o arquivo em partes pequenas, mostra a conferência do servidor e só
 * grava na confirmação. Exportar e restaurar são só do administrador; o
 * servidor confere o papel em cada pedido.
 */

export type TipoBackup =
  | "rfqs" | "oportunidades" | "workspace" | "autores" | "vinculos" | "gestao90"
  | "cotacoes" | "cotacoesHistorico" | "feedItens" | "feedSalvos"
  | "inteligenciaOffshore";
export const TIPOS_BACKUP: TipoBackup[] = [
  "rfqs",
  "oportunidades",
  "workspace",
  "autores",
  "vinculos",
  "gestao90",
  "cotacoes",
  "cotacoesHistorico",
  "feedItens",
  "feedSalvos",
  "inteligenciaOffshore",
];

export interface ArquivoBackup {
  sistema: string;
  versao: number;
  exportadoEm: string;
  dados: Record<TipoBackup, Record<string, unknown>[]>;
}

interface TotaisTipo {
  total: number;
  novos: number;
  iguais: number;
  diferentes: number;
  invalidos: number;
  regraDiferente: number;
}

export interface Conferencia {
  totais: Record<TipoBackup, TotaisTipo>;
  invalidos: number;
  autoresAusentes: { id: string; nome: string | null; itens: number }[];
  problemas: string[];
  seqRemanejados: number;
  estimativaLinhasGravadas: number;
  exigeConfirmacaoExtra: boolean;
}

type Pedir = (
  caminho: string,
  metodo?: string,
  corpo?: Record<string, unknown>,
) => Promise<{ status: number; corpo: Record<string, never> }>;

async function pedirPadrao(
  caminho: string,
  metodo = "GET",
  corpo?: Record<string, unknown>,
) {
  const resposta = await fetch(caminho, {
    method: metodo,
    cache: "no-store",
    headers: corpo ? { "content-type": "application/json" } : undefined,
    body: corpo ? JSON.stringify(corpo) : undefined,
  });
  const dados = (await resposta.json().catch(() => ({}))) as Record<string, never>;
  return { status: resposta.status, corpo: dados };
}

function erroDoServidor(corpo: Record<string, never>, padrao: string): string {
  return typeof corpo.erro === "string" ? corpo.erro : padrao;
}

const LIMITE_PAGINA: Record<TipoBackup, number> = {
  rfqs: 20,
  oportunidades: 200,
  workspace: 100,
  autores: 200,
  vinculos: 200,
  gestao90: 1,
  cotacoes: 50,
  cotacoesHistorico: 200,
  feedItens: 200,
  feedSalvos: 200,
  inteligenciaOffshore: 50,
};

export type ResultadoExportacao =
  | { ok: true; arquivo: ArquivoBackup }
  | { ok: false; aviso: string };

export async function exportarBackupCompartilhado(
  pedir: Pedir = pedirPadrao,
  agora: () => Date = () => new Date(),
): Promise<ResultadoExportacao> {
  for (let tentativa = 1; tentativa <= 3; tentativa++) {
    const inicio = await pedir("/api/backup/marca");
    if (inicio.status !== 200) {
      return { ok: false, aviso: erroDoServidor(inicio.corpo, "Não foi possível exportar o backup.") };
    }
    const dados = {} as Record<TipoBackup, Record<string, unknown>[]>;
    for (const tipo of TIPOS_BACKUP) {
      const itens: Record<string, unknown>[] = [];
      let depois = "";
      for (;;) {
        const pagina = await pedir(
          `/api/backup/exportar?tipo=${tipo}&depois=${encodeURIComponent(depois)}&limite=${LIMITE_PAGINA[tipo]}`,
        );
        if (pagina.status !== 200) {
          return { ok: false, aviso: erroDoServidor(pagina.corpo, "Não foi possível exportar o backup.") };
        }
        const lote = (pagina.corpo.itens ?? []) as Record<string, unknown>[];
        itens.push(...lote);
        const cursor = pagina.corpo.proximoCursor as string | null;
        if (!cursor) break;
        depois = cursor;
      }
      dados[tipo] = itens;
    }
    const fim = await pedir("/api/backup/marca");
    if (fim.status !== 200) {
      return { ok: false, aviso: erroDoServidor(fim.corpo, "Não foi possível exportar o backup.") };
    }
    if (JSON.stringify(inicio.corpo.marca) === JSON.stringify(fim.corpo.marca)) {
      // Workspace no arquivo em ordem de canal/seq, como se lê o histórico.
      dados.workspace.sort((a, b) =>
        String(a.canal).localeCompare(String(b.canal)) ||
        Number(a.seq) - Number(b.seq),
      );
      // Histórico no arquivo em ordem cronológica, como se lê na tela.
      // Sem desempate por id: ações no mesmo milissegundo mantêm a
      // ordem de inserção que o servidor exportou (sort estável).
      dados.cotacoesHistorico.sort((a, b) =>
        String(a.feitoEm).localeCompare(String(b.feitoEm)),
      );
      return {
        ok: true,
        arquivo: {
          sistema: "virtusolis-ai-hub",
          versao: 6,
          exportadoEm: agora().toISOString(),
          dados,
        },
      };
    }
    // Banco mudou durante a leitura: refaz do zero, sem misturar retratos.
  }
  return {
    ok: false,
    aviso:
      "O sistema está em uso e o banco mudou durante a exportação três vezes. Nenhum arquivo foi gerado; tente de novo num momento mais calmo.",
  };
}

/** Recusa arquivo antigo/desconhecido antes de falar com o servidor. */
export function lerArquivoBackup(texto: string): ArquivoBackup | { aviso: string } {
  let parsed: unknown;
  try {
    parsed = JSON.parse(texto);
  } catch {
    return { aviso: "Este arquivo não é um backup legível. Nada foi restaurado." };
  }
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    return { aviso: "Este arquivo não é um backup legível. Nada foi restaurado." };
  }
  const arquivo = parsed as Record<string, unknown>;
  if (arquivo.versao === 1) {
    return {
      aviso:
        "Este é o arquivo antigo do navegador, que não entra na restauração compartilhada: ele não tem os ids, a autoria e as datas do banco. Exporte o backup compartilhado e restaure esse arquivo.",
    };
  }
  if (arquivo.sistema !== "virtusolis-ai-hub" || (arquivo.versao !== 2 && arquivo.versao !== 3 && arquivo.versao !== 4 && arquivo.versao !== 5 && arquivo.versao !== 6) ||
      typeof arquivo.dados !== "object" || arquivo.dados === null) {
    return { aviso: "Versão de arquivo de backup desconhecida. Nada foi restaurado." };
  }
  const dadosBrutos = arquivo.dados as Record<string, unknown>;
  if (Object.keys(dadosBrutos).some((tipo) => !TIPOS_BACKUP.includes(tipo as TipoBackup))) {
    return { aviso: "Arquivo de backup com tipo desconhecido. Nada foi restaurado." };
  }
  const dados = {} as Record<TipoBackup, Record<string, unknown>[]>;
  for (const tipo of TIPOS_BACKUP) {
    const itens = dadosBrutos[tipo] ?? [];
    if (!Array.isArray(itens)) {
      return { aviso: "Arquivo de backup inválido. Nada foi restaurado." };
    }
    dados[tipo] = itens as Record<string, unknown>[];
  }
  return {
    sistema: "virtusolis-ai-hub",
    versao: arquivo.versao as number,
    exportadoEm: typeof arquivo.exportadoEm === "string" ? arquivo.exportadoEm : "",
    dados,
  };
}

// Parte abaixo de 2 MB no servidor; aqui o teto é menor para o pedido
// caber com folga e cada parte validar rápido.
const TETO_PARTE_BYTES = 400_000;
const TETO_ITENS_PARTE = 500;

export function partirArquivo(
  arquivo: ArquivoBackup,
): Record<TipoBackup, Record<string, unknown>[]>[] {
  const partes: Record<TipoBackup, Record<string, unknown>[]>[] = [];
  const vazio = (): Record<TipoBackup, Record<string, unknown>[]> => ({
    rfqs: [], oportunidades: [], workspace: [], autores: [], vinculos: [],
    gestao90: [], cotacoes: [], cotacoesHistorico: [],
    feedItens: [], feedSalvos: [], inteligenciaOffshore: [],
  });
  let atual = vazio();
  let bytesAtual = 2;
  let itensAtual = 0;
  const fechar = () => {
    if (itensAtual > 0) partes.push(atual);
    atual = vazio();
    bytesAtual = 2;
    itensAtual = 0;
  };
  for (const tipo of TIPOS_BACKUP) {
    for (const item of arquivo.dados[tipo] ?? []) {
      const bytes = new TextEncoder().encode(JSON.stringify(item)).length + 1;
      if (itensAtual > 0 &&
          (bytesAtual + bytes > TETO_PARTE_BYTES || itensAtual >= TETO_ITENS_PARTE)) {
        fechar();
      }
      atual[tipo].push(item);
      bytesAtual += bytes;
      itensAtual += 1;
    }
  }
  fechar();
  // Arquivo vazio ainda restaura: uma parte vazia para conferir zero.
  if (partes.length === 0) partes.push(atual);
  return partes;
}

export interface RestauracaoEmCurso {
  restauracaoId: string;
  conferencia: Conferencia;
}

export async function prepararRestauracao(
  arquivo: ArquivoBackup,
  aoProgresso: (parte: number, total: number) => void = () => {},
  pedir: Pedir = pedirPadrao,
): Promise<RestauracaoEmCurso | { aviso: string }> {
  const partes = partirArquivo(arquivo);
  const inicio = await pedir("/api/backup/restaurar/iniciar", "POST", {
    versao: arquivo.versao,
    totalPartes: partes.length,
  });
  if (inicio.status !== 200) {
    return { aviso: erroDoServidor(inicio.corpo, "Não foi possível começar a restauração.") };
  }
  const restauracaoId = inicio.corpo.restauracaoId as string;
  for (let numero = 0; numero < partes.length; numero++) {
    aoProgresso(numero + 1, partes.length);
    const resposta = await pedir("/api/backup/restaurar/partes", "POST", {
      restauracaoId,
      numero,
      bloco: partes[numero],
    });
    if (resposta.status !== 200) {
      return { aviso: erroDoServidor(resposta.corpo, "Não foi possível enviar o arquivo.") };
    }
  }
  const conferencia = await pedir("/api/backup/restaurar/conferir", "POST", {
    restauracaoId,
  });
  if (conferencia.status !== 200) {
    return { aviso: erroDoServidor(conferencia.corpo, "Não foi possível conferir o arquivo.") };
  }
  return {
    restauracaoId,
    conferencia: conferencia.corpo.conferencia as Conferencia,
  };
}

export async function confirmarRestauracao(
  restauracaoId: string,
  confirmacaoExtra: boolean,
  pedir: Pedir = pedirPadrao,
): Promise<{ ok: boolean; aviso: string; jaConcluida?: boolean }> {
  const resposta = await pedir("/api/backup/restaurar/confirmar", "POST", {
    restauracaoId,
    confirmacaoExtra,
  });
  if (resposta.status !== 200) {
    return { ok: false, aviso: erroDoServidor(resposta.corpo, "Não foi possível restaurar.") };
  }
  const resultado = (resposta.corpo.resultado ?? {}) as {
    totais?: Record<TipoBackup, TotaisTipo>;
    seqRemanejados?: number;
  };
  const novos = resultado.totais
    ? TIPOS_BACKUP.reduce((soma, tipo) => soma + (resultado.totais?.[tipo]?.novos ?? 0), 0)
    : 0;
  const base = resposta.corpo.jaConcluida
    ? "Esta restauração já tinha sido concluída; nada foi duplicado."
    : `Restauração concluída: ${novos} item(ns) acrescentado(s), sem sobrescrever nem apagar o que já estava no banco.`;
  const seq = resultado.seqRemanejados
    ? ` ${resultado.seqRemanejados} item(ns) do Workspace entraram no fim do canal porque a posição original estava ocupada.`
    : "";
  return { ok: true, aviso: base + seq, jaConcluida: Boolean(resposta.corpo.jaConcluida) };
}

export async function cancelarRestauracao(
  restauracaoId: string,
  pedir: Pedir = pedirPadrao,
): Promise<{ ok: boolean; aviso: string }> {
  const resposta = await pedir("/api/backup/restaurar/cancelar", "POST", {
    restauracaoId,
  });
  if (resposta.status !== 200) {
    return { ok: false, aviso: erroDoServidor(resposta.corpo, "Não foi possível cancelar.") };
  }
  return {
    ok: true,
    aviso: resposta.corpo.jaConcluida
      ? "Esta restauração já tinha sido concluída; nada foi duplicado."
      : "Restauração cancelada. Nada foi gravado no banco.",
  };
}
