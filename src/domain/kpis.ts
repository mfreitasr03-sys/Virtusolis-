import type { SeedData } from "./types";

export interface DashboardKpis {
  accounts: number;
  priorityA: number;
  priorityB: number;
  priorityC: number;
  coreAccounts: number;
  adjacentAccounts: number;
  contacts: number;
  directBuyers: number;
  portalsIdentified: number;
  portalsUnidentified: number;
  frictapeOpens: number;
  frictapeConditional: number;
  roxtecOpens: number;
  dropsafeOpens: number;
  orphanContacts: number;
}

export function dashboardKpis(seed: SeedData): DashboardKpis {
  const byPriority = (p: string) => seed.accounts.filter((a) => a.priority === p).length;
  const opens = (fit: string) => seed.offers.filter((o) => o.strongestFit === fit).length;
  return {
    accounts: seed.accounts.length,
    priorityA: byPriority("A"),
    priorityB: byPriority("B"),
    priorityC: byPriority("C"),
    coreAccounts: seed.accounts.filter((a) => a.coreFit === "nucleo").length,
    adjacentAccounts: seed.accounts.filter((a) => a.coreFit === "adjacente").length,
    contacts: seed.contacts.length,
    directBuyers: seed.contacts.filter((c) =>
      c.buyingRole.startsWith("Comprador direto"),
    ).length,
    portalsIdentified: seed.accounts.filter((a) => a.portal.identified).length,
    portalsUnidentified: seed.accounts.filter((a) => !a.portal.identified).length,
    frictapeOpens: opens("Frictape") + opens("Frictape (condicional)"),
    frictapeConditional: opens("Frictape (condicional)"),
    roxtecOpens: opens("Roxtec"),
    dropsafeOpens: opens("Dropsafe"),
    orphanContacts: seed.orphanContacts.length,
  };
}
