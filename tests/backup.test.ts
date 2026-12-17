import { describe, expect, it } from "vitest";
import {
  applyRestore,
  backupFileName,
  collectBackup,
  parseBackupFile,
  restorePreview,
  type BackupData,
} from "../src/components/backup";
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
  it("leva os quatro tipos salvos, com versão, sem a base de contas", () => {
    const { storage } = savedStorage();
    const result = collectBackup(new Date("2026-12-16T22:00:00-03:00"), storage);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.file.versao).toBe(1);
    expect(result.file.ausentes).toEqual([]);
    expect(result.file.dados["rfqs-manuais"]).toEqual([RFQ]);
    expect(result.file.dados.pipeline).toEqual([OPP]);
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
      "virtusolis:rfqs-manuais": "{quebrado",
      "virtusolis:pipeline": "[]",
    });
    expect(collectBackup(new Date(), storage)).toEqual({
      ok: false,
      reason: "only-corrupted",
      ausentes: ["rfqs-manuais"],
    });
  });

  it("tipo corrompido fica fora, registrado nos ausentes, e o resto exporta", () => {
    const { storage } = fakeStorage({
      "virtusolis:rfqs-manuais": "{quebrado",
      "virtusolis:pipeline": JSON.stringify([OPP]),
    });
    const result = collectBackup(new Date(), storage);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.file.ausentes).toEqual(["rfqs-manuais"]);
    expect(result.file.dados["rfqs-manuais"]).toBeUndefined();
    expect(result.file.dados.pipeline).toEqual([OPP]);
    expect(result.file.dados["workspace-messages"]).toEqual([]);
  });
});

describe("validar arquivo de backup", () => {
  function fileText(overrides: Record<string, unknown> = {}) {
    return JSON.stringify({
      sistema: "virtusolis-ai-hub",
      versao: 1,
      exportadoEm: "2026-12-16T12:00:00.000Z",
      dados: {
        "rfqs-manuais": [RFQ],
        pipeline: [OPP],
        "workspace-messages": [MSG],
        "workspace-cards": [CARD],
      },
      ausentes: [],
      ...overrides,
    });
  }

  it("arquivo válido passa inteiro", () => {
    const parsed = parseBackupFile(fileText());
    expect(parsed.ok).toBe(true);
  });

  it("JSON quebrado, outro sistema e versão desconhecida são recusados", () => {
    expect(parseBackupFile("{quebrado")).toMatchObject({ ok: false });
    expect(parseBackupFile(fileText({ sistema: "outro" }))).toMatchObject({ ok: false });
    expect(parseBackupFile(fileText({ versao: 99 }))).toMatchObject({ ok: false });
  });

  it("registro inválido recusa o arquivo inteiro dizendo tipo e posição", () => {
    const badStage = parseBackupFile(fileText({
      dados: {
        "rfqs-manuais": [], "workspace-messages": [], "workspace-cards": [],
        pipeline: [OPP, { ...OPP, id: "opp-2", stage: "etapa-inventada" }],
      },
    }));
    expect(badStage).toMatchObject({ ok: false });
    if (!badStage.ok) {
      expect(badStage.error).toContain("Oportunidades do Pipeline");
      expect(badStage.error).toContain("posição 2");
    }
    const badProbability = parseBackupFile(fileText({
      dados: {
        "rfqs-manuais": [], "workspace-messages": [], "workspace-cards": [],
        pipeline: [{ ...OPP, probability: 1.5 }],
      },
    }));
    expect(badProbability).toMatchObject({ ok: false });
    const badChannel = parseBackupFile(fileText({
      dados: {
        "rfqs-manuais": [], pipeline: [], "workspace-cards": [],
        "workspace-messages": [{ ...MSG, channel: "#canal-inventado" }],
      },
    }));
    expect(badChannel).toMatchObject({ ok: false });
    const duplicated = parseBackupFile(fileText({
      dados: {
        "rfqs-manuais": [RFQ, RFQ], pipeline: [],
        "workspace-messages": [], "workspace-cards": [],
      },
    }));
    expect(duplicated).toMatchObject({ ok: false });
    const missingField = parseBackupFile(fileText({
      dados: {
        "rfqs-manuais": [{ id: "rfq-9" }], pipeline: [],
        "workspace-messages": [], "workspace-cards": [],
      },
    }));
    expect(missingField).toMatchObject({ ok: false });
  });

  it("tipo ausente registrado passa e não entra nos dados", () => {
    const parsed = parseBackupFile(fileText({
      dados: { pipeline: [OPP], "workspace-messages": [], "workspace-cards": [] },
      ausentes: ["rfqs-manuais"],
    }));
    expect(parsed.ok).toBe(true);
    if (parsed.ok) expect(parsed.dados["rfqs-manuais"]).toBeUndefined();
  });
});

describe("restaurar backup", () => {
  it("substitui os dados atuais sem misturar e não toca tipo ausente", () => {
    const { map, storage } = savedStorage();
    const result = applyRestore(
      { pipeline: [], "workspace-messages": [], "workspace-cards": [] },
      storage,
    );
    expect(result).toEqual({ ok: true });
    expect(map.get("virtusolis:pipeline")).toBe("[]");
    expect(map.get("virtusolis:rfqs-manuais")).toBe(JSON.stringify([RFQ]));
  });

  it("funciona com dado atual corrompido e a prévia mostra ilegível", () => {
    const { map, storage } = fakeStorage({ "virtusolis:pipeline": "{quebrado" });
    const preview = restorePreview({ pipeline: [OPP] }, [], storage);
    expect(preview.ok).toBe(true);
    if (preview.ok) {
      expect(preview.lines.find((line) => line.key === "pipeline")?.current).toBe("ilegível");
    }
    expect(applyRestore({ pipeline: [OPP] }, storage)).toEqual({ ok: true });
    expect(map.get("virtusolis:pipeline")).toBe(JSON.stringify([OPP]));
  });

  it("falha na segunda gravação volta ao estado anterior, inclusive o que não existia", () => {
    const { map, storage } = fakeStorage({
      "virtusolis:rfqs-manuais": JSON.stringify([RFQ]),
    });
    let writes = 0;
    const failing: LocalStorageLike = {
      getItem: storage.getItem,
      removeItem: storage.removeItem,
      setItem: (key, value) => {
        writes += 1;
        if (writes === 2) throw new Error("quota");
        storage.setItem(key, value);
      },
    };
    const result = applyRestore(
      { "rfqs-manuais": [], pipeline: [OPP], "workspace-messages": [], "workspace-cards": [] },
      failing,
    );
    expect(result).toEqual({ ok: false, reason: "write-failed" });
    expect(map.get("virtusolis:rfqs-manuais")).toBe(JSON.stringify([RFQ]));
    expect(map.has("virtusolis:pipeline")).toBe(false);
  });

  it("se até desfazer falhar, o resultado avisa", () => {
    const { storage } = savedStorage();
    let writes = 0;
    const failing: LocalStorageLike = {
      getItem: storage.getItem,
      removeItem: () => { throw new Error("denied"); },
      setItem: (key, value) => {
        writes += 1;
        if (writes >= 2) throw new Error("quota");
        storage.setItem(key, value);
      },
    };
    const result = applyRestore(
      { "rfqs-manuais": [], pipeline: [], "workspace-messages": [], "workspace-cards": [] },
      failing,
    );
    expect(result).toEqual({ ok: false, reason: "rollback-failed" });
  });

  it("dado alterado entre a prévia e a confirmação não é sobrescrito", () => {
    const { map, storage } = savedStorage();
    const dados: BackupData = { pipeline: [], "workspace-messages": [], "workspace-cards": [] };
    const preview = restorePreview(dados, ["rfqs-manuais"], storage);
    expect(preview.ok).toBe(true);
    if (!preview.ok) return;
    const newer = JSON.stringify([{ ...OPP, id: "opp-nova", title: "Editada em outra aba" }]);
    map.set("virtusolis:pipeline", newer);
    expect(applyRestore(dados, storage, preview.snapshot)).toEqual({
      ok: false,
      reason: "changed",
    });
    expect(map.get("virtusolis:pipeline")).toBe(newer);
    expect(map.get("virtusolis:workspace-messages")).toBe(JSON.stringify([MSG]));
  });

  it("leitura bloqueada não grava nada", () => {
    const blocked: LocalStorageLike = {
      getItem: () => { throw new Error("denied"); },
      setItem: () => { throw new Error("não deveria gravar"); },
    };
    expect(applyRestore({ pipeline: [] }, blocked)).toEqual({ ok: false, reason: "blocked" });
  });
});
