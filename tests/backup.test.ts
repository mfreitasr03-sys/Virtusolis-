import { describe, expect, it } from "vitest";
import { backupFileName, collectBackup } from "../src/components/backup";
import type { LocalStorageLike } from "../src/components/localStore";

function fakeStorage(initial: Record<string, string> = {}) {
  const map = new Map(Object.entries(initial));
  const storage: LocalStorageLike = {
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => void map.set(key, value),
    removeItem: (key) => void map.delete(key),
  };
  return { map, storage };
}

const RFQ = {
  id: "rfq-1", accountName: "Conta Fictícia", title: "Rede de exemplo",
  processRef: "123", deadline: "04/01/2027", text: "texto", products: ["Frictape"],
  createdAt: "2026-12-16T12:00:00.000Z",
};
const OPP = {
  id: "opp-1", accountName: "Conta Fictícia", title: "Oportunidade de exemplo",
  stage: "proposta", valueBrl: null, probability: 0.5, exclusiveFrictape: false,
};
const MSG = {
  id: "msg-1", channel: "#geral-virtusolis", author: "Marlon",
  text: "olá", createdAt: "2026-12-16T12:00:00.000Z",
};
const CARD = {
  id: "card-1", channel: "#bd-operadoras", title: "Conta: Exemplo",
  body: "corpo", createdAt: "2026-12-16T12:00:00.000Z",
};

function savedStorage() {
  return fakeStorage({
    "virtusolis:rfqs-manuais": JSON.stringify([RFQ]),
    "virtusolis:pipeline": JSON.stringify([OPP]),
    "virtusolis:workspace-messages": JSON.stringify([MSG]),
    "virtusolis:workspace-cards": JSON.stringify([CARD]),
  });
}

describe("exportar backup", () => {
  it("leva só mensagens e cards, com versão, sem RFQs, Pipeline nem a base de contas", () => {
    const { storage } = savedStorage();
    const result = collectBackup(new Date("2026-12-16T22:00:00-03:00"), storage);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.file.versao).toBe(1);
    expect(result.file.ausentes).toEqual([]);
    expect(result.file.dados).not.toHaveProperty("rfqs-manuais");
    expect(result.file.dados).not.toHaveProperty("pipeline");
    expect(result.file.dados["workspace-messages"]).toEqual([MSG]);
    expect(result.file.dados["workspace-cards"]).toEqual([CARD]);
    expect(JSON.stringify(result.file)).not.toContain("accounts");
  });

  it("nome do arquivo usa a data local do aparelho, não UTC", () => {
    // 22h em Brasília ainda é dia 16 local, embora já seja dia 17 em UTC.
    const local = new Date(2026, 11, 16, 22, 0, 0);
    expect(backupFileName(local)).toBe("virtusolis-backup-2026-12-16.json");
  });

  it("nada salvo não gera arquivo", () => {
    const { storage } = fakeStorage();
    expect(collectBackup(new Date(), storage)).toEqual({ ok: false, reason: "empty" });
  });

  it("leitura bloqueada não é vazio e não gera arquivo", () => {
    const blocked: LocalStorageLike = {
      getItem: () => { throw new Error("denied"); },
      setItem: () => undefined,
    };
    expect(collectBackup(new Date(), blocked)).toEqual({ ok: false, reason: "blocked" });
  });

  it("listas salvas mas todas vazias não geram arquivo", () => {
    const { storage } = fakeStorage({
      "virtusolis:rfqs-manuais": "[]",
      "virtusolis:pipeline": "[]",
      "virtusolis:workspace-messages": "[]",
      "virtusolis:workspace-cards": "[]",
    });
    expect(collectBackup(new Date(), storage)).toEqual({ ok: false, reason: "empty" });
  });

  it("sem nenhum registro legível e com tipo corrompido, não gera arquivo e diz quais", () => {
    const { storage } = fakeStorage({
      "virtusolis:workspace-messages": "{quebrado",
      "virtusolis:workspace-cards": "[]",
      // Dado antigo de RFQ corrompido não entra nem bloqueia o backup.
      "virtusolis:rfqs-manuais": "{quebrado",
    });
    expect(collectBackup(new Date(), storage)).toEqual({
      ok: false,
      reason: "only-corrupted",
      ausentes: ["workspace-messages"],
    });
  });

  it("tipo corrompido fica fora, registrado nos ausentes, e o resto exporta", () => {
    const { storage } = fakeStorage({
      "virtusolis:workspace-messages": "{quebrado",
      "virtusolis:workspace-cards": JSON.stringify([CARD]),
    });
    const result = collectBackup(new Date(), storage);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.file.ausentes).toEqual(["workspace-messages"]);
    expect(result.file.dados["workspace-messages"]).toBeUndefined();
    expect(result.file.dados["workspace-cards"]).toEqual([CARD]);
  });
});
