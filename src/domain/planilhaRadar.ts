import type { SeedData } from "./types";

/**
 * Conversão da planilha oficial de prospectos para a base do Radar.
 * Uma versão só: a tela usa ao importar a planilha no navegador e o
 * `seed:import` usa ao gerar a seed local. Só os campos permitidos saem
 * daqui — LinkedIn, e-mail e telefone da planilha nunca entram no
 * resultado, nem chegam ao servidor.
 */

type Celula = string | number | boolean | Date | null | undefined;
type Registro = Record<string, Celula>;

export type ResultadoConversao =
  | { ok: true; base: SeedData; contatosIgnorados: number }
  | { ok: false; erro: string };

const COLUNAS: Record<string, string[]> = {
  Clientes: [
    "Empresa", "Prioridade", "Segmento", "Potencial comercial",
    "Tem helideck?", "Aderência ao núcleo offshore/naval",
    "Portal de RFQ/compras", "Confiança do portal", "Observação do portal",
  ],
  Contatos: ["Empresa", "Nome", "Cargo", "Papel no ciclo de compra"],
  "Oferta x Empresa": [
    "Empresa", "Maior aderência", "Oferta para abrir a conta",
    "Cross-sell na sequência", "Contato comprador",
    "Contato especificador/aprovador", "Próxima ação de lista",
  ],
};

/**
 * Identificador estável vem do nome, porque a planilha não tem id:
 * conta é o slug do nome da empresa; contato é o slug de nome + empresa.
 * Renomear conta ou contato (ou trocar o contato de empresa) aparece na
 * conferência como removido + novo, nunca como alteração silenciosa.
 */
export function slugRadar(nome: string): string {
  return nome
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}

// Aliases explícitos: nome da empresa nos contatos -> nome da conta.
// Sem alias e sem conta correspondente, o contato fica órfão (não é
// descartado) e só se liga a uma conta numa próxima importação.
const ACCOUNT_ALIASES: Record<string, string> = {
  "MODEC Brasil": "MODEC",
  "Saipem Brasil": "Saipem",
  "DOF Brasil": "DOF",
  "Trident Energy Brasil": "Trident Energy",
};

function texto(valor: Celula): string {
  if (valor === null || valor === undefined) return "";
  if (valor instanceof Date) return valor.toISOString().slice(0, 10);
  return String(valor).trim();
}

function textoOuNulo(valor: Celula): string | null {
  const convertido = texto(valor);
  return convertido === "" ? null : convertido;
}

// Normalização na importação (não na renderização): a frase de abordagem
// vira a instrução sem abordagem já na base convertida.
function normalizeNextListAction(valor: Celula): string {
  return texto(valor).replace(
    /confirmar canal de compras com o contato mapeado antes de qualquer abordagem/i,
    "Confirmar canal de compras — sem abordagem; aguardar palavra de Marlon",
  );
}

interface RegistrosBase {
  empresas: Registro[];
  contatos: Registro[];
  ofertas: Registro[];
}

function converterRegistros(registros: RegistrosBase): ResultadoConversao {
  const problemas: string[] = [];

  const accounts = registros.empresas.map((e, indice) => {
    const nome = texto(e["Empresa"]);
    const aderencia = texto(e["Aderência ao núcleo offshore/naval"]);
    let coreFit: "nucleo" | "adjacente" | null = null;
    if (aderencia.startsWith("Núcleo")) coreFit = "nucleo";
    else if (aderencia.startsWith("Adjacente")) coreFit = "adjacente";
    else {
      problemas.push(
        `Clientes, linha ${indice + 2}: aderência desconhecida (onshore não entra disfarçado)`,
      );
    }
    const prioridade = texto(e["Prioridade"]);
    if (!["A", "B", "C"].includes(prioridade)) {
      problemas.push(`Clientes, linha ${indice + 2}: prioridade deve ser A, B ou C`);
    }
    const portalNome = texto(e["Portal de RFQ/compras"]);
    return {
      id: slugRadar(nome),
      name: nome,
      priority: prioridade as "A" | "B" | "C",
      segment: texto(e["Segmento"]),
      potential: texto(e["Potencial comercial"]),
      helideck: textoOuNulo(e["Tem helideck?"]),
      coreFit: coreFit ?? "nucleo",
      portal: {
        name: portalNome,
        identified: portalNome !== "Não identificado publicamente",
        confidence: texto(e["Confiança do portal"]) as "Alta" | "Média" | "Baixa" | "—",
        note: textoOuNulo(e["Observação do portal"]),
      },
    };
  });

  const accountByName = new Map(accounts.map((a) => [a.name, a]));

  // Linha de contato sem cargo ou sem papel é marcador de "a mapear" na
  // planilha, não contato: fica fora da base e é contada, como já era na
  // seed local. Contato de verdade tem os dois campos.
  let contatosIgnorados = 0;
  const contacts = registros.contatos.flatMap((c) => {
    const empresa = texto(c["Empresa"]);
    const nome = texto(c["Nome"]);
    const cargo = texto(c["Cargo"]);
    const papel = texto(c["Papel no ciclo de compra"]);
    if (!cargo || !papel) {
      contatosIgnorados += 1;
      return [];
    }
    const accountName = ACCOUNT_ALIASES[empresa] ?? empresa;
    const account = accountByName.get(accountName) ?? null;
    return [{
      id: slugRadar(`${nome} ${empresa}`),
      accountId: account?.id ?? null,
      empresaNome: empresa,
      name: nome,
      role: cargo,
      buyingRole: papel,
    }];
  });

  const offers = registros.ofertas.map((o) => ({
    accountId: accountByName.get(texto(o["Empresa"]))?.id ?? "",
    strongestFit: texto(o["Maior aderência"]),
    openingOffer: texto(o["Oferta para abrir a conta"]),
    crossSell: texto(o["Cross-sell na sequência"]),
    buyerContact: texto(o["Contato comprador"]),
    specifierContact: texto(o["Contato especificador/aprovador"]),
    nextListAction: normalizeNextListAction(o["Próxima ação de lista"]),
  }));

  // Integridade sem totais fixos: listas não vazias, ids únicos, campos
  // obrigatórios presentes e toda oferta ligada a uma conta. Se a
  // planilha mudar de forma, a conversão falha em vez de chutar.
  if (accounts.length === 0) problemas.push("Clientes: nenhuma conta na planilha");
  if (contacts.length === 0) problemas.push("Contatos: nenhum contato na planilha");
  if (offers.length === 0) problemas.push("Oferta x Empresa: nenhuma oferta na planilha");

  const idsUnicos = (rotulo: string, ids: string[]) => {
    const vistos = new Set<string>();
    for (const id of ids) {
      if (!id) problemas.push(`${rotulo}: identificador vazio (nome só com símbolos?)`);
      else if (vistos.has(id)) problemas.push(`${rotulo}: identificador repetido "${id}"`);
      vistos.add(id);
    }
  };
  idsUnicos("Clientes", accounts.map((a) => a.id));
  idsUnicos("Contatos", contacts.map((c) => c.id));
  idsUnicos("Oferta x Empresa", offers.map((o) => o.accountId));

  const obrigatorio = (rotulo: string, indice: number, campo: string, valor: string) => {
    if (!valor) problemas.push(`${rotulo}, linha ${indice + 2}: campo obrigatório vazio "${campo}"`);
  };
  accounts.forEach((a, i) => {
    obrigatorio("Clientes", i, "Empresa", a.name);
    obrigatorio("Clientes", i, "Segmento", a.segment);
    obrigatorio("Clientes", i, "Potencial comercial", a.potential);
    obrigatorio("Clientes", i, "Portal de RFQ/compras", a.portal.name);
    obrigatorio("Clientes", i, "Confiança do portal", a.portal.confidence);
    if (!["Alta", "Média", "Baixa", "—"].includes(a.portal.confidence)) {
      problemas.push(`Clientes, linha ${i + 2}: confiança do portal desconhecida`);
    }
  });
  contacts.forEach((c, i) => {
    obrigatorio("Contatos", i, "Empresa", c.empresaNome);
    obrigatorio("Contatos", i, "Nome", c.name);
  });
  const accountIds = new Set(accounts.map((a) => a.id));
  offers.forEach((o, i) => {
    if (!o.accountId || !accountIds.has(o.accountId)) {
      problemas.push(`Oferta x Empresa, linha ${i + 2}: oferta sem conta correspondente em Clientes`);
    }
    obrigatorio("Oferta x Empresa", i, "Maior aderência", o.strongestFit);
    obrigatorio("Oferta x Empresa", i, "Oferta para abrir a conta", o.openingOffer);
    obrigatorio("Oferta x Empresa", i, "Cross-sell na sequência", o.crossSell);
    obrigatorio("Oferta x Empresa", i, "Contato comprador", o.buyerContact);
    obrigatorio("Oferta x Empresa", i, "Contato especificador/aprovador", o.specifierContact);
    obrigatorio("Oferta x Empresa", i, "Próxima ação de lista", o.nextListAction);
  });
  const contasComOferta = new Set(offers.map((o) => o.accountId));
  const semOferta = accounts.filter((a) => !contasComOferta.has(a.id)).length;
  if (semOferta > 0) {
    problemas.push(`Oferta x Empresa: ${semOferta} conta(s) de Clientes sem oferta correspondente`);
  }

  // Varredura de texto livre: e-mail, telefone ou URL em qualquer campo
  // permitido reprova a conversão — sanitização não é só remover colunas
  // nomeadas. O dado encontrado não é exibido: ele é o dado sensível.
  const SENSITIVE = /[\w.+-]+@[\w-]+\.[\w.]+|https?:\/\/|linkedin\.com|\+?\d[\d\s().-]{8,}\d/i;
  if (SENSITIVE.test(JSON.stringify({ accounts, contacts, offers }))) {
    problemas.push("A planilha tem e-mail, telefone ou link num campo que iria para a base; nada foi importado");
  }

  if (problemas.length > 0) {
    return { ok: false, erro: problemas.slice(0, 5).join("; ") };
  }
  return {
    ok: true,
    contatosIgnorados,
    base: {
      accounts,
      contacts,
      offers,
      orphanContacts: contacts.filter((c) => c.accountId === null),
    },
  };
}

/** Converte as abas lidas da planilha (linhas de células, com cabeçalho). */
export function converterPlanilhaRadar(
  abas: Record<string, Celula[][]>,
): ResultadoConversao {
  const registros: RegistrosBase = { empresas: [], contatos: [], ofertas: [] };
  const destino: Record<string, Registro[]> = {
    Clientes: registros.empresas,
    Contatos: registros.contatos,
    "Oferta x Empresa": registros.ofertas,
  };
  for (const [aba, colunas] of Object.entries(COLUNAS)) {
    const linhas = abas[aba];
    if (!linhas || linhas.length === 0) {
      return { ok: false, erro: `A planilha não tem a aba "${aba}". Nada foi importado.` };
    }
    const cabecalho = linhas[0].map((celula) => texto(celula));
    const faltando = colunas.filter((coluna) => !cabecalho.includes(coluna));
    if (faltando.length > 0) {
      return {
        ok: false,
        erro: `Na aba "${aba}" falta a coluna obrigatória "${faltando[0]}". Nada foi importado.`,
      };
    }
    for (const linha of linhas.slice(1)) {
      const preenchidas = linha.filter((celula) => texto(celula) !== "").length;
      // Linha vazia e linha de nota (uma célula só, depois dos dados)
      // não são registro.
      if (preenchidas <= 1) continue;
      const registro: Registro = {};
      for (const coluna of colunas) {
        registro[coluna] = linha[cabecalho.indexOf(coluna)] ?? null;
      }
      destino[aba].push(registro);
    }
  }
  return converterRegistros(registros);
}

/** Converte a seed bruta local (objetos por coluna), para o seed:import. */
export function converterSeedBruta(bruta: {
  empresas: Registro[];
  contatos: Registro[];
  ofertas: Registro[];
}): ResultadoConversao {
  return converterRegistros(bruta);
}
