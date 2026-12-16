import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { buildAccountCard } from "../src/domain/radarCard";
import { foldText } from "../src/domain/text";
import { hasMarginLeak } from "../src/domain/translator";
import syntheticSeed from "../src/data/seed.example.json";
import type { SeedData } from "../src/domain/types";

const realSeedPath = resolve(process.cwd(), "src/data/generated/seed.json");
const hasRealSeed = existsSync(realSeedPath);
const realSeed = (hasRealSeed
  ? JSON.parse(readFileSync(realSeedPath, "utf8"))
  : { accounts: [], contacts: [], offers: [], orphanContacts: [] }) as SeedData;
const exampleSeed = syntheticSeed as unknown as SeedData;

function cardFor(seed: SeedData, accountId: string) {
  const account = seed.accounts.find((a) => a.id === accountId);
  const offer = seed.offers.find((o) => o.accountId === accountId);
  if (!account || !offer) throw new Error(`conta sem oferta: ${accountId}`);
  return buildAccountCard(account, offer);
}

describe("card da conta para o Workspace", () => {
  it("leva título e todos os campos combinados, sem observação do portal", () => {
    const card = cardFor(exampleSeed, "operadora-exemplo");
    expect(card.title).toBe("Conta: Operadora Exemplo");
    expect(card.body).toContain("Nome: Operadora Exemplo");
    expect(card.body).toContain("Prioridade: A");
    expect(card.body).toContain("Segmento: Operadoras");
    expect(card.body).toContain("Maior aderência: Frictape");
    expect(card.body).toContain("Oferta de abertura: Rede de helideck (exemplo)");
    expect(card.body).toContain("Cross-sell: Wolf Safety em área classificada (exemplo)");
    expect(card.body).toContain("Portal: Portal Exemplo (confiança alta)");
    expect(card.body).toContain("Próxima ação de lista: Nenhuma — dado sintético");
    expect(card.body).not.toContain("Exemplo sintético");
  });

  it("portal não identificado vai sem confiança", () => {
    const unidentified = exampleSeed.accounts.find((a) => !a.portal.identified);
    expect(unidentified).toBeDefined();
    const card = cardFor(exampleSeed, unidentified!.id);
    expect(card.body).toContain(`Portal: ${unidentified!.portal.name}`);
    expect(card.body).not.toContain("confiança");
  });
});

// Oferta, cross-sell e próxima ação são texto livre: o card de nenhuma conta
// pode citar contato (vinculado, comprador, especificador ou órfão) nem
// termo da trava de margem. Roda na sintética no CI e na real localmente.
function expectNoLeakInAnyCard(seed: SeedData) {
  const names = new Set<string>();
  const addName = (name: string) => {
    if (/[a-zà-ÿ]/i.test(name)) names.add(name);
  };
  for (const contact of [...seed.contacts, ...seed.orphanContacts]) addName(contact.name);
  for (const offer of seed.offers) {
    addName(offer.buyerContact);
    addName(offer.specifierContact);
  }
  expect(seed.accounts.length).toBeGreaterThan(0);
  for (const account of seed.accounts) {
    const card = cardFor(seed, account.id);
    const text = foldText(`${card.title}\n${card.body}`);
    for (const name of names) {
      expect(text.includes(foldText(name)), `card de conta cita contato`).toBe(false);
    }
    expect(hasMarginLeak(`${card.title}\n${card.body}`), "card cita margem").toBe(false);
  }
  return seed.accounts.length;
}

describe("card de todas as contas não vaza contato nem margem", () => {
  it("base sintética", () => {
    expect(expectNoLeakInAnyCard(exampleSeed)).toBe(exampleSeed.accounts.length);
  });

  it.skipIf(!hasRealSeed)("base real local", () => {
    expect(expectNoLeakInAnyCard(realSeed)).toBe(realSeed.accounts.length);
  });
});
