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
  accounts(): Account[];
  contacts(): Contact[];
  offers(): Offer[];
}

function loadSeed(): SeedData {
  const realSeedPath = resolve(process.cwd(), "src/data/generated/seed.json");
  if (existsSync(realSeedPath)) {
    return JSON.parse(readFileSync(realSeedPath, "utf8")) as SeedData;
  }
  return exampleSeed as SeedData;
}

class LocalSeedRepository implements Repository {
  private cached: SeedData | null = null;
  seed(): SeedData {
    this.cached ??= loadSeed();
    return this.cached;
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
