/**
 * Importa a seed real local (planilha oficial exportada) e gera a seed do app
 * já sanitizada: sem e-mail, telefone ou LinkedIn. A seed real NÃO vai para
 * repositório público; o arquivo gerado fica fora do Git (ver .gitignore).
 *
 * Uso: node scripts/import-seed.mjs [caminho-da-seed-origem]
 * Padrão: ../virtusolis/prospectos-seed.json
 */
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const sourcePath = resolve(process.argv[2] ?? resolve(here, "../../virtusolis/prospectos-seed.json"));
const outPath = resolve(here, "../src/data/generated/seed.json");

const raw = JSON.parse(readFileSync(sourcePath, "utf8"));

const slug = (name) =>
  name
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");

// Aliases explícitos: nome da empresa nos contatos -> nome da conta.
// Sem alias e sem conta correspondente, o contato fica órfão (não é descartado).
const ACCOUNT_ALIASES = {
  "MODEC Brasil": "MODEC",
  "Saipem Brasil": "Saipem",
  "DOF Brasil": "DOF",
  "Trident Energy Brasil": "Trident Energy",
};

const accounts = raw.empresas.map((e) => ({
  id: slug(e["Empresa"]),
  name: e["Empresa"],
  priority: e["Prioridade"],
  segment: e["Segmento"],
  category: e["Categoria"],
  potential: e["Potencial comercial"],
  status: e["Status"],
  helideck: e["Tem helideck?"] ?? null,
  portfolio: e["Portfólio aplicável"],
  coreFit: (() => {
    const fit = String(e["Aderência ao núcleo offshore/naval"]);
    if (fit.startsWith("Núcleo")) return "nucleo";
    if (fit.startsWith("Adjacente")) return "adjacente";
    throw new Error(`Aderência desconhecida para ${e["Empresa"]}: ${fit} (onshore não entra disfarçado)`);
  })(),
  coreFitBasis: e["Base da classificação"],
  origin: e["Origem"],
  portal: {
    name: e["Portal de RFQ/compras"],
    identified: e["Portal de RFQ/compras"] !== "Não identificado publicamente",
    confidence: e["Confiança do portal"],
    source: e["Fonte do portal"] ?? null,
    note: e["Observação do portal"] ?? null,
  },
}));

const accountByName = new Map(accounts.map((a) => [a.name, a]));

const contacts = raw.contatos.map((c, i) => {
  const accountName = ACCOUNT_ALIASES[c["Empresa"]] ?? c["Empresa"];
  const account = accountByName.get(accountName) ?? null;
  // Sanitização: E-mail, Telefone e LinkedIn são descartados aqui e nunca
  // chegam ao arquivo gerado nem à UI.
  return {
    id: `contato-${i + 1}`,
    accountId: account?.id ?? null,
    accountNameRaw: c["Empresa"],
    name: c["Nome"],
    role: c["Cargo"],
    area: c["Área"],
    buyingRole: c["Papel no ciclo de compra"],
    productFit: {
      Frictape: c["Frictape"],
      Roxtec: c["Roxtec"],
      Dropsafe: c["Dropsafe"],
      "Wolf Safety": c["Wolf Safety"],
    },
    fullPortfolioFit: c["Aptidão ao portfólio completo"],
    confidence: c["Confiança"],
    origin: c["Origem"],
  };
});

const offers = raw.ofertas.map((o) => ({
  accountId: accountByName.get(o["Empresa"])?.id ?? slug(o["Empresa"]),
  accountName: o["Empresa"],
  priority: o["Prioridade"],
  segment: o["Segmento"],
  strongestFit: o["Maior aderência"],
  openingOffer: o["Oferta para abrir a conta"],
  crossSell: o["Cross-sell na sequência"],
  rationale: o["Justificativa"],
  buyerContact: o["Contato comprador"],
  specifierContact: o["Contato especificador/aprovador"],
  nextListAction: o["Próxima ação de lista"],
}));

const seed = {
  generatedAt: new Date().toISOString(),
  source: "Planilha oficial Virtusolis_Prospectos_Unificado.xlsx (export local)",
  accounts,
  contacts,
  offers,
  orphanContacts: contacts.filter((c) => c.accountId === null),
};

// Varredura de texto livre: e-mail, telefone ou URL em qualquer campo
// reprova o import — sanitização não é só remover colunas nomeadas.
const SENSITIVE = /[\w.+-]+@[\w-]+\.[\w.]+|https?:\/\/|linkedin\.com|\+?\d[\d\s().-]{8,}\d/i;
const serialized = JSON.stringify({ accounts, contacts, offers });
const sensitiveHit = serialized.match(SENSITIVE);
if (sensitiveHit) {
  console.error(`Seed reprovada na varredura de dados sensíveis: "${sensitiveHit[0]}"`);
  process.exit(1);
}

// Validação dura: se a seed mudar de forma, o import falha em vez de chutar.
const checks = [
  ["contas", accounts.length, 70],
  ["contatos", contacts.length, 106],
  ["ofertas", offers.length, 70],
];
for (const [label, got, expected] of checks) {
  if (got !== expected) {
    console.error(`Seed inválida: ${label} = ${got}, esperado ${expected}`);
    process.exit(1);
  }
}

mkdirSync(dirname(outPath), { recursive: true });
writeFileSync(outPath, JSON.stringify(seed, null, 2));
console.log(
  `Seed gerada: ${accounts.length} contas, ${contacts.length} contatos ` +
    `(${seed.orphanContacts.length} órfãos), ${offers.length} ofertas -> ${outPath}`,
);
