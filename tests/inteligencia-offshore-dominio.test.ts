import { describe, expect, it } from "vitest";
import {
  ABA_ATIVOS, ABA_COBERTURA, ABA_LEIA_ME, ABA_PROJETOS,
  CABECALHOS_ATIVOS, CABECALHOS_COBERTURA, CABECALHOS_PROJETOS,
  NIVEIS_CONFIANCA, PRIORIDADES_MANUAIS, chaveAtivo, confiancasDoAtivo,
  converterPlanilhaOffshore, duplicadosPotenciais, ehAgregado,
  ehPlaceholder, normalizarOffshore, placeholdersDoAtivo, statusGrupo,
  tipoFonte, tipoNormalizado, validarBaseOffshore, validarComercial,
} from "../src/domain/inteligenciaOffshore";

function linhaAtivo(valores: Record<string, string>): string[] {
  return CABECALHOS_ATIVOS.map((cabecalho) => valores[cabecalho] ?? "");
}

const ATIVO_ANP = linhaAtivo({
  "País": "Brasil",
  "Unidade / nome comercial": "FPSO Exemplo Um",
  "Tipo de unidade": "FPSO",
  "Campo / desenvolvimento": "Campo Exemplo",
  "Operador do campo / ativo": "Operadora Exemplo",
  "Operador O&M / proprietário da unidade": "A confirmar",
  "Status em 01/01/2027": "Em operação (lista ANP nov/2026)",
  "Frictape instalada?": "Não verificado",
  "Produto Frictape": "A verificar",
  "Helideck?": "A confirmar",
  "Fonte principal": "ANP – lista de instalações marítimas em operação",
  "URL fonte": "https://www.gov.br/anp/exemplo",
  "Sigla ANP / ID regulatório": "FPEX1",
  "Prioridade comercial sugerida": "Alta",
  "Data da última validação": "02/12/2026 – ANP",
});

function planilha(ativos: string[][]) {
  return {
    [ABA_LEIA_ME]: [["Data de referência", "01/01/2027"]],
    [ABA_ATIVOS]: [[...CABECALHOS_ATIVOS], ...ativos],
    [ABA_PROJETOS]: [
      [...CABECALHOS_PROJETOS],
      ["País Exemplo", "Projeto Exemplo", "FPSO", "Bloco 1", "Operadora",
        "A confirmar", "Em construção", "2028", "Mapear helideck"],
    ],
    [ABA_COBERTURA]: [
      [...CABECALHOS_COBERTURA],
      ["Brasil", "Produção consolidada", "Lista ANP", "Auditar", "Muito alta"],
    ],
  };
}

describe("inteligência offshore — conversão da planilha", () => {
  it("converte abas e cabeçalhos reais, separando projeto e cobertura", () => {
    const resultado = converterPlanilhaOffshore(planilha([ATIVO_ANP]));
    expect(resultado.ok).toBe(true);
    if (!resultado.ok) return;
    expect(resultado.base.dataReferencia).toBe("01/01/2027");
    expect(resultado.base.ativos).toHaveLength(1);
    expect(resultado.base.ativos[0].chave).toBe("sigla:fpex1");
    expect(resultado.base.ativos[0].tipoRegistro).toBe("ativo");
    expect(resultado.base.projetos).toHaveLength(1);
    expect(resultado.base.cobertura).toHaveLength(1);
    expect(validarBaseOffshore(resultado.base)).toBeNull();
  });

  it("recusa aba ou cabeçalho faltando sem converter nada", () => {
    const semAba = planilha([ATIVO_ANP]);
    delete (semAba as Record<string, unknown>)[ABA_PROJETOS];
    expect(converterPlanilhaOffshore(semAba).ok).toBe(false);
    const cabecalhoErrado = planilha([ATIVO_ANP]);
    cabecalhoErrado[ABA_ATIVOS][0] = ["País", "Nome"];
    const resultado = converterPlanilhaOffshore(cabecalhoErrado);
    expect(resultado.ok).toBe(false);
    if (!resultado.ok) expect(resultado.erro).toContain("cabeçalhos");
  });

  it("agregado de dezenas de plataformas não vira ativo individual", () => {
    expect(ehAgregado(
      "Lote Exemplo – mais de 70 plataformas (cadastro nominal pendente)",
      "Conjunto de plataformas offshore fixas",
    )).toBe(true);
    const agregado = linhaAtivo({
      "País": "Peru Exemplo",
      "Unidade / nome comercial":
        "Lote Exemplo – mais de 70 plataformas marítimas (cadastro nominal pendente)",
      "Tipo de unidade": "Conjunto de plataformas offshore fixas",
      "Operador do campo / ativo": "Operadora do lote",
      "Status em 01/01/2027": "Atividade reportada; lista nominal não identificada",
    });
    const resultado = converterPlanilhaOffshore(planilha([ATIVO_ANP, agregado]));
    expect(resultado.ok).toBe(true);
    if (!resultado.ok) return;
    expect(resultado.base.ativos.filter((a) => a.tipoRegistro === "agregado"))
      .toHaveLength(1);
  });

  it("placeholder é pendência e Frictape/helideck ficam não verificados", () => {
    expect(ehPlaceholder("A confirmar")).toBe(true);
    expect(ehPlaceholder("Não verificado")).toBe(true);
    expect(ehPlaceholder("SBM Offshore")).toBe(false);
    const resultado = converterPlanilhaOffshore(planilha([ATIVO_ANP]));
    if (!resultado.ok) throw new Error("conversão deveria funcionar");
    const ativo = resultado.base.ativos[0];
    expect(placeholdersDoAtivo(ativo)).toContain("Helideck");
    const confiancas = confiancasDoAtivo(ativo);
    const nivel = (campo: string) =>
      confiancas.find((item) => item.campo === campo)?.nivel;
    expect(nivel("nome")).toBe("Confirmado");
    expect(nivel("status")).toBe("Confirmado");
    expect(nivel("helideck")).toBe("Não verificado");
    expect(nivel("frictapeInstalada")).toBe("Não verificado");
    expect(nivel("om")).toBe("Não verificado");
    expect(nivel("prioridadeSugerida")).toBe("Parcialmente confirmado");
    expect(tipoFonte(ativo.fonteNome, ativo.fonteUrl)).toBe("oficial");
  });

  it("mesmo nome no mesmo país vira candidato a duplicado, sem fundir", () => {
    const gemeo = (operadora: string, tipo: string) => linhaAtivo({
      "País": "Argentina Exemplo",
      "Unidade / nome comercial": "Fénix Exemplo",
      "Tipo de unidade": tipo,
      "Operador do campo / ativo": operadora,
      "Status em 01/01/2027": "Em operação (referência pública)",
    });
    const resultado = converterPlanilhaOffshore(planilha([
      gemeo("Operadora A", "Plataforma fixa de produção de gás"),
      gemeo("Operadora B", "Plataforma offshore de produção de gás"),
    ]));
    if (!resultado.ok) throw new Error("conversão deveria funcionar");
    expect(resultado.base.ativos).toHaveLength(2);
    expect(new Set(resultado.base.ativos.map((a) => a.chave)).size).toBe(2);
    const pares = duplicadosPotenciais(resultado.base.ativos);
    expect(pares).toHaveLength(1);
    expect(pares[0].motivo).toContain("Mesmo nome");
  });

  it("classificar prioridade manual exige justificativa", () => {
    expect(validarComercial("Alta", "")).toContain("obrigatória");
    expect(validarComercial("Alta", "Helideck confirmado pela operadora"))
      .toBeNull();
    expect(validarComercial("Não avaliada", "")).toBeNull();
    expect(validarComercial("Urgente", "x")).toContain("Prioridade deve ser");
  });
});

describe("inteligência offshore — normalizações", () => {
  it("normaliza nome, tipo e status para filtro", () => {
    expect(normalizarOffshore("  Fénix   Pléyade ")).toBe("fenix pleyade");
    expect(tipoNormalizado("Plataforma fixa – jaqueta")).toBe("Plataforma fixa");
    expect(tipoNormalizado("Semissubmersível")).toBe("Semissubmersível");
    expect(statusGrupo("Em operação (lista ANP nov/2026)")).toBe("Em operação");
    expect(statusGrupo("Atividade reportada; lista nominal pendente"))
      .toBe("A confirmar");
  });

  it("chave usa sigla quando existe e listas fechadas são as aprovadas", () => {
    expect(chaveAtivo({ sigla: "FPEX1", pais: "Brasil", nome: "X",
      operadora: "Y", tipo: "FPSO" })).toBe("sigla:fpex1");
    expect(PRIORIDADES_MANUAIS).toEqual(
      ["Alta", "Média", "Baixa", "Não avaliada"]);
    expect(NIVEIS_CONFIANCA).toEqual(
      ["Confirmado", "Parcialmente confirmado", "Não verificado"]);
  });
});
