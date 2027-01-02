export const PRODUTOS_FRIC_TAPE = [
  "Landing Net",
  "Perimeter Net",
  "Circle & H Netlight",
] as const;
export type ProdutoFricTape = (typeof PRODUTOS_FRIC_TAPE)[number];
export const RECUSA_FRIC_TAPE = "Não encontrei isso na documentação";
export const AVISO_SEGURANCA_FRIC_TAPE =
  "Decisão de segurança exige confirmação da Frictape antes de qualquer uso.";
export const NEURONS_FRIC_TAPE_DIA = 1000;
export const MODELO_EMBEDDING = "@cf/baai/bge-m3";

const SINONIMOS: Record<string, string[]> = {
  rede: ["net", "safety net"], pouso: ["landing"], perimetro: ["perimeter"],
  luz: ["light", "netlight"], iluminacao: ["lighting", "light"],
  carga: ["load", "capacity"], peso: ["weight"], dimensao: ["dimension", "size"],
  tamanho: ["size", "dimension"], material: ["material"], corda: ["rope"],
  inspecao: ["inspection"], instalacao: ["installation"], manutencao: ["maintenance"],
  reparo: ["repair"], dano: ["damage"], certificado: ["certified", "certificate"],
  certificacao: ["certification", "approval"], norma: ["standard", "regulation"],
  prazo: ["lead time", "delivery"], garantia: ["warranty"], vida: ["life", "lifetime"],
  altura: ["height"], largura: ["width"], diametro: ["diameter"],
  helideque: ["helideck"], heliponto: ["helideck", "heliport"],
};

function normalizar(texto: string): string {
  return texto.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
}

export function produtoDaPergunta(pergunta: string): ProdutoFricTape | "ambiguo" | null {
  const p = normalizar(pergunta);
  const achados = PRODUTOS_FRIC_TAPE.filter((produto) => {
    if (produto === "Landing Net") return /landing|pouso/.test(p);
    if (produto === "Perimeter Net") return /perimeter|perimetro/.test(p);
    return /netlight|circle|iluminacao|luz/.test(p);
  });
  if (achados.length > 1) return "ambiguo";
  return achados[0] ?? null;
}

export function perguntaSeguranca(pergunta: string): boolean {
  return /dano|danific|reparo|conserto|aprovad|adequac|seguro para uso|pode usar|liberad|damage|repair|approved for use|suitable/.test(
    normalizar(pergunta),
  );
}

function termosBusca(pergunta: string): string[] {
  const palavras = normalizar(pergunta).match(/[a-z0-9][a-z0-9-]{2,}/g) ?? [];
  const termos = new Set<string>();
  for (const palavra of palavras) {
    termos.add(palavra);
    for (const sinonimo of SINONIMOS[palavra] ?? []) termos.add(sinonimo);
  }
  return [...termos];
}

export function pontuarTrecho(pergunta: string, texto: string): number {
  const alvo = normalizar(texto);
  return termosBusca(pergunta).reduce(
    (total, termo) => total + (alvo.includes(normalizar(termo)) ? 1 : 0), 0,
  );
}

export function cosseno(a: number[], b: number[]): number {
  if (!a.length || a.length !== b.length) return 0;
  let produto = 0, na = 0, nb = 0;
  for (let i = 0; i < a.length; i++) {
    produto += a[i] * b[i]; na += a[i] * a[i]; nb += b[i] * b[i];
  }
  return na && nb ? produto / Math.sqrt(na * nb) : 0;
}

export interface Citacao { documentoId: string; pagina: number }
export function validarRespostaFricTape(
  bruto: unknown,
  recuperados: Citacao[],
): { resposta: string; citacoes: Citacao[] } | null {
  if (typeof bruto !== "object" || bruto === null) return null;
  const dados = bruto as Record<string, unknown>;
  if (typeof dados.resposta !== "string" || !dados.resposta.trim()) return null;
  if (dados.resposta.trim().length > 4000 || !Array.isArray(dados.citacoes)) return null;
  if (!dados.citacoes.length || dados.citacoes.length > 5) return null;
  const citacoes: Citacao[] = [];
  for (const item of dados.citacoes) {
    if (typeof item !== "object" || item === null) return null;
    const c = item as Record<string, unknown>;
    if (typeof c.documentoId !== "string" || typeof c.pagina !== "number") return null;
    if (!recuperados.some((r) => r.documentoId === c.documentoId && r.pagina === c.pagina)) {
      return null;
    }
    citacoes.push({ documentoId: c.documentoId, pagina: c.pagina });
  }
  return { resposta: dados.resposta.trim(), citacoes };
}

export function dividirTrechos(paginas: { pagina: number; texto: string }[]) {
  const trechos: { pagina: number; ordem: number; texto: string }[] = [];
  for (const pagina of paginas) {
    const texto = pagina.texto.replace(/\s+/g, " ").trim();
    for (let i = 0; i < texto.length; i += 1100) {
      const parte = texto.slice(i, i + 1100).trim();
      if (parte.length >= 30) {
        trechos.push({ pagina: pagina.pagina, ordem: trechos.length, texto: parte });
      }
    }
  }
  return trechos.slice(0, 200);
}
