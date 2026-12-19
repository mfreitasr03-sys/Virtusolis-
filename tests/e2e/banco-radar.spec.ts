import { expect, test, type APIRequestContext } from "@playwright/test";
import { cadastrarEquipe, entrarComo, tokens } from "./tokens";

/** Gera um .xlsx mínimo (zip sem compressão) com as três abas fictícias. */
function planilhaXlsx(empresas = ["Operadora da Planilha", ...CONTAS_COMUNS]): Buffer {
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
      ...empresas.map((empresa) => [empresa, "A", "Operadoras", "FPSO com helideck", "Sim",
        "Núcleo offshore", "Portal da Planilha", "Alta", ""]),
    ])],
    ["xl/worksheets/sheet2.xml", aba([
      ["Empresa", "Nome", "Cargo", "Papel no ciclo de compra"],
      ...empresas.map((empresa) => [empresa, "Compradora da Planilha", "Gerente de Suprimentos",
        "Comprador direto (processo de compra)"]),
    ])],
    ["xl/worksheets/sheet3.xml", aba([
      ["Empresa", "Maior aderência", "Oferta para abrir a conta",
        "Cross-sell na sequência", "Contato comprador",
        "Contato especificador/aprovador", "Próxima ação de lista"],
      ...empresas.map((empresa) => [empresa, "Frictape", "Rede de helideck", "Wolf Safety",
        "Compradora da Planilha", "Especificador da Planilha", "Confirmar canal"]),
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

const CONTAS_COMUNS = [
  "Base Conhecida Um", "Base Conhecida Dois",
  "Base Conhecida Três", "Base Conhecida Quatro",
];

function slug(nome: string): string {
  return nome.normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
}

/**
 * Deixa o banco compartilhado numa base conhecida antes de cada largura:
 * as quatro contas comuns da planilha mais uma antiga. Importar a planilha
 * pela tela troca a antiga pela nova removendo 1 de 5 contas (20% exatos),
 * sem confirmação extra e sem depender do que outro teste deixou.
 */
async function prepararBaseConhecida(request: APIRequestContext) {
  const empresas = [...CONTAS_COMUNS, "Operadora Antiga da Base"];
  const cabecalhos = {
    "cf-access-jwt-assertion": tokens().admin,
    origin: "http://127.0.0.1:3100",
  };
  const inicio = await request.post("/api/radar/importar/iniciar", {
    headers: cabecalhos, data: { totalPartes: 1 },
  });
  expect(inicio.ok()).toBeTruthy();
  const { importacaoId } = (await inicio.json()) as { importacaoId: string };
  const parte = await request.post("/api/radar/importar/partes", {
    headers: cabecalhos,
    data: {
      importacaoId,
      numero: 0,
      bloco: {
        contas: empresas.map((nome) => ({
          id: slug(nome), name: nome, priority: "A", segment: "Operadoras",
          potential: "FPSO com helideck", helideck: "Sim", coreFit: "nucleo",
          portal: {
            name: "Portal da Planilha", identified: true,
            confidence: "Alta", note: null,
          },
        })),
        contatos: empresas.map((empresa) => ({
          id: slug(`Compradora da Planilha ${empresa}`),
          accountId: slug(empresa), empresaNome: empresa,
          name: "Compradora da Planilha", role: "Gerente de Suprimentos",
          buyingRole: "Comprador direto (processo de compra)",
        })),
        ofertas: empresas.map((empresa) => ({
          accountId: slug(empresa), strongestFit: "Frictape",
          openingOffer: "Rede de helideck", crossSell: "Wolf Safety",
          buyerContact: "Compradora da Planilha",
          specifierContact: "Especificador da Planilha",
          nextListAction: "Confirmar canal",
        })),
      },
    },
  });
  expect(parte.ok()).toBeTruthy();
  const conferencia = await request.post("/api/radar/importar/conferir", {
    headers: cabecalhos, data: { importacaoId },
  });
  expect(conferencia.ok()).toBeTruthy();
  // Redefinir a base compartilhada pode remover mais de 20% do estado
  // anterior; a confirmação é do preparo, não do comportamento em teste.
  const confirmacao = await request.post("/api/radar/importar/confirmar", {
    headers: cabecalhos,
    data: { importacaoId, confirmacaoExtra: true, confirmacaoRemocao: true },
  });
  expect(confirmacao.ok()).toBeTruthy();
}

// Contas novas por largura e execução: reutilizar o mesmo nome faria a
// segunda largura reativar uma conta inativa, não importar uma nova.
const execucao = Date.now().toString(36);

for (const width of [1280, 390]) {
  test(`administrador importa a planilha e a conta aparece no Radar em ${width}px`, async ({ page, request }) => {
    const contaNova = `Operadora da Planilha ${width} ${execucao}`;
    const contaSubstituta = `Operadora Substituta ${width} ${execucao}`;
    await cadastrarEquipe(request);
    await prepararBaseConhecida(request);
    await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });
    await entrarComo(page, tokens().admin);
    await page.goto("/radar", { waitUntil: "networkidle" });
    await expect(page.getByText("identificador de cada conta e contato vem do nome")).toBeVisible();

    await page.getByLabel("Planilha oficial da base do Radar").setInputFiles({
      name: "planilha-ficticia.xlsx",
      mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      buffer: planilhaXlsx([contaNova, ...CONTAS_COMUNS]),
    });
    await expect(page.getByText("Conferência da importação")).toBeVisible();
    await expect(page.getByText(
      /Contas: 5 na planilha · 1 novos · 0 alterados · 0 reativados · 1 removidos/,
    )).toBeVisible();
    await expect(page.getByText(/Estimativa:/)).toBeVisible();
    // Remover 1 de 5 contas é 20% exatos: sem confirmação extra.
    await expect(page.getByLabel(/Entendo que \d+ conta\(s\) sairão da base/)).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Confirmar importação" })).toBeEnabled();
    await page.getByRole("button", { name: "Confirmar importação" }).click();
    await expect(page.getByText("Base do Radar atualizada a partir da planilha.")).toBeVisible();
    await expect(
      page.locator(".account-list article.card a", { hasText: contaNova }),
    ).toBeVisible();

    // Teste próprio da confirmação extra: trocar a base removendo 5 de 5 contas (100%).
    await page.getByLabel("Planilha oficial da base do Radar").setInputFiles({
      name: "planilha-substituta.xlsx",
      mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      buffer: planilhaXlsx([contaSubstituta]),
    });
    await expect(page.getByText(/remove 5 de 5 contas ativas \(100%\)/)).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Confirmar importação" }),
    ).toBeDisabled();
    await page
      .getByLabel(/Entendo que 5 conta\(s\) sairão da base/)
      .check();
    await page.getByRole("button", { name: "Confirmar importação" }).click();
    await expect(page.getByText("Base do Radar atualizada a partir da planilha.")).toBeVisible();
    await expect(
      page.locator(".account-list article.card a", { hasText: contaSubstituta }),
    ).toBeVisible();

    // Quem não pode ver contatos nem margem não vê os dois no detalhe.
    await entrarComo(page, tokens().processos);
    await page.goto(`/radar?conta=${slug(contaSubstituta)}`, { waitUntil: "networkidle" });
    await expect(page.locator("article.card h2").first()).toHaveText(contaSubstituta);
    await expect(page.getByText("Compradora da Planilha")).toHaveCount(0);
    await expect(page.getByText("Estratégia de margem:")).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Escolher planilha oficial" })).toHaveCount(0);
  });
}
