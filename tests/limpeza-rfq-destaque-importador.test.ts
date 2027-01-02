import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { foldText } from "../src/domain/text";

describe("remoção de acentos unificada", () => {
  it("foldText remove acentos e baixa a caixa", () => {
    expect(foldText("Iluminação ÁREA Classificada")).toBe("iluminacao area classificada");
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

describe("importador: normalização e integridade sem totais fixos", () => {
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

