import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { dashboardKpis } from "../src/domain/kpis";
import syntheticSeed from "../src/data/seed.example.json";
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

  it("invariantes de totais: somas fecham com as listas", () => {
    expect(seed.accounts.length).toBeGreaterThan(0);
    expect(seed.contacts.length).toBeGreaterThan(0);
    expect(seed.offers.length).toBeGreaterThan(0);
    expect(kpis.accounts).toBe(seed.accounts.length);
    expect(kpis.priorityA + kpis.priorityB + kpis.priorityC).toBe(kpis.accounts);
    expect(kpis.coreAccounts + kpis.adjacentAccounts).toBe(kpis.accounts);
    expect(kpis.portalsIdentified + kpis.portalsUnidentified).toBe(kpis.accounts);
    expect(kpis.contacts).toBe(seed.contacts.length);
    expect(kpis.directBuyers).toBeLessThanOrEqual(kpis.contacts);
    expect(kpis.orphanContacts).toBe(seed.orphanContacts.length);
  });

  it("abertura de conta coerente com as ofertas, Wolf não abre", () => {
    const opens = kpis.frictapeOpens + kpis.roxtecOpens + kpis.dropsafeOpens;
    expect(opens).toBeLessThanOrEqual(seed.offers.length);
    expect(kpis.frictapeConditional).toBeLessThanOrEqual(kpis.frictapeOpens);
    expect(seed.offers.filter((o) => o.strongestFit === "Wolf Safety")).toHaveLength(0);
  });

  it("vínculos: oferta e contato vinculado apontam para conta existente", () => {
    const ids = new Set(seed.accounts.map((a) => a.id));
    for (const o of seed.offers) expect(ids.has(o.accountId)).toBe(true);
    for (const c of seed.contacts) if (c.accountId !== null) expect(ids.has(c.accountId)).toBe(true);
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
    for (const orphan of seed.orphanContacts) expect(orphan.accountId).toBeNull();
  });
});

describe("seed sintética pública", () => {
  const seed = syntheticSeed as unknown as SeedData;
  const kpis = dashboardKpis(seed);
  it("carrega listas não vazias e KPIs coerentes", () => {
    expect(seed.accounts.length).toBeGreaterThan(0);
    expect(kpis.accounts).toBe(seed.accounts.length);
    expect(kpis.priorityA + kpis.priorityB + kpis.priorityC).toBe(kpis.accounts);
    expect(kpis.portalsIdentified + kpis.portalsUnidentified).toBe(kpis.accounts);
    expect(kpis.contacts).toBe(seed.contacts.length);
  });
  it("vínculos: contato e oferta apontam para conta existente", () => {
    const ids = new Set(seed.accounts.map((a) => a.id));
    for (const c of seed.contacts) if (c.accountId !== null) expect(ids.has(c.accountId)).toBe(true);
    for (const o of seed.offers) expect(ids.has(o.accountId)).toBe(true);
    for (const c of seed.orphanContacts) expect(c.accountId).toBeNull();
  });
});
