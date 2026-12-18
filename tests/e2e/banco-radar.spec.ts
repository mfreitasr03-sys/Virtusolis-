import { expect, test } from "@playwright/test";
import { cadastrarEquipe, entrarComo, tokens } from "./tokens";

/** Gera um .xlsx mínimo (zip sem compressão) com as três abas fictícias. */
function planilhaXlsx(empresa = "Operadora da Planilha"): Buffer {
  const escapar = (texto: string) =>
    texto.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  const aba = (linhas: string[][]) =>
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>` +
    linhas.map((linha, i) =>
      `<row r="${i + 1}">` + linha.map((celula, j) =>
        `<c r="${String.fromCharCode(65 + j)}${i + 1}" t="inlineStr"><is><t>${escapar(celula)}</t></is></c>`,
      ).join("") + `</row>`,
    ).join("") + `</sheetData></worksheet>`;
  const arquivos: [string, string][] = [
    ["[Content_Types].xml",
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
      `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">` +
      `<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>` +
      `<Default Extension="xml" ContentType="application/xml"/>` +
      `<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>` +
      [1, 2, 3].map((n) =>
        `<Override PartName="/xl/worksheets/sheet${n}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`,
      ).join("") + `</Types>`],
    ["_rels/.rels",
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
      `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
      `<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>` +
      `</Relationships>`],
    ["xl/workbook.xml",
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
      `<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" ` +
      `xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>` +
      `<sheet name="Clientes" sheetId="1" r:id="rId1"/>` +
      `<sheet name="Contatos" sheetId="2" r:id="rId2"/>` +
      `<sheet name="Oferta x Empresa" sheetId="3" r:id="rId3"/>` +
      `</sheets></workbook>`],
    ["xl/_rels/workbook.xml.rels",
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
      `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
      [1, 2, 3].map((n) =>
        `<Relationship Id="rId${n}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${n}.xml"/>`,
      ).join("") + `</Relationships>`],
    ["xl/worksheets/sheet1.xml", aba([
      ["Empresa", "Prioridade", "Segmento", "Potencial comercial", "Tem helideck?",
        "Aderência ao núcleo offshore/naval", "Portal de RFQ/compras",
        "Confiança do portal", "Observação do portal"],
      [empresa, "A", "Operadoras", "FPSO com helideck", "Sim",
        "Núcleo offshore", "Portal da Planilha", "Alta", ""],
    ])],
    ["xl/worksheets/sheet2.xml", aba([
      ["Empresa", "Nome", "Cargo", "Papel no ciclo de compra"],
      [empresa, "Compradora da Planilha", "Gerente de Suprimentos",
        "Comprador direto (processo de compra)"],
    ])],
    ["xl/worksheets/sheet3.xml", aba([
      ["Empresa", "Maior aderência", "Oferta para abrir a conta",
        "Cross-sell na sequência", "Contato comprador",
        "Contato especificador/aprovador", "Próxima ação de lista"],
      [empresa, "Frictape", "Rede de helideck", "Wolf Safety",
        "Compradora da Planilha", "Especificador da Planilha", "Confirmar canal"],
    ])],
  ];

  const crcTabela = Array.from({ length: 256 }, (_, n) => {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    return c >>> 0;
  });
  const crc32 = (dados: Buffer) => {
    let crc = 0xffffffff;
    for (const byte of dados) crc = crcTabela[(crc ^ byte) & 0xff] ^ (crc >>> 8);
    return (crc ^ 0xffffffff) >>> 0;
  };

  const locais: Buffer[] = [];
  const centrais: Buffer[] = [];
  let deslocamento = 0;
  for (const [nome, conteudo] of arquivos) {
    const nomeBuffer = Buffer.from(nome);
    const dados = Buffer.from(conteudo);
    const crc = crc32(dados);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(dados.length, 18);
    local.writeUInt32LE(dados.length, 22);
    local.writeUInt16LE(nomeBuffer.length, 26);
    locais.push(local, nomeBuffer, dados);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(dados.length, 20);
    central.writeUInt32LE(dados.length, 24);
    central.writeUInt16LE(nomeBuffer.length, 28);
    central.writeUInt32LE(deslocamento, 42);
    centrais.push(central, nomeBuffer);
    deslocamento += local.length + nomeBuffer.length + dados.length;
  }
  const fim = Buffer.alloc(22);
  fim.writeUInt32LE(0x06054b50, 0);
  fim.writeUInt16LE(arquivos.length, 8);
  fim.writeUInt16LE(arquivos.length, 10);
  fim.writeUInt32LE(centrais.reduce((soma, b) => soma + b.length, 0), 12);
  fim.writeUInt32LE(deslocamento, 16);
  return Buffer.concat([...locais, ...centrais, fim]);
}

for (const width of [1280, 390]) {
  test(`administrador importa a planilha e a conta aparece no Radar em ${width}px`, async ({ page, request }) => {
    await cadastrarEquipe(request);
    await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });
    await entrarComo(page, tokens().admin);
    await page.goto("/radar", { waitUntil: "networkidle" });
    await expect(page.getByText("identificador de cada conta e contato vem do nome")).toBeVisible();

    await page.getByLabel("Planilha oficial da base do Radar").setInputFiles({
      name: "planilha-ficticia.xlsx",
      mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      buffer: planilhaXlsx(),
    });
    await expect(page.getByText("Conferência da importação")).toBeVisible();
    await expect(page.getByText(/Contas: 1 na planilha/)).toBeVisible();
    await expect(page.getByText(/Estimativa:/)).toBeVisible();
    await page.getByRole("button", { name: "Confirmar importação" }).click();
    await expect(page.getByText("Base do Radar atualizada a partir da planilha.")).toBeVisible();
    await expect(
      page.locator(".account-list article.card a", { hasText: "Operadora da Planilha" }),
    ).toBeVisible();

    // Trocar a base removendo 1 de 1 conta (100%) exige confirmação extra.
    await page.getByLabel("Planilha oficial da base do Radar").setInputFiles({
      name: "planilha-substituta.xlsx",
      mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      buffer: planilhaXlsx("Operadora Substituta"),
    });
    await expect(page.getByText(/remove 1 de 1 contas ativas \(100%\)/)).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Confirmar importação" }),
    ).toBeDisabled();
    await page
      .getByLabel(/Entendo que 1 conta\(s\) sairão da base/)
      .check();
    await page.getByRole("button", { name: "Confirmar importação" }).click();
    await expect(page.getByText("Base do Radar atualizada a partir da planilha.")).toBeVisible();
    await expect(
      page.locator(".account-list article.card a", { hasText: "Operadora Substituta" }),
    ).toBeVisible();

    // Quem não pode ver contatos nem margem não vê os dois no detalhe.
    await entrarComo(page, tokens().processos);
    await page.goto("/radar?conta=operadora-substituta", { waitUntil: "networkidle" });
    await expect(page.locator("article.card h2").first()).toHaveText("Operadora Substituta");
    await expect(page.getByText("Compradora da Planilha")).toHaveCount(0);
    await expect(page.getByText("Estratégia de margem:")).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Escolher planilha oficial" })).toHaveCount(0);
  });
}
