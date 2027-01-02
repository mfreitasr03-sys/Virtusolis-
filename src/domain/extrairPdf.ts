// Extração de texto do PDF com pdf.js, no navegador de quem envia: o
// número da página é o real do documento, inclusive em PDF comprimido e
// de várias páginas. PDF só com imagem não extrai e o envio é recusado.
export async function extrairPaginasPdf(
  dados: Uint8Array,
): Promise<{ pagina: number; texto: string }[]> {
  const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
  if (typeof window !== "undefined") {
    pdfjs.GlobalWorkerOptions.workerSrc = new URL(
      "pdfjs-dist/legacy/build/pdf.worker.min.mjs",
      import.meta.url,
    ).toString();
  }
  const documento = await pdfjs.getDocument({ data: dados }).promise;
  try {
    const paginas: { pagina: number; texto: string }[] = [];
    for (let numero = 1; numero <= documento.numPages; numero++) {
      const pagina = await documento.getPage(numero);
      const conteudo = await pagina.getTextContent();
      const texto = conteudo.items
        .map((item) => ("str" in item ? item.str + (item.hasEOL ? "\n" : " ") : ""))
        .join("")
        .replace(/\s+/g, " ")
        .trim();
      if (texto) paginas.push({ pagina: numero, texto });
    }
    return paginas;
  } finally {
    await documento.destroy();
  }
}
