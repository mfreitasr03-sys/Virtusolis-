import { describe, expect, it } from "vitest";
import {
  classifyRfqText,
  evaluateRfqExclusivity,
  parseProbabilityInput,
  parseValueInput,
} from "../src/domain/rules";
import { hasMarginLeak } from "../src/domain/translator";
import { applyLocalState, loadLocal, saveLocal } from "../src/components/localStore";
import { createSubmitGuard } from "../src/components/submitGuard";

describe("SLOP-02.1 probabilidade e valor", () => {
  it("aceita 50, 50%, 12,5 e 12,5%", () => {
    expect(parseProbabilityInput("50")).toEqual({ ok: true, value: 0.5 });
    expect(parseProbabilityInput("50%")).toEqual({ ok: true, value: 0.5 });
    expect(parseProbabilityInput("12,5")).toEqual({ ok: true, value: 0.125 });
    expect(parseProbabilityInput("12,5%")).toEqual({ ok: true, value: 0.125 });
  });

  it("vazio continua null e inválido é erro, nunca 0", () => {
    expect(parseProbabilityInput("")).toEqual({ ok: true, value: null });
    expect(parseProbabilityInput("abc")).toEqual({ ok: false });
    expect(parseProbabilityInput("100 mil")).toEqual({ ok: false });
    expect(parseValueInput("")).toEqual({ ok: true, value: null });
    expect(parseValueInput("abc")).toEqual({ ok: false });
    expect(parseValueInput("100 mil")).toEqual({ ok: false });
    expect(parseValueInput("1.500,50")).toEqual({ ok: true, value: 1500.5 });
  });
});

describe("SLOP-02.2 classificador em inglês e marcas", () => {
  it("reconhece marcas", () => {
    expect(classifyRfqText("Supply of Frictape net")).toContain("Frictape");
    expect(classifyRfqText("Roxtec seals")).toContain("Roxtec");
    expect(classifyRfqText("Dropsafe barriers")).toContain("Dropsafe");
    expect(classifyRfqText("Wolf Safety lamps")).toContain("Wolf Safety");
  });

  it("reconhece termos em inglês, com plural", () => {
    expect(classifyRfqText("landing net replacement")).toContain("Frictape");
    expect(classifyRfqText("perimeter safety nets")).toContain("Frictape");
    expect(classifyRfqText("cable transits for bulkheads")).toContain("Roxtec");
    expect(classifyRfqText("protection against dropped objects")).toContain("Dropsafe");
    expect(classifyRfqText("lighting for hazardous areas")).toContain("Wolf Safety");
    expect(classifyRfqText("explosion proof luminaires")).toContain("Wolf Safety");
    expect(classifyRfqText("explosion-proof luminaire")).toContain("Wolf Safety");
  });

  it("casa por palavra inteira, sem falso positivo por substring", () => {
    expect(classifyRfqText("Servico de transito e transporte")).toEqual([]);
    expect(classifyRfqText("bulkheaded structure review")).not.toContain("Roxtec");
  });
});

describe("SLOP-02.3 trava de margem única", () => {
  it("bloqueia os termos listados", () => {
    for (const term of [
      "margem", "margens", "margin", "margins", "markup", "mark-up",
      "desconto", "descontos", "discount", "discounts", "lucro", "lucros", "profit",
    ]) {
      expect(hasMarginLeak(`valor com ${term} aplicado`), term).toBe(true);
    }
  });

  it("não bloqueia marginal nem Margem Equatorial", () => {
    expect(hasMarginLeak("campo marginal de produção")).toBe(false);
    expect(hasMarginLeak("marginal field development")).toBe(false);
    expect(hasMarginLeak("exploração na Margem Equatorial")).toBe(false);
  });
});

describe("SLOP-02.4 exclusividade da RFQ", () => {
  it("checkbox marcada bloqueia sempre", () => {
    const result = evaluateRfqExclusivity({
      exclusiveChecked: true, singleSourceAccount: false, products: ["Wolf Safety"],
    });
    expect(result.blocked).toBe(true);
  });

  it("conta single-source bloqueia sozinha só com Frictape única", () => {
    expect(evaluateRfqExclusivity({
      exclusiveChecked: false, singleSourceAccount: true, products: ["Frictape"],
    }).blocked).toBe(true);
    expect(evaluateRfqExclusivity({
      exclusiveChecked: false, singleSourceAccount: true, products: ["Wolf Safety"],
    }).blocked).toBe(false);
  });

  it("Frictape com outros salva só os outros e avisa Pipeline", () => {
    const result = evaluateRfqExclusivity({
      exclusiveChecked: false, singleSourceAccount: true, products: ["Frictape", "Wolf Safety"],
    });
    expect(result.blocked).toBe(false);
    expect(result.productsToSave).toEqual(["Wolf Safety"]);
    expect(result.warning).toContain("Pipeline");
  });

  it("nenhum produto salva com aviso para validar", () => {
    const result = evaluateRfqExclusivity({
      exclusiveChecked: false, singleSourceAccount: false, products: [],
    });
    expect(result.blocked).toBe(false);
    expect(result.productsToSave).toEqual([]);
    expect(result.warning).toContain("validar");
  });
});

describe("SLOP-02.6 persistência retorna sucesso ou falha", () => {
  it("saveLocal retorna true/false e loadLocal tolera getItem que lança", () => {
    const okStorage = {
      getItem: () => null,
      setItem: () => undefined,
    };
    const brokenStorage = {
      getItem: () => { throw new Error("denied"); },
      setItem: () => { throw new Error("quota"); },
    };
    expect(saveLocal("k", { a: 1 }, okStorage)).toBe(true);
    expect(saveLocal("k", { a: 1 }, brokenStorage)).toBe(false);
    expect(loadLocal("k", "fallback", brokenStorage)).toBe("fallback");
  });
});

describe("SLOP-02.7 dois cliques não duplicam", () => {
  it("segunda tentativa imediata é ignorada até liberar", () => {
    const guard = createSubmitGuard();
    expect(guard.tryAcquire()).toBe(true);
    expect(guard.tryAcquire()).toBe(false);
    guard.release();
    expect(guard.tryAcquire()).toBe(true);
  });
});

describe("SLOP-02 correção 1: getter de window.localStorage lançando", () => {
  it("loadLocal/saveLocal sem storage não lançam quando o acesso ao localStorage lança SecurityError", () => {
    const original = Object.getOwnPropertyDescriptor(globalThis, "window");
    Object.defineProperty(globalThis, "window", {
      configurable: true,
      value: Object.defineProperty({}, "localStorage", {
        get() { throw new DOMException("denied", "SecurityError"); },
      }),
    });
    try {
      expect(loadLocal("k", "fallback")).toBe("fallback");
      expect(saveLocal("k", { a: 1 })).toBe(false);
    } finally {
      if (original) Object.defineProperty(globalThis, "window", original);
      else delete (globalThis as Record<string, unknown>).window;
    }
  });
});

describe("SLOP-02 correção 2: falha de gravação não atualiza cache nem dispara evento", () => {
  it("save false: sem cache, sem evento, retorna false; save true: cache e evento", () => {
    const calls: string[] = [];
    const failed = applyLocalState({
      save: () => false,
      setCache: () => calls.push("cache"),
      dispatch: () => calls.push("event"),
    });
    expect(failed).toBe(false);
    expect(calls).toEqual([]);
    const ok = applyLocalState({
      save: () => true,
      setCache: () => calls.push("cache"),
      dispatch: () => calls.push("event"),
    });
    expect(ok).toBe(true);
    expect(calls).toEqual(["cache", "event"]);
  });
});

describe("SLOP-02 correção 3: Frictape+outros fora de conta single-source salva tudo", () => {
  it("conta comum (Petrobras): todos os produtos, sem aviso", () => {
    const result = evaluateRfqExclusivity({
      exclusiveChecked: false, singleSourceAccount: false,
      products: ["Frictape", "Wolf Safety"],
    });
    expect(result.blocked).toBe(false);
    expect(result.productsToSave).toEqual(["Frictape", "Wolf Safety"]);
    expect(result.warning).toBeNull();
  });

  it("conta single-source: retira Frictape, salva os outros e avisa", () => {
    const result = evaluateRfqExclusivity({
      exclusiveChecked: false, singleSourceAccount: true,
      products: ["Frictape", "Wolf Safety"],
    });
    expect(result.blocked).toBe(false);
    expect(result.productsToSave).toEqual(["Wolf Safety"]);
    expect(result.warning).toContain("Pipeline");
  });

  it("checkbox exclusiva bloqueia sempre, mesmo com vários produtos", () => {
    expect(evaluateRfqExclusivity({
      exclusiveChecked: true, singleSourceAccount: false,
      products: ["Frictape", "Wolf Safety"],
    }).blocked).toBe(true);
  });
});

describe("SLOP-02 correção 4: parseValueInput rejeita formato ambíguo/americano", () => {
  it("rejeita 1,500.50, 150,000, 1e5 e 0x10", () => {
    for (const raw of ["1,500.50", "150,000", "1e5", "0x10"]) {
      expect(parseValueInput(raw), raw).toEqual({ ok: false });
    }
  });

  it("continua aceitando formatos brasileiros claros", () => {
    expect(parseValueInput("1500")).toEqual({ ok: true, value: 1500 });
    expect(parseValueInput("1500.50")).toEqual({ ok: true, value: 1500.5 });
    expect(parseValueInput("1.500,50")).toEqual({ ok: true, value: 1500.5 });
    expect(parseValueInput("150.000")).toEqual({ ok: true, value: 150000 });
    expect(parseValueInput("R$ 100.000")).toEqual({ ok: true, value: 100000 });
  });
});
