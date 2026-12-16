import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { useLocalState } from "../src/components/localStore";
import { useFeaturedRfqOpen } from "../src/components/useFeaturedRfqOpen";
import {
  FEATURED_RFQ,
  featuredRfqSuggestion,
  isFeaturedRfqOpen,
} from "../src/domain/featuredRfq";
import { foldText } from "../src/domain/text";

describe("SLOP-03.4 RFQ em destaque: registro único e encerramento", () => {
  it("aberta até o fim de 04/01/2027 (São Paulo) e encerrada depois", () => {
    expect(isFeaturedRfqOpen(new Date("2027-01-04T23:59:00-03:00"))).toBe(true);
    expect(isFeaturedRfqOpen(new Date("2027-01-05T00:00:00-03:00"))).toBe(false);
  });

  it("sugestão do Copilot existe aberta e some encerrada, sem inventar participação/valor", () => {
    const open = featuredRfqSuggestion(new Date("2026-12-16T12:00:00-03:00"));
    expect(open).toContain(FEATURED_RFQ.processRef);
    expect(open).toContain(FEATURED_RFQ.deadlineLabel);
    expect(featuredRfqSuggestion(new Date("2027-01-05T12:00:00-03:00"))).toBeNull();
  });
});

describe("SLOP-03.6 remoção de acentos unificada", () => {
  it("foldText remove acentos e baixa a caixa", () => {
    expect(foldText("Iluminação ÁREA Classificada")).toBe("iluminacao area classificada");
  });
});

describe("SLOP-03 extra: useLocalState grava antes de confirmar", () => {
  function captureSetter(key: string) {
    let setter: ((next: string[]) => boolean) | null = null;
    function Probe() {
      const [, setValue] = useLocalState<string[]>(key, []);
      setter = setValue;
      return null;
    }
    renderToString(createElement(Probe));
    const captured = setter as ((next: string[]) => boolean) | null;
    if (!captured) throw new Error("setter não capturado");
    return captured;
  }

  function withWindow(storage: { getItem: () => string | null; setItem: (k: string, v: string) => void }) {
    const events: string[] = [];
    const original = Object.getOwnPropertyDescriptor(globalThis, "window");
    Object.defineProperty(globalThis, "window", {
      configurable: true,
      value: {
        localStorage: storage,
        dispatchEvent: (event: Event) => {
          events.push(event.type);
          return true;
        },
        addEventListener: () => undefined,
        removeEventListener: () => undefined,
      },
    });
    return {
      events,
      restore() {
        if (original) Object.defineProperty(globalThis, "window", original);
        else delete (globalThis as Record<string, unknown>).window;
      },
    };
  }

  it("gravação que falha retorna false e não dispara evento", () => {
    const setter = captureSetter("slop03-falha");
    const fake = withWindow({
      getItem: () => null,
      setItem: () => { throw new Error("quota"); },
    });
    try {
      expect(setter(["x"])).toBe(false);
      expect(fake.events).toEqual([]);
    } finally {
      fake.restore();
    }
  });

  it("gravação que funciona retorna true, grava e dispara evento", () => {
    const setter = captureSetter("slop03-ok");
    const stored = new Map<string, string>();
    const fake = withWindow({
      getItem: () => null,
      setItem: (k, v) => { stored.set(k, v); },
    });
    try {
      expect(setter(["x"])).toBe(true);
      expect(stored.get("virtusolis:slop03-ok")).toBe('["x"]');
      expect(fake.events).toEqual(["virtusolis:slop03-ok"]);
    } finally {
      fake.restore();
    }
  });
});

const importer = resolve(process.cwd(), "scripts/import-seed.mjs");

function rawSeed() {
  return {
    empresas: [
      {
        Empresa: "Operadora Exemplo",
        Prioridade: "A",
        Segmento: "Operadoras",
        "Potencial comercial": "FPSO com helideck (exemplo)",
        "Tem helideck?": "Sim",
        "Aderência ao núcleo offshore/naval": "Núcleo offshore/naval",
        "Portal de RFQ/compras": "Portal Exemplo",
        "Confiança do portal": "Alta",
        "Observação do portal": "Exemplo sintético",
      },
    ],
    contatos: [
      {
        Empresa: "Operadora Exemplo",
        Nome: "Contato Exemplo",
        Cargo: "Gerente de Suprimentos (exemplo)",
        "Papel no ciclo de compra": "Comprador direto (processo de compra)",
      },
    ],
    ofertas: [
      {
        Empresa: "Operadora Exemplo",
        "Maior aderência": "Frictape",
        "Oferta para abrir a conta": "Rede de helideck (exemplo)",
        "Cross-sell na sequência": "Wolf Safety (exemplo)",
        "Contato comprador": "Contato Exemplo",
        "Contato especificador/aprovador": "Especificador Exemplo",
        "Próxima ação de lista":
          "Confirmar canal de compras com o contato mapeado antes de qualquer abordagem.",
      },
    ],
  };
}

function runImporter(raw: unknown) {
  const dir = mkdtempSync(join(tmpdir(), "virtusolis-seed-"));
  const source = join(dir, "origem.json");
  const out = join(dir, "seed.json");
  writeFileSync(source, JSON.stringify(raw));
  const result = spawnSync(process.execPath, [importer, source, out], { encoding: "utf8" });
  return { ...result, out };
}

describe("SLOP-03.3/5 importador: normalização e integridade sem totais fixos", () => {
  it("seed pequena válida importa, imprime totais e normaliza a próxima ação", () => {
    const result = runImporter(rawSeed());
    expect(result.status, result.stderr).toBe(0);
    expect(result.stdout).toContain("1 contas, 1 contatos");
    expect(result.stdout).toContain("1 ofertas");
    const seed = JSON.parse(readFileSync(result.out, "utf8"));
    expect(seed.offers[0].nextListAction).toBe(
      "Confirmar canal de compras — sem abordagem; aguardar palavra de Marlon.",
    );
    expect(seed.accounts[0]).not.toHaveProperty("category");
    expect(seed.contacts[0]).not.toHaveProperty("productFit");
    expect(seed.offers[0]).not.toHaveProperty("rationale");
    expect(seed).not.toHaveProperty("generatedAt");
  });

  it("reprova lista vazia, id duplicado, campo obrigatório ausente e oferta sem conta", () => {
    const empty = rawSeed();
    empty.contatos = [];
    expect(runImporter(empty).status).not.toBe(0);

    const duplicate = rawSeed();
    duplicate.empresas.push({ ...duplicate.empresas[0] });
    expect(runImporter(duplicate).status).not.toBe(0);

    const missing = rawSeed();
    delete (missing.contatos[0] as Record<string, unknown>)["Cargo"];
    expect(runImporter(missing).status).not.toBe(0);

    const unlinked = rawSeed();
    unlinked.ofertas[0].Empresa = "Conta Inexistente";
    expect(runImporter(unlinked).status).not.toBe(0);
  });

  it("varredura sensível reprova sem imprimir o dado encontrado", () => {
    const sensitive = rawSeed();
    const fakeEmail = ["alguem", "exemplo.com"].join("@");
    sensitive.empresas[0]["Potencial comercial"] = `falar com ${fakeEmail}`;
    const result = runImporter(sensitive);
    expect(result.status).not.toBe(0);
    expect(`${result.stdout}\n${result.stderr}`).not.toContain(fakeEmail);
  });
});

describe("SLOP-03 correção PR #3: estado da RFQ seguro para hidratação", () => {
  it("snapshot de servidor é fixo e não depende do relógio do render", () => {
    function Probe() {
      return createElement("span", null, useFeaturedRfqOpen() ? "aberta" : "encerrada");
    }
    // renderToString usa getServerSnapshot: mesmo resultado em qualquer data,
    // então o HTML estático nunca diverge do primeiro render do cliente.
    expect(renderToString(createElement(Probe))).toContain("aberta");
  });
});
