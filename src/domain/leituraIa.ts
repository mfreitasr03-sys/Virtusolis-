/**
 * Limites da leitura de RFQ com IA, em um lugar só (tela e servidor leem
 * daqui). Conta do limite de texto: no plano gratuito da Groq, um pedido
 * inteiro (entrada, instruções e resposta, incluindo o raciocínio do
 * modelo) precisa caber em 8 mil tokens por minuto. Texto denso a 2,5
 * caracteres por token: 12 mil caracteres ≈ 4.800 tokens, mais ~700 de
 * instruções e teto de 1.200 para raciocínio baixo e resposta ≈ 6.700,
 * com folga. A cota por pessoa e o teto da equipe protegem os limites
 * diários do plano gratuito (pedidos e 200 mil tokens por dia).
 */
export const LIMITE_CARACTERES_IA = 12_000;
export const LEITURAS_POR_PESSOA_DIA = 10;
export const TOKENS_EQUIPE_DIA = 180_000;
export const MODELO_IA = "openai/gpt-oss-120b";
export const TETO_RESPOSTA_TOKENS = 1_200;
const TOKENS_INSTRUCOES = 700;
const TOKENS_PEDIDO = 8_000;

/** Estimativa conservadora, só para recusar antes de enviar. */
export function estimativaTokens(texto: string): number {
  return Math.ceil(Array.from(texto).length / 2.5) + TOKENS_INSTRUCOES + TETO_RESPOSTA_TOKENS;
}

export function cabeNoPedido(texto: string): boolean {
  return estimativaTokens(texto) <= TOKENS_PEDIDO;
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
  if (titulo === null || referencia === null || prazoTexto === null) return null;
  if (!Array.isArray(dados.lacunas) || dados.lacunas.length > 10) return null;
  const lacunas: string[] = [];
  for (const lacuna of dados.lacunas) {
    const limpa = textoCurto(lacuna, 200);
    if (limpa === null) return null;
    if (limpa) lacunas.push(limpa);
  }
  return { titulo, referencia, prazoTexto, lacunas };
}
