/**
 * Limites da leitura de RFQ com IA, em um lugar só (tela e servidor leem
 * daqui). Workers AI no plano gratuito inclui 10.000 neurons por dia na
 * conta; o teto local da equipe fica abaixo disso. Ele não controla
 * outro uso de Workers AI na mesma conta nem a janela UTC da Cloudflare:
 * sem Workers Paid, passar da cota gratuita vira recusa, não cobrança. Taxas do modelo conferidas na tabela oficial de
 * preços do Workers AI em 2026-12-19: 26.668 neurons por milhão de
 * tokens de entrada e 204.805 por milhão de tokens de saída.
 *
 * Reserva pelo pior caso prático: 1 token por caractere (texto denso de
 * RFQ, com códigos e tabelas, tokeniza bem abaixo de 2,5 caracteres por
 * token), mais 700 de instruções/schema e os 800 tokens máximos de
 * saída. No texto máximo, a reserva é de 503 neurons.
 */
export const LIMITE_CARACTERES_IA = 12_000;
export const LEITURAS_POR_PESSOA_DIA = 5;
export const NEURONS_EQUIPE_DIA = 9_000;
export const MODELO_IA = "@cf/meta/llama-3.3-70b-instruct-fp8-fast";
export const TETO_RESPOSTA_TOKENS = 800;
const TOKENS_INSTRUCOES = 700;
const NEURONS_POR_MILHAO_ENTRADA = 26_668;
const NEURONS_POR_MILHAO_SAIDA = 204_805;

/** Reserva conservadora de neurons, feita antes da chamada. */
export function reservaNeurons(texto: string): number {
  const tokensEntrada = Array.from(texto).length + TOKENS_INSTRUCOES;
  return Math.ceil(
    (tokensEntrada * NEURONS_POR_MILHAO_ENTRADA +
      TETO_RESPOSTA_TOKENS * NEURONS_POR_MILHAO_SAIDA) /
      1_000_000,
  );
}

/** Neurons reais a partir dos tokens de entrada e saída da resposta. */
export function neuronsDosTokens(tokensEntrada: number, tokensSaida: number): number {
  return (
    (tokensEntrada * NEURONS_POR_MILHAO_ENTRADA +
      tokensSaida * NEURONS_POR_MILHAO_SAIDA) /
    1_000_000
  );
}

export interface SugestoesIa {
  titulo: string;
  referencia: string;
  prazoTexto: string;
  lacunas: string[];
}

function textoCurto(valor: unknown, limite: number): string | null {
  if (typeof valor !== "string") return null;
  const limpo = valor.trim();
  return Array.from(limpo).length <= limite ? limpo : null;
}

/**
 * Resposta da IA é dado, não instrução: lista fechada de campos, tipos e
 * tamanhos conferidos; campo extra é descartado. Prazo continua texto
 * até a pessoa validar na tela.
 */
export function validarSugestoesIa(bruto: unknown): SugestoesIa | null {
  if (typeof bruto !== "object" || bruto === null || Array.isArray(bruto)) return null;
  const dados = bruto as Record<string, unknown>;
  const titulo = textoCurto(dados.titulo, 200);
  const referencia = textoCurto(dados.referencia, 100);
  const prazoTexto = textoCurto(dados.prazoTexto, 100);
  if (!titulo || referencia === null || prazoTexto === null) return null;
  if (!Array.isArray(dados.lacunas) || dados.lacunas.length > 10) return null;
  const lacunas: string[] = [];
  for (const lacuna of dados.lacunas) {
    const limpa = textoCurto(lacuna, 200);
    if (limpa === null) return null;
    if (limpa) lacunas.push(limpa);
  }
  return { titulo, referencia, prazoTexto, lacunas };
}
