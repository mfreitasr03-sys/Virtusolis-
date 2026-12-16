import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import type { Account, Contact, Offer, SeedData } from "../domain/types";
import exampleSeed from "./seed.example.json";

/**
 * Porta de dados. Etapa 1: seed local validada.
 * Depois: adaptador Supabase/PostgreSQL atrás da mesma interface,
 * só com provisionamento aprovado (gate de conta/gasto).
 *
 * Privacidade: a seed real (contatos nomeados) fica só local/ambiente
 * privado e fora do Git. Num clone do repositório público, sem a seed real,
 * o app cai para a seed sintética/anonimizada de exemplo.
 */
export interface Repository {
  seed(): SeedData;
  seedKind(): "real-local" | "sintetica";
  accounts(): Account[];
  contacts(): Contact[];
  offers(): Offer[];
}

function loadSeed(): { seed: SeedData; kind: "real-local" | "sintetica" } {
  const realSeedPath = resolve(process.cwd(), "src/data/generated/seed.json");
  if (existsSync(realSeedPath)) {
    const parsed = JSON.parse(readFileSync(realSeedPath, "utf8")) as SeedData;
    if (!Array.isArray(parsed.accounts) || !Array.isArray(parsed.contacts) || !Array.isArray(parsed.offers)) {
      throw new Error("Seed local inválida: faltam accounts/contacts/offers. Rode npm run seed:import.");
    }
    return { seed: parsed, kind: "real-local" };
  }
  return { seed: exampleSeed as SeedData, kind: "sintetica" };
}

class LocalSeedRepository implements Repository {
  private cached: { seed: SeedData; kind: "real-local" | "sintetica" } | null = null;
  private load() {
    this.cached ??= loadSeed();
    return this.cached;
  }
  seed(): SeedData {
    return this.load().seed;
  }
  seedKind(): "real-local" | "sintetica" {
    return this.load().kind;
  }
  accounts(): Account[] {
    return this.seed().accounts;
  }
  contacts(): Contact[] {
    return this.seed().contacts;
  }
  offers(): Offer[] {
    return this.seed().offers;
  }
}

export const repository: Repository = new LocalSeedRepository();
