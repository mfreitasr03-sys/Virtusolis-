/**
 * Importa a seed real local (planilha oficial exportada) e gera a seed do app
 * já sanitizada: sem e-mail, telefone ou LinkedIn. A seed real NÃO vai para
 * repositório público; o arquivo gerado fica fora do Git (ver .gitignore).
 *
 * Uso: node scripts/import-seed.mjs [caminho-da-seed-origem] [caminho-de-saida]
 * Padrão: origem ../virtusolis/prospectos-seed.json,
 * saída src/data/generated/seed.json (fora do Git).
 */
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const sourcePath = resolve(process.argv[2] ?? resolve(here, "../../virtusolis/prospectos-seed.json"));
const outPath = resolve(process.argv[3] ?? resolve(here, "../src/data/generated/seed.json"));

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
  potential: e["Potencial comercial"],
  helideck: e["Tem helideck?"] ?? null,
  coreFit: (() => {
    const fit = String(e["Aderência ao núcleo offshore/naval"]);
    if (fit.startsWith("Núcleo")) return "nucleo";
    if (fit.startsWith("Adjacente")) return "adjacente";
    throw new Error(`Aderência desconhecida para ${e["Empresa"]}: ${fit} (onshore não entra disfarçado)`);
  })(),
  portal: {
    name: e["Portal de RFQ/compras"],
    identified: e["Portal de RFQ/compras"] !== "Não identificado publicamente",
    confidence: e["Confiança do portal"],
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
    name: c["Nome"],
    role: c["Cargo"],
    buyingRole: c["Papel no ciclo de compra"],
  };
});

// Normalização na importação (não na renderização): a frase de abordagem
// vira a instrução sem abordagem já na seed gerada. Seed real antiga
// precisa ser reimportada para refletir isto.
const normalizeNextListAction = (text) =>
  String(text ?? "").replace(
    /confirmar canal de compras com o contato mapeado antes de qualquer abordagem/i,
    "Confirmar canal de compras — sem abordagem; aguardar palavra de Marlon",
  );

const offers = raw.ofertas.map((o) => ({
  accountId: accountByName.get(o["Empresa"])?.id ?? null,
  strongestFit: o["Maior aderência"],
  openingOffer: o["Oferta para abrir a conta"],
  crossSell: o["Cross-sell na sequência"],
  buyerContact: o["Contato comprador"],
  specifierContact: o["Contato especificador/aprovador"],
  nextListAction: normalizeNextListAction(o["Próxima ação de lista"]),
}));

const seed = {
  accounts,
  contacts,
  offers,
  orphanContacts: contacts.filter((c) => c.accountId === null),
};

// Varredura de texto livre: e-mail, telefone ou URL em qualquer campo
// reprova o import — sanitização não é só remover colunas nomeadas.
const SENSITIVE = /[\w.+-]+@[\w-]+\.[\w.]+|https?:\/\/|linkedin\.com|\+?\d[\d\s().-]{8,}\d/i;
const serialized = JSON.stringify({ accounts, contacts, offers });
if (SENSITIVE.test(serialized)) {
  // Sem imprimir o dado encontrado: ele é justamente o dado sensível.
  console.error("Seed reprovada na varredura de dados sensíveis (dado não exibido).");
  process.exit(1);
}

// Integridade (sem totais fixos: a base pode crescer): listas não vazias,
// ids únicos, campos obrigatórios presentes e toda oferta ligada a uma
// conta. Se a seed mudar de forma, o import falha em vez de chutar.
const problems = [];
const requireList = (label, list) => {
  if (!Array.isArray(list) || list.length === 0) problems.push(`${label}: lista vazia ou ausente`);
};
requireList("contas", accounts);
requireList("contatos", contacts);
requireList("ofertas", offers);

const requireUniqueIds = (label, list) => {
  const seen = new Set();
  for (const item of list) {
    if (seen.has(item.id)) problems.push(`${label}: id duplicado "${item.id}"`);
    seen.add(item.id);
  }
};
requireUniqueIds("contas", accounts);
requireUniqueIds("contatos", contacts);

const isBlank = (value) => value === undefined || value === null || String(value).trim() === "";
const requireFields = (label, list, fields) => {
  list.forEach((item, index) => {
    for (const field of fields) {
      if (isBlank(item[field])) problems.push(`${label}[${index}]: campo obrigatório ausente "${field}"`);
    }
  });
};
// helideck e portal.note são anuláveis de propósito; os demais, não.
requireFields("contas", accounts, ["id", "name", "priority", "segment", "potential", "coreFit"]);
accounts.forEach((account, index) => {
  for (const field of ["name", "confidence"]) {
    if (isBlank(account.portal?.[field])) {
      problems.push(`contas[${index}]: campo obrigatório ausente "portal.${field}"`);
    }
  }
});
requireFields("contatos", contacts, ["id", "name", "role", "buyingRole"]);
requireFields("ofertas", offers, [
  "strongestFit", "openingOffer", "crossSell",
  "buyerContact", "specifierContact", "nextListAction",
]);

const accountIds = new Set(accounts.map((a) => a.id));
offers.forEach((offer, index) => {
  if (!offer.accountId || !accountIds.has(offer.accountId)) {
    problems.push(`ofertas[${index}]: oferta sem conta correspondente`);
  }
});

if (problems.length > 0) {
  for (const problem of problems) console.error(`Seed inválida: ${problem}`);
  process.exit(1);
}

mkdirSync(dirname(outPath), { recursive: true });
writeFileSync(outPath, JSON.stringify(seed, null, 2));
console.log(
  `Seed gerada: ${accounts.length} contas, ${contacts.length} contatos ` +
    `(${seed.orphanContacts.length} órfãos), ${offers.length} ofertas -> ${outPath}`,
);
