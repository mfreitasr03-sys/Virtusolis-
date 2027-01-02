import { describe, expect, it } from "vitest";
import {
  ABA_ATIVOS, ABA_COBERTURA, ABA_LEIA_ME, ABA_PROJETOS,
  CABECALHOS_ATIVOS, CABECALHOS_COBERTURA, CABECALHOS_PROJETOS,
  NIVEIS_CONFIANCA, PRIORIDADES_MANUAIS, chaveAtivo, confiancasDoAtivo,
  converterPlanilhaOffshore, duplicadosPotenciais, ehAgregado,
  ehPlaceholder, identidadeCanonicaOffshore, normalizarOffshore,
  paisCanonicoOffshore, placeholdersDoAtivo, statusGrupo,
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
    expect(resultado.base.ativos[0].chave).toBe("sigla:brasil|fpex1");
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

  it("chave não muda com operadora/tipo e placeholder não é sigla", () => {
    const base = { sigla: "", pais: "Brasil", nome: "FPSO Exemplo Um",
      operadora: "Operadora A", tipo: "FPSO" };
    expect(chaveAtivo(base)).toBe("nome:brasil|fpso exemplo um");
    expect(chaveAtivo({ ...base, operadora: "Operadora B",
      tipo: "Plataforma fixa" })).toBe(chaveAtivo(base));
    expect(chaveAtivo({ ...base, sigla: "A confirmar" }))
      .toBe(chaveAtivo(base));
    expect(chaveAtivo({ ...base, sigla: "FPEX1", pais: "Argentina" }))
      .not.toBe(chaveAtivo({ ...base, sigla: "FPEX1" }));
  });

  it("duplicado tem sufixo estável mesmo reordenando as linhas", () => {
    const gemeo = (operadora: string) => linhaAtivo({
      "País": "Argentina Exemplo",
      "Unidade / nome comercial": "Fénix Exemplo",
      "Tipo de unidade": "Plataforma fixa",
      "Operador do campo / ativo": operadora,
      "Status em 01/01/2027": "Em operação",
    });
    const ordem1 = converterPlanilhaOffshore(
      planilha([gemeo("Operadora A"), gemeo("Operadora B")]));
    const ordem2 = converterPlanilhaOffshore(
      planilha([gemeo("Operadora B"), gemeo("Operadora A")]));
    if (!ordem1.ok || !ordem2.ok) throw new Error("conversão deveria funcionar");
    const chaveDe = (base: typeof ordem1.base, operadora: string) =>
      base.ativos.find((a) => a.operadora === operadora)?.chave;
    expect(chaveDe(ordem2.base, "Operadora A"))
      .toBe(chaveDe(ordem1.base, "Operadora A"));
    expect(chaveDe(ordem2.base, "Operadora B"))
      .toBe(chaveDe(ordem1.base, "Operadora B"));
    expect(validarBaseOffshore(ordem1.base)).toBeNull();
  });

  it("fonte oficial exige host oficial; nome sozinho não confirma", () => {
    expect(tipoFonte("ANP – lista oficial", "")).not.toBe("oficial");
    expect(tipoFonte("ANP", "https://exemplo.com/anp")).not.toBe("oficial");
    expect(tipoFonte("Qualquer", "https://www.gov.br/anp/x"))
      .toBe("oficial");
    const resultado = converterPlanilhaOffshore(planilha([linhaAtivo({
      "País": "Brasil", "Unidade / nome comercial": "FPSO Sem Fonte",
      "Tipo de unidade": "FPSO", "Status em 01/01/2027": "A confirmar",
    })]));
    if (!resultado.ok) throw new Error("conversão deveria funcionar");
    const confiancas = confiancasDoAtivo(resultado.base.ativos[0]);
    const nivel = (campo: string) =>
      confiancas.find((item) => item.campo === campo)?.nivel;
    expect(nivel("nome")).toBe("Não verificado");
    expect(nivel("status")).toBe("Não verificado");
  });

  it("validação recusa chave inventada, URL não-http e cobertura repetida", () => {
    const resultado = converterPlanilhaOffshore(planilha([ATIVO_ANP]));
    if (!resultado.ok) throw new Error("conversão deveria funcionar");
    const base = resultado.base;
    expect(validarBaseOffshore({
      ...base,
      ativos: [{ ...base.ativos[0], chave: "manual:qualquer" }],
    })).toContain("Chave de ativo");
    expect(validarBaseOffshore({
      ...base,
      ativos: [{ ...base.ativos[0], fonteUrl: "javascript:alert(1)" }],
    })).toContain("Ativo inválido");
    expect(validarBaseOffshore({
      ...base, cobertura: [base.cobertura[0], base.cobertura[0]],
    })).toContain("País repetido");
    expect(validarBaseOffshore({
      ...base,
      projetos: [{ ...base.projetos[0], chave: "projeto:inventada" }],
    })).toContain("Chave de projeto");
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
      operadora: "Y", tipo: "FPSO" })).toBe("sigla:brasil|fpex1");
    expect(PRIORIDADES_MANUAIS).toEqual(
      ["Alta", "Média", "Baixa", "Não avaliada"]);
    expect(NIVEIS_CONFIANCA).toEqual(
      ["Confirmado", "Parcialmente confirmado", "Não verificado"]);
  });
});

describe("inteligência offshore — auditoria: placeholder, ano e confiança", () => {
  it("vocabulário placeholder ampliado e nome/país placeholder recusados", () => {
    for (const valor of ["Não informado", "Desconhecido", "Pendente",
      "Sem informação", "Não verificada", "TBD", "?", "—"]) {
      expect(ehPlaceholder(valor)).toBe(true);
    }
    expect(ehPlaceholder("FPSO Exemplo")).toBe(false);
    const semNome = converterPlanilhaOffshore(planilha([linhaAtivo({
      "País": "Brasil", "Unidade / nome comercial": "A confirmar",
      "Tipo de unidade": "FPSO",
    })]));
    expect(semNome.ok).toBe(false);
    const resultado = converterPlanilhaOffshore(planilha([ATIVO_ANP]));
    if (!resultado.ok) throw new Error("conversão deveria funcionar");
    expect(validarBaseOffshore({
      ...resultado.base,
      ativos: [{ ...resultado.base.ativos[0], pais: "Não informado" }],
    })).toContain("Ativo inválido");
    expect(validarBaseOffshore({
      ...resultado.base,
      cobertura: [{ ...resultado.base.cobertura[0], pais: "Pendente" }],
    })).toContain("Cobertura inválida");
  });

  it("ano placeholder vira ausência; ano inválido é erro de conferência", () => {
    const resultado = converterPlanilhaOffshore(planilha([linhaAtivo({
      "País": "Brasil", "Unidade / nome comercial": "FPSO Ano",
      "Tipo de unidade": "FPSO",
      "Início da operação (ano)": "A confirmar",
      "Anos em operação (estimativa)": "Não verificado",
    })]));
    if (!resultado.ok) throw new Error("conversão deveria funcionar");
    expect(resultado.base.ativos[0].anoInicio).toBeNull();
    expect(resultado.base.ativos[0].anosOperacao).toBeNull();
    expect(validarBaseOffshore(resultado.base)).toBeNull();
    for (const valores of [
      { "Início da operação (ano)": "2024.5" },
      { "Início da operação (ano)": "1800" },
      { "Anos em operação (estimativa)": "3.5" },
      { "Ano de instalação Frictape": "ano passado" },
      { "Vida operacional estimada até (ano)": "2045+" },
    ] as Record<string, string>[]) {
      const invalido = converterPlanilhaOffshore(planilha([linhaAtivo({
        "País": "Brasil", "Unidade / nome comercial": "FPSO Ano Ruim",
        "Tipo de unidade": "FPSO", ...valores,
      })]));
      expect(invalido.ok).toBe(false);
      if (!invalido.ok) expect(invalido.erro).toContain("linha 2");
    }
  });

  it("sigla placeholder não gera duplicado e sigla é escopada por país", () => {
    expect(duplicadosPotenciais([
      { chave: "a", nome: "Um", pais: "Brasil", sigla: "A confirmar" },
      { chave: "b", nome: "Dois", pais: "Brasil", sigla: "—" },
      { chave: "c", nome: "Três", pais: "Brasil", sigla: "Não verificado" },
    ])).toHaveLength(0);
    expect(duplicadosPotenciais([
      { chave: "a", nome: "Um", pais: "Brasil", sigla: "ABC1" },
      { chave: "b", nome: "Dois", pais: "Argentina", sigla: "ABC1" },
    ])).toHaveLength(0);
    expect(duplicadosPotenciais([
      { chave: "a", nome: "Um", pais: "Brasil", sigla: "ABC1" },
      { chave: "b", nome: "Dois", pais: "Brasil", sigla: "abc1" },
    ])).toHaveLength(1);
  });

  it("confiança não superestima complemento, sugestão nem nome de fonte", () => {
    const resultado = converterPlanilhaOffshore(planilha([linhaAtivo({
      "País": "Brasil", "Unidade / nome comercial": "FPSO Confiança",
      "Tipo de unidade": "FPSO", "Status em 01/01/2027": "Em operação",
      "Operador O&M da unidade": "Empresa O&M",
      "Proprietário / lessor da unidade": "Empresa Dona",
      "Helideck?": "Sim", "Frictape instalada?": "Sim",
      "Fonte principal": "ANP", "URL fonte": "https://www.gov.br/anp/x",
      "Prioridade comercial sugerida": "A confirmar",
    })]));
    if (!resultado.ok) throw new Error("conversão deveria funcionar");
    const nivel = (ativo: typeof resultado.base.ativos[0], campo: string) =>
      confiancasDoAtivo(ativo).find((item) => item.campo === campo)?.nivel;
    const ativo = resultado.base.ativos[0];
    expect(nivel(ativo, "nome")).toBe("Confirmado");
    for (const campo of ["om", "proprietario", "helideck",
      "frictapeInstalada"]) {
      expect(nivel(ativo, campo)).toBe("Parcialmente confirmado");
    }
    expect(nivel(ativo, "prioridadeSugerida")).toBe("Não verificado");
    // Nome de fonte sem URL não eleva nem a presença.
    const semUrl = { ...ativo, fonteUrl: "" };
    expect(nivel(semUrl, "nome")).toBe("Não verificado");
    expect(nivel(semUrl, "om")).toBe("Não verificado");
    // Confiança declarada é teto: parcial limita, baixa derruba.
    const parcial = { ...ativo, confiancaRegistro: "Parcial" };
    expect(nivel(parcial, "nome")).toBe("Parcialmente confirmado");
    const baixa = { ...ativo, confiancaRegistro: "Baixa – não verificado" };
    expect(nivel(baixa, "nome")).toBe("Não verificado");
    expect(nivel(baixa, "om")).toBe("Não verificado");
    // "Alta" declarada não confirma complemento sem evidência própria.
    const alta = { ...ativo, confiancaRegistro: "Alta" };
    expect(nivel(alta, "helideck")).toBe("Parcialmente confirmado");
  });

  it("status com negação não vira operação nem construção", () => {
    expect(statusGrupo("Não em operação")).toBe("Fora de operação");
    expect(statusGrupo("Fora de operação desde 2024"))
      .toBe("Fora de operação");
    expect(statusGrupo("Sem produção")).toBe("Fora de operação");
    expect(statusGrupo("Não sancionado")).toBe("Projeto");
    expect(statusGrupo("Em operação")).toBe("Em operação");
  });
  it("placeholder ampliado, teto baixo/médio/não confirmado e fonte placeholder", () => {
    for (const valor of ["Não confirmado", "Não confirmada", "Não validado",
      "A ser confirmado", "A ser validada", "Sem dados", "Indefinido",
      "Indefinida", "Status não confirmado pela operadora"]) {
      expect(ehPlaceholder(valor)).toBe(true);
    }
    const resultado = converterPlanilhaOffshore(planilha([linhaAtivo({
      "País": "Brasil", "Unidade / nome comercial": "FPSO Teto",
      "Tipo de unidade": "FPSO", "Status em 01/01/2027": "Em operação",
      "Helideck?": "Sim", "Prioridade comercial sugerida": "Alta",
      "Fonte principal": "A confirmar",
      "URL fonte": "https://www.gov.br/anp/x",
    })]));
    if (!resultado.ok) throw new Error("conversão deveria funcionar");
    const ativo = resultado.base.ativos[0];
    const nivel = (item: typeof ativo, campo: string) =>
      confiancasDoAtivo(item).find((c) => c.campo === campo)?.nivel;
    // Fonte placeholder não eleva, nem com URL oficial; prioridade
    // sugerida sem evidência é Não verificado.
    expect(nivel(ativo, "nome")).toBe("Não verificado");
    expect(nivel(ativo, "prioridadeSugerida")).toBe("Não verificado");
    const comFonte = { ...ativo, fonteNome: "ANP" };
    expect(nivel(comFonte, "prioridadeSugerida"))
      .toBe("Parcialmente confirmado");
    for (const declarada of ["Baixo", "Não confirmado", "Não validado"]) {
      expect(nivel({ ...comFonte, confiancaRegistro: declarada }, "nome"))
        .toBe("Não verificado");
    }
    expect(nivel({ ...comFonte, confiancaRegistro: "Médio" }, "nome"))
      .toBe("Parcialmente confirmado");
    expect(validarComercial("Alta", "A confirmar")).toContain("obrigatória");
  });

  it("status construção/sancionado e negação de inativo", () => {
    expect(statusGrupo("Construção")).toBe("Em construção");
    expect(statusGrupo("Sancionado")).toBe("Projeto sancionado");
    expect(statusGrupo("Não sancionado")).toBe("Projeto");
    expect(statusGrupo("Não em construção")).toBe("Projeto");
    expect(statusGrupo("Pré-construção")).toBe("Projeto");
    expect(statusGrupo("Inativo")).toBe("Fora de operação");
    expect(statusGrupo("Não ativo")).toBe("Fora de operação");
    expect(statusGrupo("Não inativo")).not.toBe("Fora de operação");
    expect(statusGrupo("Não desativado")).not.toBe("Fora de operação");
  });

  it("servidor recomputa chave/tipoRegistro e elemento nulo é inválido", () => {
    const gemeo = (operadora: string) => linhaAtivo({
      "País": "Brasil", "Unidade / nome comercial": "Fénix Exemplo",
      "Tipo de unidade": "FPSO",
      "Operador do campo / ativo": operadora,
      "Status em 01/01/2027": "Em operação",
    });
    const resultado = converterPlanilhaOffshore(
      planilha([gemeo("Operadora A"), gemeo("Operadora B")]));
    if (!resultado.ok) throw new Error("conversão deveria funcionar");
    const base = resultado.base;
    // Sufixos trocados entre os gêmeos: recusado.
    expect(validarBaseOffshore({
      ...base,
      ativos: [
        { ...base.ativos[0], chave: base.ativos[1].chave },
        { ...base.ativos[1], chave: base.ativos[0].chave },
      ],
    })).toContain("Chave de ativo");
    expect(validarBaseOffshore({
      ...base,
      ativos: [{ ...base.ativos[0], tipoRegistro: "agregado" },
        base.ativos[1]],
    })).toBeTruthy();
    expect(validarBaseOffshore({ ...base, ativos: [null] }))
      .toContain("elemento inválido");
    expect(validarBaseOffshore({ ...base, projetos: [null] }))
      .toContain("elemento inválido");
    expect(validarBaseOffshore({ ...base, cobertura: [null] }))
      .toContain("elemento inválido");
    expect(validarBaseOffshore({
      ...base,
      ativos: [{ ...base.ativos[0], frictapeAno: "ontem" },
        base.ativos[1]],
    })).toContain("Ano textual");
  });

});

describe("inteligência offshore — auditoria focada", () => {
  it("placeholder ampliado e ação com destinatário não é placeholder", () => {
    for (const valor of ["Não consta", "Não identificado",
      "Não disponível", "Não há informação", "Sem confirmação",
      "Em verificação", "Em levantamento", "Por confirmar", "Incerto",
      "Status incerto", "Operadora não identificada"]) {
      expect(ehPlaceholder(valor)).toBe(true);
    }
    expect(ehPlaceholder("Confirmar com a operadora se há helideck", "acao"))
      .toBe(false);
    expect(validarComercial("Alta",
      "Confirmar com a operadora se há helideck")).toBeNull();
    expect(validarComercial("Alta", "A confirmar")).toContain("obrigatória");
  });

  it("status: incerteza, negação por cláusula, pré-produção", () => {
    expect(statusGrupo("Possivelmente em operação")).toBe("A confirmar");
    expect(statusGrupo("Em operação (não confirmado)")).toBe("A confirmar");
    expect(statusGrupo("Não em operação; em construção"))
      .toBe("Em construção");
    expect(statusGrupo("Em operação, não em produção")).toBe("Em operação");
    expect(statusGrupo("Não inativo, em operação")).toBe("Em operação");
    expect(statusGrupo("Pré-produção")).toBe("Pré-produção");
    expect(statusGrupo("Em comissionamento")).toBe("Comissionamento");
    expect(statusGrupo("A confirmar")).toBe("Não informado");
  });

  it("agregado: conjunto de FPSOs, contagem, grupo e complexo", () => {
    expect(ehAgregado("Conjunto de FPSOs Exemplo", "FPSO")).toBe(true);
    expect(ehAgregado("38 plataformas Exemplo", "Plataforma fixa")).toBe(true);
    expect(ehAgregado("Grupo Exemplo", "FPSO")).toBe(true);
    expect(ehAgregado("Complexo Exemplo", "FPSO")).toBe(true);
    expect(ehAgregado("FPSO Exemplo Um", "FPSO")).toBe(false);
  });

  it("confiança: oficial só presença/status, todo campo exibido, tetos", () => {
    const resultado = converterPlanilhaOffshore(planilha([linhaAtivo({
      "País": "Brasil", "Unidade / nome comercial": "FPSO Confiança Dois",
      "Tipo de unidade": "FPSO", "Status em 01/01/2027": "Em operação",
      "Campo / desenvolvimento": "Campo Exemplo",
      "Operador do campo / ativo": "Operadora Exemplo",
      "Sigla ANP / ID regulatório": "FPEX1",
      "Capacidade nominal (bpd)": "100000",
      "Fonte principal": "ANP", "URL fonte": "https://www.gov.br/anp/x",
    })]));
    if (!resultado.ok) throw new Error("conversão deveria funcionar");
    const ativo = resultado.base.ativos[0];
    const confiancas = confiancasDoAtivo(ativo);
    const nivel = (item: typeof ativo, campo: string,
      opcoes?: { camposSemFontePropria?: string[] }) =>
      confiancasDoAtivo(item, opcoes)
        .find((c) => c.campo === campo)?.nivel;
    expect(nivel(ativo, "nome")).toBe("Confirmado");
    expect(nivel(ativo, "status")).toBe("Confirmado");
    for (const campo of ["pais", "campo", "operadora", "tipo", "sigla",
      "capacidadeNominal"]) {
      expect(nivel(ativo, campo)).toBe("Parcialmente confirmado");
    }
    expect(confiancas.map((c) => c.campo)).toContain("compradorTecnico");
    expect(confiancas.map((c) => c.campo)).toContain("proximaAcaoSugerida");
    for (const declarada of ["Incerta", "Fraca"]) {
      expect(nivel({ ...ativo, confiancaRegistro: declarada }, "nome"))
        .toBe("Não verificado");
    }
    for (const declarada of ["Preliminar", "Não totalmente confirmado"]) {
      expect(nivel({ ...ativo, confiancaRegistro: declarada }, "nome"))
        .toBe("Parcialmente confirmado");
    }
    // Campo copiado sem a fonte dele rebaixa.
    expect(nivel(ativo, "nome", { camposSemFontePropria: ["nome"] }))
      .toBe("Parcialmente confirmado");
  });

  it("duplicado por pontuação e país canônico, sem fundir a chave", () => {
    expect(identidadeCanonicaOffshore("P-74"))
      .toBe(identidadeCanonicaOffshore("P74"));
    expect(paisCanonicoOffshore("BR")).toBe(paisCanonicoOffshore("Brazil"));
    expect(duplicadosPotenciais([
      { chave: "a", nome: "P-74", pais: "BR", sigla: "ABC-1" },
      { chave: "b", nome: "P74", pais: "Brasil", sigla: "ABC1" },
    ])).toHaveLength(1);
    expect(chaveAtivo({ sigla: "ABC-1", pais: "Brasil", nome: "P-74",
      operadora: "X", tipo: "FPSO" }))
      .not.toBe(chaveAtivo({ sigla: "ABC1", pais: "Brasil", nome: "P74",
        operadora: "X", tipo: "FPSO" }));
  });

  it("sufixo de duplicado usa conteúdo completo e é estável", () => {
    const gemeo = (bacia: string) => linhaAtivo({
      "País": "Brasil", "Unidade / nome comercial": "Fénix Exemplo",
      "Tipo de unidade": "FPSO",
      "Operador do campo / ativo": "Operadora Exemplo",
      "Campo / desenvolvimento": "Campo Exemplo",
      "Status em 01/01/2027": "Em operação", "Bacia / região": bacia,
    });
    const ordem1 = converterPlanilhaOffshore(
      planilha([gemeo("Santos"), gemeo("Campos")]));
    const ordem2 = converterPlanilhaOffshore(
      planilha([gemeo("Campos"), gemeo("Santos")]));
    if (!ordem1.ok || !ordem2.ok) throw new Error("conversão deveria funcionar");
    const chaveDe = (base: typeof ordem1.base, bacia: string) =>
      base.ativos.find((a) => a.bacia === bacia)?.chave;
    expect(chaveDe(ordem1.base, "Santos"))
      .not.toBe(chaveDe(ordem1.base, "Campos"));
    expect(chaveDe(ordem2.base, "Santos")).toBe(chaveDe(ordem1.base, "Santos"));
    expect(validarBaseOffshore(ordem1.base)).toBeNull();
    // Idênticos: conjunto de chaves igual em qualquer ordem.
    const identicos = converterPlanilhaOffshore(
      planilha([gemeo("Santos"), gemeo("Santos")]));
    if (!identicos.ok) throw new Error("conversão deveria funcionar");
    expect(new Set(identicos.base.ativos.map((a) => a.chave)).size).toBe(2);
    expect(validarBaseOffshore(identicos.base)).toBeNull();
  });

  it("ano omitido e cobertura BR/Brasil são inválidos", () => {
    const resultado = converterPlanilhaOffshore(planilha([ATIVO_ANP]));
    if (!resultado.ok) throw new Error("conversão deveria funcionar");
    const semAno = { ...resultado.base.ativos[0] } as
      Record<string, unknown>;
    delete semAno.anoInicio;
    expect(validarBaseOffshore({
      ...resultado.base, ativos: [semAno],
    })).toContain("Ano de início");
    expect(validarBaseOffshore({
      ...resultado.base,
      cobertura: [resultado.base.cobertura[0],
        { ...resultado.base.cobertura[0], pais: "BR" }],
    })).toContain("País repetido");
  });
});
