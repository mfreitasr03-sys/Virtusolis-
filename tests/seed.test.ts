import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { dashboardKpis } from "../src/domain/kpis";
import type { SeedData } from "../src/domain/types";

const realSeedPath = resolve(process.cwd(), "src/data/generated/seed.json");
const hasRealSeed = existsSync(realSeedPath);

// A seed real (contatos nomeados) fica fora do Git; num clone público estes
// testes são pulados e valem os testes de regra + seed sintética.
describe.skipIf(!hasRealSeed)("seed real local — regras duras da base", () => {
  const seed = (hasRealSeed
    ? JSON.parse(readFileSync(realSeedPath, "utf8"))
    : { accounts: [], contacts: [], offers: [], orphanContacts: [] }) as SeedData;
  const kpis = dashboardKpis(seed);

  it("totais 70 contas / 106 contatos / 70 ofertas", () => {
    expect(seed.accounts).toHaveLength(70);
    expect(seed.contacts).toHaveLength(106);
    expect(seed.offers).toHaveLength(70);
  });

  it("prioridades 19 A / 23 B / 28 C", () => {
    expect([kpis.priorityA, kpis.priorityB, kpis.priorityC]).toEqual([19, 23, 28]);
  });

  it("núcleo offshore/naval 67 + 3 adjacentes, sem onshore", () => {
    expect(kpis.coreAccounts).toBe(67);
    expect(kpis.adjacentAccounts).toBe(3);
  });

  it("portais 43 identificados / 27 não identificados publicamente", () => {
    expect(kpis.portalsIdentified).toBe(43);
    expect(kpis.portalsUnidentified).toBe(27);
  });

  it("44 compradores diretos", () => {
    expect(kpis.directBuyers).toBe(44);
  });

  it("abertura de conta: Frictape 60 (12 condicionais), Roxtec 7, Dropsafe 3, Wolf 0", () => {
    expect(kpis.frictapeOpens).toBe(60);
    expect(kpis.frictapeConditional).toBe(12);
    expect(kpis.roxtecOpens).toBe(7);
    expect(kpis.dropsafeOpens).toBe(3);
    expect(seed.offers.filter((o) => o.strongestFit === "Wolf Safety")).toHaveLength(0);
  });

  it("toda conta A tem contato nomeado vinculado", () => {
    const accountIdsWithContact = new Set(
      seed.contacts.map((c) => c.accountId).filter(Boolean),
    );
    const aWithout = seed.accounts.filter(
      (a) => a.priority === "A" && !accountIdsWithContact.has(a.id),
    );
    expect(aWithout).toEqual([]);
  });

  it("seed gerada é sanitizada: sem e-mail, telefone ou LinkedIn", () => {
    const text = hasRealSeed ? readFileSync(realSeedPath, "utf8").toLowerCase() : "";
    expect(text).not.toContain("linkedin");
    expect(text).not.toContain("e-mail");
    expect(text).not.toContain("telefone");
  });

  it("contato órfão é preservado e sinalizado, não descartado", () => {
    expect(seed.orphanContacts).toHaveLength(1);
    expect(seed.orphanContacts[0].accountId).toBeNull();
  });
});
