import { foldText } from "./text";

/**
 * Feed Offshore (MVP): só fontes verdes validadas em 31/12/2026 —
 * ANP (RSS oficial), Splash247 e Offshore Energy (RSS público) e
 * GDELT DOC API (descoberta, com citação). Guardamos só metadados e
 * link original: nunca texto integral nem imagem de terceiros.
 * Fontes amarelas/vermelhas e X ficam fora até autorização/licença.
 */
type CategoriaFeed =
  | "brasil" | "internacional" | "regulatorio" | "contratos" | "fpso-naval" | "seguranca";

export interface FonteFeed {
  id: string;
  nome: string;
  tipo: "primaria" | "imprensa" | "descoberta";
  url: string;
  formato: "rss" | "gdelt";
  categoriaBase: CategoriaFeed;
  /** Hosts aceitos no redirect da coleta e no link do item: item sob o
   * selo da fonte nunca aponta para domínio estranho (anti-phishing).
   * GDELT é descoberta: o link é da imprensa encontrada, sem selo de
   * fonte primária, então a lista vazia libera host público qualquer. */
  dominios: string[];
}

export const FONTES_FEED: FonteFeed[] = [
  { id: "anp", nome: "ANP", tipo: "primaria", url: "https://www.gov.br/anp/rss.xml", formato: "rss", categoriaBase: "regulatorio", dominios: ["gov.br"] },
  { id: "splash247", nome: "Splash247", tipo: "imprensa", url: "https://splash247.com/category/offshore/feed/", formato: "rss", categoriaBase: "internacional", dominios: ["splash247.com"] },
  { id: "offshore-energy", nome: "Offshore Energy", tipo: "imprensa", url: "https://www.offshore-energy.biz/feed/", formato: "rss", categoriaBase: "internacional", dominios: ["offshore-energy.biz"] },
  {
    id: "gdelt", nome: "GDELT (descoberta)", tipo: "descoberta", formato: "gdelt", categoriaBase: "brasil", dominios: [],
    url: "https://api.gdeltproject.org/api/v2/doc/doc?query=" +
      encodeURIComponent('(FPSO OR "offshore Brasil" OR Petrobras OR "pré-sal") sourcelang:por') +
      "&mode=artlist&maxrecords=50&format=json&sort=datedesc",
  },
];

export interface ItemFeedBruto {
  titulo: string;
  link: string;
  publicadoEm: string | null;
}

export interface ItemFeed extends ItemFeedBruto {
  fonteId: string;
  fonte: string;
  tipoFonte: FonteFeed["tipo"];
  categoria: CategoriaFeed;
  relevancia: number;
  contaCitada: string | null;
  produto: string | null;
  chaveDedupe: string;
  tituloNorm: string;
  linkNorm: string;
}

/** Host dentro dos domínios da fonte (subdomínio conta), sem credencial
 * embutida na URL. Fonte de descoberta aceita host público qualquer. */
export function hostPermitido(fonte: FonteFeed, endereco: string): boolean {
  let url: URL;
  try {
    url = new URL(endereco);
  } catch {
    return false;
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") return false;
  if (url.username || url.password) return false;
  const host = url.hostname.toLowerCase();
  if (!host.includes(".")) return false;
  if (fonte.dominios.length === 0) return true;
  return fonte.dominios.some((d) => host === d || host.endsWith(`.${d}`));
}

/** URL comparável entre coletas: sem fragmento nem parâmetro de campanha. */
export function normalizarLink(link: string): string {
  try {
    const url = new URL(link);
    url.hash = "";
    for (const chave of [...url.searchParams.keys()]) {
      if (chave.startsWith("utm_") || chave === "fbclid" || chave === "gclid") {
        url.searchParams.delete(chave);
      }
    }
    const caminho = url.pathname.replace(/\/+$/, "") || "/";
    const busca = url.searchParams.toString();
    return `${url.protocol}//${url.hostname.toLowerCase()}${url.port ? `:${url.port}` : ""}${caminho}${busca ? `?${busca}` : ""}`;
  } catch {
    return "";
  }
}

function tituloNormalizado(titulo: string): string {
  return foldText(titulo).replace(/[^a-z0-9 ]/g, " ").replace(/\s+/g, " ").trim();
}

const PRODUTOS = ["Frictape", "Roxtec", "Dropsafe", "Wolf Safety"];
const TERMOS_SEGURANCA = ["seguranca", "acidente", "incendio", "explosao", "safety", "helideck", "evacuacao"];
const TERMOS_CONTRATO = ["contrato", "contract", "licitacao", "rfq", "procurement", "aquisicao", "award", "charter", "afretamento"];
const TERMOS_FPSO = ["fpso", "plataforma", "estaleiro", "shipyard", "embarcacao", "vessel", "naval", "subsea", "sonda", "rig"];
const TERMOS_BRASIL = ["brasil", "brazil", "petrobras", "pre-sal", "buzios", "mero", "bacalhau", "santos", "campos", "anp"];
const TERMOS_OFFSHORE = [...TERMOS_FPSO, "offshore", "petroleo", "oil", "gas", "exploracao", "producao", "petrobras"];

function contem(texto: string, termos: string[]): boolean {
  return termos.some((t) => texto.includes(foldText(t)));
}

function classificarCategoria(titulo: string, base: CategoriaFeed): CategoriaFeed {
  const t = foldText(titulo);
  if (contem(t, TERMOS_SEGURANCA)) return "seguranca";
  if (contem(t, TERMOS_CONTRATO)) return "contratos";
  if (contem(t, TERMOS_FPSO)) return "fpso-naval";
  if (base === "regulatorio") return "regulatorio";
  if (contem(t, TERMOS_BRASIL)) return "brasil";
  return base;
}

/** Relevância comercial: conta da base pesa mais; onshore fica fora. */
function pontuarItem(
  titulo: string,
  tipoFonte: FonteFeed["tipo"],
  contasBase: string[],
): { relevancia: number; contaCitada: string | null; produto: string | null; fora: boolean } {
  const t = foldText(titulo);
  // Fronteira de palavra: conta curta não casa dentro de outra palavra.
  const contaCitada = contasBase.find((nome) => {
    if (nome.length < 4) return false;
    const alvo = foldText(nome).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    return new RegExp(`(^|[^a-z0-9])${alvo}([^a-z0-9]|$)`).test(t);
  }) ?? null;
  const produto = PRODUTOS.find((p) => t.includes(foldText(p))) ?? null;
  const fora = t.includes("onshore") && !contem(t, ["offshore", "fpso"]);
  let relevancia = 0;
  if (contaCitada) relevancia += 50;
  if (produto) relevancia += 25;
  if (contem(t, TERMOS_CONTRATO)) relevancia += 20;
  if (contem(t, TERMOS_FPSO)) relevancia += 15;
  if (contem(t, TERMOS_SEGURANCA)) relevancia += 15;
  if (contem(t, TERMOS_BRASIL)) relevancia += 10;
  if (tipoFonte === "primaria") relevancia += 10;
  return { relevancia, contaCitada, produto, fora };
}

/** Título inteiro + dia de publicação: mesmo título em outra data é
 * notícia nova e reentra; a janela entre coletas é conferida no worker. */
function chaveDedupeFeed(titulo: string, publicadoEm: string | null): string {
  const dia = publicadoEm ? publicadoEm.slice(0, 10) : "sem-data";
  return `${tituloNormalizado(titulo)}|${dia}`;
}

const PRIORIDADE_FONTE: Record<FonteFeed["tipo"], number> = {
  primaria: 3, imprensa: 2, descoberta: 1,
};

/** Notícia melhor substitui a guardada: primária vence, depois relevância. */
export function itemMelhorQue(
  novo: { tipoFonte: FonteFeed["tipo"]; relevancia: number },
  atual: { tipoFonte: string; relevancia: number },
): boolean {
  const prioridadeAtual = PRIORIDADE_FONTE[atual.tipoFonte as FonteFeed["tipo"]] ?? 0;
  if (PRIORIDADE_FONTE[novo.tipoFonte] !== prioridadeAtual) {
    return PRIORIDADE_FONTE[novo.tipoFonte] > prioridadeAtual;
  }
  return novo.relevancia > atual.relevancia;
}

export function montarItens(
  fonte: FonteFeed,
  brutos: ItemFeedBruto[],
  contasBase: string[],
): ItemFeed[] {
  const itens: ItemFeed[] = [];
  for (const bruto of brutos) {
    const titulo = bruto.titulo.trim().slice(0, 300);
    if (!titulo || !hostPermitido(fonte, bruto.link)) continue;
    // ANP publica muito ato administrativo: só entra sinal offshore/E&P.
    if (fonte.id === "anp" && !contem(foldText(titulo), TERMOS_OFFSHORE)) continue;
    const pontos = pontuarItem(titulo, fonte.tipo, contasBase);
    if (pontos.fora) continue;
    itens.push({
      titulo,
      link: bruto.link.slice(0, 1000),
      publicadoEm: bruto.publicadoEm,
      fonteId: fonte.id,
      fonte: fonte.nome,
      tipoFonte: fonte.tipo,
      categoria: classificarCategoria(titulo, fonte.categoriaBase),
      relevancia: pontos.relevancia,
      contaCitada: pontos.contaCitada,
      produto: pontos.produto,
      chaveDedupe: chaveDedupeFeed(titulo, bruto.publicadoEm),
      tituloNorm: tituloNormalizado(titulo),
      linkNorm: normalizarLink(bruto.link),
    });
  }
  return itens;
}

/** Mesma notícia em vários portais (mesmo título no dia ou mesma URL
 * normalizada): fica a primária/mais relevante. */
export function deduplicarItens(itens: ItemFeed[]): ItemFeed[] {
  const escolhidos: ItemFeed[] = [];
  for (const item of itens) {
    const indice = escolhidos.findIndex((atual) =>
      atual.chaveDedupe === item.chaveDedupe ||
      (item.linkNorm !== "" && atual.linkNorm === item.linkNorm));
    if (indice === -1) escolhidos.push(item);
    else if (itemMelhorQue(item, escolhidos[indice])) escolhidos[indice] = item;
  }
  return escolhidos.sort(
    (a, b) => b.relevancia - a.relevancia ||
      (b.publicadoEm ?? "").localeCompare(a.publicadoEm ?? ""),
  );
}

function desescaparXml(texto: string): string {
  return texto
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'")
    .replace(/<[^>]+>/g, "").trim();
}

function campoXml(bloco: string, tag: string): string {
  const achado = bloco.match(new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)</${tag}>`, "i"));
  return achado ? desescaparXml(achado[1]) : "";
}

/** RSS 2.0/Atom mínimo: título, link e data. Nada de resumo/texto. */
export function lerRss(xml: string): ItemFeedBruto[] {
  const blocos = xml.match(/<item[\s>][\s\S]*?<\/item>|<entry[\s>][\s\S]*?<\/entry>/gi) ?? [];
  return blocos.slice(0, 60).map((bloco) => {
    const linkAtom = bloco.match(/<link[^>]*href="([^"]+)"/i)?.[1] ?? "";
    const data = campoXml(bloco, "pubDate") || campoXml(bloco, "published") || campoXml(bloco, "updated");
    const instante = data ? Date.parse(data) : NaN;
    return {
      titulo: campoXml(bloco, "title"),
      link: campoXml(bloco, "link") || linkAtom,
      publicadoEm: Number.isNaN(instante) ? null : new Date(instante).toISOString(),
    };
  }).filter((item) => item.titulo && item.link);
}

export function lerGdelt(json: unknown): ItemFeedBruto[] {
  const artigos = (json as { articles?: unknown })?.articles;
  if (!Array.isArray(artigos)) return [];
  return artigos.slice(0, 50).flatMap((artigo) => {
    const a = artigo as { title?: unknown; url?: unknown; seendate?: unknown };
    if (typeof a.title !== "string" || typeof a.url !== "string") return [];
    const bruto = typeof a.seendate === "string" ? a.seendate : "";
    const instante = Date.parse(
      bruto.replace(/^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})Z$/, "$1-$2-$3T$4:$5:$6Z"),
    );
    return [{
      titulo: a.title,
      link: a.url,
      publicadoEm: Number.isNaN(instante) ? null : new Date(instante).toISOString(),
    }];
  });
}
