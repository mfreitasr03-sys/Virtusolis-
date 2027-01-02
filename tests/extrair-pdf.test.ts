import { deflateSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { extrairPaginasPdf } from "../src/domain/extrairPdf";


// PDF fictício de 3 páginas com streams comprimidos (FlateDecode), como os
// folhetos reais. A página 2 é curta de propósito: o número real da página
// 3 não pode virar 2.
function pdfComprimido(textos: string[]): Uint8Array {
  const objetos: (string | Buffer)[] = [];
  const kids = textos.map((_, i) => `${3 + i * 2} 0 R`).join(" ");
  objetos[1] = "<< /Type /Catalog /Pages 2 0 R >>";
  objetos[2] = `<< /Type /Pages /Kids [${kids}] /Count ${textos.length} >>`;
  const fonte = 3 + textos.length * 2;
  textos.forEach((texto, i) => {
    const pagina = 3 + i * 2;
    objetos[pagina] =
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] ` +
      `/Contents ${pagina + 1} 0 R /Resources << /Font << /F1 ${fonte} 0 R >> >> >>`;
    const conteudo = deflateSync(
      `BT /F1 12 Tf 50 800 Td (${texto.replace(/([()\\])/g, "\\$1")}) Tj ET`,
    );
    objetos[pagina + 1] = Buffer.concat([
      Buffer.from(`<< /Length ${conteudo.length} /Filter /FlateDecode >>\nstream\n`),
      conteudo,
      Buffer.from("\nendstream"),
    ]);
  });
  objetos[fonte] = "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>";

  const partes: Buffer[] = [Buffer.from("%PDF-1.4\n")];
  const offsets: number[] = [];
  let tamanho = partes[0].length;
  for (let n = 1; n < objetos.length; n++) {
    offsets[n] = tamanho;
    const objeto = objetos[n];
    const corpo = Buffer.concat([
      Buffer.from(`${n} 0 obj\n`),
      Buffer.isBuffer(objeto) ? objeto : Buffer.from(objeto),
      Buffer.from("\nendobj\n"),
    ]);
    partes.push(corpo);
    tamanho += corpo.length;
  }
  const xref = [`xref\n0 ${objetos.length}\n0000000000 65535 f \n`];
  for (let n = 1; n < objetos.length; n++) {
    xref.push(`${String(offsets[n]).padStart(10, "0")} 00000 n \n`);
  }
  xref.push(
    `trailer\n<< /Size ${objetos.length} /Root 1 0 R >>\nstartxref\n${tamanho}\n%%EOF\n`,
  );
  partes.push(Buffer.from(xref.join("")));
  return new Uint8Array(Buffer.concat(partes));
}

describe("extração de PDF", () => {
  it("lê PDF comprimido de várias páginas com o número real de cada página", async () => {
    const paginas = await extrairPaginasPdf(pdfComprimido([
      "Perimeter Net safety net made of high tenacity rope material",
      "Curto",
      "Circle and H Netlight lighting for helideck perimeter safety",
    ]));
    expect(paginas.map((p) => p.pagina)).toEqual([1, 2, 3]);
    expect(paginas[0].texto).toContain("high tenacity rope");
    expect(paginas[2].texto).toContain("Netlight lighting");
  });
});
