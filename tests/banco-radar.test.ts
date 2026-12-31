import { generateKeyPairSync, createSign, randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import worker from "../worker/index";
import { cookieSessaoTeste } from "./sessao-teste";
import { converterPlanilhaRadar } from "../src/domain/planilhaRadar";
import { partirBaseRadar } from "../src/components/importarRadar";
import type { SeedData } from "../src/domain/types";

/**
 * Base do Radar no banco com D1 local de verdade (SQLite com as mesmas
 * migrations) e tokens fictícios. Planilha, contas e contatos são
 * fictícios; a planilha real nunca entra nos testes.
 */

const EQUIPE = "equipe-exemplo.cloudflareaccess.com";
const AUD = "0123456789abcdef".repeat(4);

function gerarChave() {
  const { publicKey, privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
  const jwk = publicKey.export({ format: "jwk" }) as { n: string; e: string };
  return {
    kid: "chave-teste",
    privateKey,
    publica: { kid: "chave-teste", kty: "RSA", n: jwk.n, e: jwk.e },
  };
}

type Corpo = Record<string, never>;

function criarAmbiente(chave: ReturnType<typeof gerarChave>) {
  const banco = new DatabaseSync(":memory:");
  for (const migration of [
    "0001_pessoas", "0002_rfqs_pipeline", "0003_workspace",
    "0004_backup", "0005_radar", "0006_vinculos_autor", "0007_ia_uso", "0008_ia_neurons", "0009_gestao_90_dias", "0011_cotacoes", "0012_cotacoes_mutacao", "0013_auth_propria", "0014_auth_tabelas", "0015_tentativas_auth", "0016_totp", "0017_totp_correcoes",
  ]) {
    banco.exec(readFileSync(`migrations/${migration}.sql`, "utf8"));
  }
  // O D1 recusa SELECT composto com mais de 5 termos; o SQLite puro
  // aceita centenas. Impõe o mesmo limite aqui, como no backup.
  function conferirLimiteComposto(sql: string) {
    const pilha = [0];
    for (const trecho of sql.split(/(\(|\)|\bUNION\b)/i)) {
      if (trecho === "(") pilha.push(0);
      else if (trecho === ")") {
        if ((pilha.pop() ?? 0) > 4) throw new Error("too many terms in compound SELECT");
      } else if (/^union$/i.test(trecho)) {
        pilha[pilha.length - 1] += 1;
      }
    }
    if (pilha.some((unioes) => unioes > 4)) {
      throw new Error("too many terms in compound SELECT");
    }
  }
  const db = {
    banco,
    prepare(sql: string) {
      conferirLimiteComposto(sql);
      const comando = banco.prepare(sql);
      let valores: unknown[] = [];
      const stmt = {
        bind(...novos: unknown[]) {
          valores = novos;
          return stmt;
        },
        async first<T>() {
          return (comando.get(...(valores as never[])) as T) ?? null;
        },
        async all<T>() {
          return { results: comando.all(...(valores as never[])) as T[] };
        },
        async run() {
          const resultado = comando.run(...(valores as never[]));
          return {
            meta: {
              changes: Number(resultado.changes),
              rows_written: Number(resultado.changes),
            },
          };
        },
        executar() {
          const resultado = comando.run(...(valores as never[]));
          return {
            meta: {
              changes: Number(resultado.changes),
              rows_written: Number(resultado.changes),
            },
          };
        },
      };
      return stmt;
    },
    async batch(statements: { executar: () => { meta: { changes: number } } }[]) {
      banco.exec("BEGIN");
      try {
        const resultados = statements.map((stmt) => stmt.executar());
        banco.exec("COMMIT");
        return resultados;
      } catch (problema) {
        banco.exec("ROLLBACK");
        throw problema;
      }
    },
  };
  const env = {
    DB: db,
    ACCESS_TEAM_DOMAIN: EQUIPE,
    ACCESS_AUD: AUD,
    PRIMEIRO_ADMIN_EMAIL: "admin@exemplo.test",
      TOTP_CHAVE_CIFRAGEM: "chave-de-teste-totp-com-mais-de-32-caracteres",
    ACCESS_CERTS_URL: `http://127.0.0.1:3101/certs?caso=${randomUUID()}`,
  };

  function token(email: string): string {
    const agora = Math.floor(Date.now() / 1000);
    const codificar = (valor: unknown) =>
      Buffer.from(JSON.stringify(valor)).toString("base64url");
    const corpo = `${codificar({ alg: "RS256", kid: chave.kid, typ: "JWT" })}.${codificar({
      iss: `https://${EQUIPE}`, aud: AUD, exp: agora + 3600, iat: agora, email,
    })}`;
    return `${corpo}.${createSign("RSA-SHA256").update(corpo).sign(chave.privateKey).toString("base64url")}`;
  }

  async function pedir(
    caminho: string,
    opcoes: { metodo?: string; email?: string; corpo?: unknown } = {},
  ) {
    const request = new Request(`https://sistema.exemplo.test${caminho}`, {
      method: opcoes.metodo ?? "GET",
      headers: {
        ...(opcoes.email ? { cookie: cookieSessaoTeste(banco, opcoes.email, "admin@exemplo.test") } : {}),
        ...(opcoes.corpo !== undefined
          ? { "content-type": "application/json", origin: "https://sistema.exemplo.test" }
          : {}),
      },
      body: opcoes.corpo !== undefined ? JSON.stringify(opcoes.corpo) : undefined,
    });
    const resposta = await worker.fetch(request, env as never);
    return { status: resposta.status, corpo: (await resposta.json()) as Corpo };
  }

  async function prepararEquipe() {
    await pedir("/api/eu", { email: "admin@exemplo.test" });
    for (const [nome, email, papel] of [
      ["Diretora Exemplo", "diretora@exemplo.test", "diretora"],
      ["Comercial Exemplo", "comercial@exemplo.test", "comercial"],
      ["Procurement Exemplo", "procurement@exemplo.test", "procurement"],
      ["Processos Exemplo", "processos@exemplo.test", "processos"],
      ["Estagiária Exemplo", "estagiaria@exemplo.test", "estagiaria"],
    ] as const) {
      const resposta = await pedir("/api/pessoas", {
        metodo: "POST", email: "admin@exemplo.test",
        corpo: { nome, email, papel },
      });
      expect(resposta.status).toBe(201);
    }
  }

  return { banco, env, pedir, prepararEquipe };
}

type Ambiente = ReturnType<typeof criarAmbiente>;

/** Planilha fictícia nas três abas, como a tela lê do .xlsx. */
function planilhaFicticia(opcoes: {
  semContaB?: boolean;
  nomeContaA?: string;
  potencialA?: string;
} = {}) {
  const nomeA = opcoes.nomeContaA ?? "Operadora Fictícia";
  const clientes: unknown[][] = [
    ["Empresa", "Prioridade", "Segmento", "Potencial comercial", "Tem helideck?",
      "Aderência ao núcleo offshore/naval", "Portal de RFQ/compras",
      "Confiança do portal", "Observação do portal"],
    [nomeA, "A", "Operadoras", opcoes.potencialA ?? "FPSO com helideck", "Sim",
      "Núcleo offshore", "Portal Fictício", "Alta", null],
  ];
  const contatos: unknown[][] = [
    ["Empresa", "Nome", "Cargo", "Papel no ciclo de compra", "LinkedIn", "E-mail"],
    [nomeA, "Compradora Fictícia", "Gerente de Suprimentos",
      "Comprador direto (processo de compra)", "https://linkedin.exemplo/x", "x@exemplo.test"],
    ["Empresa Sem Conta", "Órfão Fictício", "Coordenador",
      "Especificador técnico", null, null],
    [nomeA, "A mapear", null, null, null, null],
  ];
  const ofertas: unknown[][] = [
    ["Empresa", "Maior aderência", "Oferta para abrir a conta",
      "Cross-sell na sequência", "Contato comprador",
      "Contato especificador/aprovador", "Próxima ação de lista"],
    [nomeA, "Frictape", "Rede de helideck", "Wolf Safety",
      "Compradora Fictícia", "Especificador Fictício", "Confirmar canal de compras"],
  ];
  if (!opcoes.semContaB) {
    clientes.push(["Estaleiro Fictício", "B", "Estaleiros", "Anteparas", null,
      "Núcleo naval", "Não identificado publicamente", "—", null]);
    ofertas.push(["Estaleiro Fictício", "Roxtec", "Vedação de cabos", "Dropsafe",
      "Comprador Fictício", "Especificador Fictício", "Confirmar canal de compras"]);
  }
  return { Clientes: clientes, Contatos: contatos, "Oferta x Empresa": ofertas };
}

function baseFicticia(opcoes?: Parameters<typeof planilhaFicticia>[0]): SeedData {
  const resultado = converterPlanilhaRadar(
    planilhaFicticia(opcoes) as never,
  );
  if (!resultado.ok) throw new Error(resultado.erro);
  return resultado.base;
}

async function importar(
  ambiente: Ambiente,
  base: SeedData,
  email = "admin@exemplo.test",
) {
  const partes = partirBaseRadar(base);
  const inicio = await ambiente.pedir("/api/radar/importar/iniciar", {
    metodo: "POST", email, corpo: { totalPartes: partes.length },
  });
  if (inicio.status !== 200) return { inicio, conferencia: null, confirmacao: null };
  const importacaoId = inicio.corpo.importacaoId as string;
  for (const [numero, bloco] of partes.entries()) {
    const resposta = await ambiente.pedir("/api/radar/importar/partes", {
      metodo: "POST", email, corpo: { importacaoId, numero, bloco },
    });
    expect(resposta.status).toBe(200);
  }
  const conferencia = await ambiente.pedir("/api/radar/importar/conferir", {
    metodo: "POST", email, corpo: { importacaoId },
  });
  expect(conferencia.status).toBe(200);
  const confirmacao = await ambiente.pedir("/api/radar/importar/confirmar", {
    metodo: "POST", email, corpo: { importacaoId, confirmacaoExtra: true, confirmacaoRemocao: true },
  });
  return { inicio, conferencia, confirmacao, importacaoId };
}

describe("Conversão da planilha do Radar", () => {
  it("aceita colunas em outra ordem e só leva campos permitidos", () => {
    const abas = planilhaFicticia();
    // Inverte as colunas de Contatos, incluindo LinkedIn e e-mail.
    abas.Contatos = abas.Contatos.map((linha) => [...linha].reverse());
    const resultado = converterPlanilhaRadar(abas as never);
    if (!resultado.ok) throw new Error(resultado.erro);
    expect(resultado.base.accounts).toHaveLength(2);
    expect(resultado.base.contacts).toHaveLength(2);
    expect(resultado.base.orphanContacts).toHaveLength(1);
    expect(resultado.contatosIgnorados).toBe(1);
    const serializado = JSON.stringify(resultado.base);
    expect(serializado).not.toContain("linkedin");
    expect(serializado).not.toContain("@exemplo.test");
  });

  it("coluna obrigatória faltando bloqueia tudo e diz o nome da coluna", () => {
    const abas = planilhaFicticia();
    abas.Clientes[0] = (abas.Clientes[0] as string[]).filter(
      (coluna) => coluna !== "Prioridade",
    );
    const resultado = converterPlanilhaRadar(abas as never);
    expect(resultado.ok).toBe(false);
    if (!resultado.ok) expect(resultado.erro).toContain('"Prioridade"');
  });

  it("identificador vem do nome: renomear muda o id da conta", () => {
    const antes = baseFicticia();
    const depois = baseFicticia({ nomeContaA: "Operadora Renomeada" });
    expect(antes.accounts[0].id).toBe("operadora-ficticia");
    expect(depois.accounts[0].id).toBe("operadora-renomeada");
  });
});

describe("Base do Radar no banco", () => {
  let chave: ReturnType<typeof gerarChave>;
  let ambiente: Ambiente;

  beforeEach(async () => {
    chave = gerarChave();
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(JSON.stringify({ keys: [chave.publica] }), { status: 200 })),
    );
    ambiente = criarAmbiente(chave);
    await ambiente.prepararEquipe();
  });

  afterEach(() => vi.unstubAllGlobals());

  it("sem base carregada, administrador pode importar e os outros não", async () => {
    const admin = await ambiente.pedir("/api/radar", { email: "admin@exemplo.test" });
    expect(admin.corpo.carregada).toBe(false);
    expect(admin.corpo.podeImportar).toBe(true);
    const diretora = await ambiente.pedir("/api/radar", { email: "diretora@exemplo.test" });
    expect(diretora.corpo.carregada).toBe(false);
    expect(diretora.corpo.podeImportar).toBe(false);
    const dashboard = await ambiente.pedir("/api/dashboard", { email: "admin@exemplo.test" });
    expect(dashboard.corpo.kpis).toBeNull();
  });

  it("só o administrador importa; a diretora não", async () => {
    const resultado = await importar(ambiente, baseFicticia(), "diretora@exemplo.test");
    expect(resultado.inicio.status).toBe(403);
  });

  it("importar, reimportar igual dá zero mudanças e alterar grava só a linha mudada", async () => {
    const primeira = await importar(ambiente, baseFicticia());
    expect(primeira.confirmacao?.status).toBe(200);
    const conf1 = primeira.conferencia?.corpo.conferencia as unknown as Corpo;
    expect((conf1.totais as Corpo).contas).toMatchObject({ total: 2, novos: 2 });

    const segunda = await importar(ambiente, baseFicticia());
    const conf2 = segunda.conferencia?.corpo.conferencia as unknown as Corpo;
    for (const tipo of ["contas", "contatos", "ofertas"]) {
      const totais = (conf2.totais as Record<string, Corpo>)[tipo];
      expect(totais.novos).toBe(0);
      expect(totais.alterados).toBe(0);
      expect(totais.removidos).toBe(0);
      expect(totais.iguais).toBe(totais.total);
    }
    // Estimativa de zero mudanças: só limpar as partes e fechar.
    expect(conf2.estimativaLinhasGravadas).toBe(2);

    const terceira = await importar(
      ambiente, baseFicticia({ potencialA: "FPSO com helideck e rede nova" }),
    );
    const conf3 = terceira.conferencia?.corpo.conferencia as unknown as Corpo;
    expect((conf3.totais as Record<string, Corpo>).contas.alterados).toBe(1);
    expect((conf3.totais as Record<string, Corpo>).contatos.alterados).toBe(0);
    const radar = await ambiente.pedir("/api/radar?conta=operadora-ficticia", {
      email: "admin@exemplo.test",
    });
    expect((radar.corpo.selecionada as Corpo).potential).toContain("rede nova");
  });

  it("conta removida fica inativa, some das telas e volta reativada sem duplicar", async () => {
    await importar(ambiente, baseFicticia());
    // RFQ e oportunidade citando a conta que vai sair continuam iguais.
    const rfq = await ambiente.pedir("/api/rfqs", {
      metodo: "POST", email: "comercial@exemplo.test",
      corpo: {
        chaveEnvio: randomUUID(), conta: "Estaleiro Fictício",
        titulo: "Vedação de cabos", referencia: "", prazo: "",
        texto: "passagem de cabos em antepara", exclusiva: false,
      },
    });
    expect(rfq.status).toBe(201);

    const remocao = await importar(ambiente, baseFicticia({ semContaB: true }));
    const conf = remocao.conferencia?.corpo.conferencia as unknown as Corpo;
    expect((conf.totais as Record<string, Corpo>).contas.removidos).toBe(1);

    const radar = await ambiente.pedir("/api/radar", { email: "admin@exemplo.test" });
    expect((radar.corpo.contas as Corpo[]).map((c) => c.id)).toEqual(["operadora-ficticia"]);
    const dashboard = await ambiente.pedir("/api/dashboard", { email: "admin@exemplo.test" });
    expect((dashboard.corpo.kpis as Corpo).accounts).toBe(1);
    const rfqs = await ambiente.pedir("/api/rfqs", { email: "admin@exemplo.test" });
    expect((rfqs.corpo.itens as Corpo[])[0].accountName).toBe("Estaleiro Fictício");
    const avaliar = await ambiente.pedir("/api/rfq/avaliar", {
      metodo: "POST", email: "admin@exemplo.test",
      corpo: { conta: "Estaleiro Fictício", titulo: "Vedação", texto: "", exclusiva: false },
    });
    expect(avaliar.corpo.contaBase).toBeNull();

    const volta = await importar(ambiente, baseFicticia());
    const confVolta = volta.conferencia?.corpo.conferencia as unknown as Corpo;
    expect((confVolta.totais as Record<string, Corpo>).contas.reativados).toBe(1);
    expect((confVolta.totais as Record<string, Corpo>).contas.novos).toBe(0);
    const radarDepois = await ambiente.pedir("/api/radar", { email: "admin@exemplo.test" });
    expect(radarDepois.corpo.contas).toHaveLength(2);
  });

  it("conta renomeada aparece como removida + nova na conferência", async () => {
    await importar(ambiente, baseFicticia());
    const renomeada = await importar(
      ambiente, baseFicticia({ nomeContaA: "Operadora Renomeada" }),
    );
    const conf = renomeada.conferencia?.corpo.conferencia as unknown as Corpo;
    const contas = (conf.totais as Record<string, Corpo>).contas;
    expect(contas.novos).toBe(1);
    expect(contas.removidos).toBe(1);
  });


  it("remover mais de 20% das contas ativas exige confirmação extra com total e percentual", async () => {
    await importar(ambiente, baseFicticia());
    const partes = partirBaseRadar(baseFicticia({ semContaB: true }));
    const inicio = await ambiente.pedir("/api/radar/importar/iniciar", {
      metodo: "POST", email: "admin@exemplo.test", corpo: { totalPartes: partes.length },
    });
    const importacaoId = inicio.corpo.importacaoId as string;
    for (const [numero, bloco] of partes.entries()) {
      expect((await ambiente.pedir("/api/radar/importar/partes", {
        metodo: "POST", email: "admin@exemplo.test",
        corpo: { importacaoId, numero, bloco },
      })).status).toBe(200);
    }
    const conferencia = await ambiente.pedir("/api/radar/importar/conferir", {
      metodo: "POST", email: "admin@exemplo.test", corpo: { importacaoId },
    });
    const conf = conferencia.corpo.conferencia as unknown as Corpo;
    expect(conf).toMatchObject({
      contasAtivasAntes: 2, contasRemovidas: 1, percentualContasRemovidas: 50,
      exigeConfirmacaoRemocao: true,
    });
    const semExtra = await ambiente.pedir("/api/radar/importar/confirmar", {
      metodo: "POST", email: "admin@exemplo.test",
      corpo: { importacaoId, confirmacaoExtra: true },
    });
    expect(semExtra.status).toBe(409);
    expect(String(semExtra.corpo.erro)).toContain("1 de 2");
    expect(String(semExtra.corpo.erro)).toContain("50%");
    const radar = await ambiente.pedir("/api/radar", { email: "admin@exemplo.test" });
    expect(radar.corpo.contas).toHaveLength(2);
    const comExtra = await ambiente.pedir("/api/radar/importar/confirmar", {
      metodo: "POST", email: "admin@exemplo.test",
      corpo: { importacaoId, confirmacaoExtra: true, confirmacaoRemocao: true },
    });
    expect(comExtra.status).toBe(200);
  });

  it("remover exatamente 20% das contas não exige confirmação extra", async () => {
    const fazerBase = (quantas: number): SeedData => {
      const contas = Array.from({ length: quantas }, (_, i) => ({
        id: `conta-${i}`, name: `Conta ${i}`, priority: "A" as const,
        segment: "Operadoras", potential: "FPSO", helideck: null,
        coreFit: "nucleo" as const,
        portal: { name: "Portal", identified: true, confidence: "Alta" as const, note: null },
      }));
      return {
        accounts: contas,
        contacts: contas.map((conta, i) => ({
          id: `contato-${i}`, accountId: conta.id, empresaNome: conta.name,
          name: `Contato ${i}`, role: "Gerente", buyingRole: "Comprador direto",
        })),
        offers: contas.map((conta) => ({
          accountId: conta.id, strongestFit: "Frictape", openingOffer: "Rede",
          crossSell: "Wolf Safety", buyerContact: "Comprador",
          specifierContact: "Especificador", nextListAction: "Validar",
        })),
        orphanContacts: [],
      };
    };
    await importar(ambiente, fazerBase(5));
    const resultado = await importar(ambiente, fazerBase(4));
    const conf = resultado.conferencia?.corpo.conferencia as unknown as Corpo;
    expect(conf).toMatchObject({
      contasAtivasAntes: 5, contasRemovidas: 1, percentualContasRemovidas: 20,
      exigeConfirmacaoRemocao: false,
    });
    expect(resultado.confirmacao?.status).toBe(200);
  });

  it("contato citando conta inexistente é recusado nomeando contato e conta", async () => {
    const base = baseFicticia();
    base.contacts.push({
      id: "contato-fantasma", accountId: "conta-fantasma",
      empresaNome: "Conta Fantasma", name: "Contato Fantasma",
      role: "Gerente", buyingRole: "Comprador direto",
    });
    const resultado = await importar(ambiente, base);
    const conf = resultado.conferencia?.corpo.conferencia as unknown as Corpo;
    expect(conf.invalidos).toBeGreaterThanOrEqual(1);
    expect(JSON.stringify(conf.problemas)).toContain("Contato Fantasma");
    expect(JSON.stringify(conf.problemas)).toContain("Conta Fantasma");
    expect(resultado.confirmacao?.status).toBe(422);
    const radar = await ambiente.pedir("/api/radar", { email: "admin@exemplo.test" });
    expect(radar.corpo.carregada).toBe(false);
  });

  it("cada papel recebe só o que pode ver, direto no JSON da API", async () => {
    await importar(ambiente, baseFicticia());
    const caminho = "/api/radar?conta=operadora-ficticia";

    const comercial = await ambiente.pedir(caminho, { email: "comercial@exemplo.test" });
    const selComercial = comercial.corpo.selecionada as Corpo;
    expect(selComercial.contatos).toHaveLength(1);
    expect((selComercial.modalidade as Corpo).estrategiaMargem).toBeTruthy();
    expect(selComercial.buyerContact).toBe("Compradora Fictícia");

    const procurement = await ambiente.pedir(caminho, { email: "procurement@exemplo.test" });
    expect(procurement.status).toBe(403);
    expect(JSON.stringify(procurement.corpo)).not.toContain("Compradora Fictícia");

    for (const email of ["processos@exemplo.test", "estagiaria@exemplo.test"]) {
      const resposta = await ambiente.pedir(caminho, { email });
      const serializado = JSON.stringify(resposta.corpo);
      expect(serializado).not.toContain("Compradora Fictícia");
      expect(serializado).not.toContain("Órfão Fictício");
      expect(serializado).not.toContain("estrategiaMargem");
      expect(serializado).not.toContain("buyerContact");
      expect(resposta.corpo.orfaos).toEqual([]);
    }
  });

  it("compartilhar conta ativa monta o card no servidor; inativa ou inexistente é recusada", async () => {
    await importar(ambiente, baseFicticia());
    const compartilhar = (campos: unknown) =>
      ambiente.pedir("/api/workspace", {
        metodo: "POST", email: "comercial@exemplo.test",
        corpo: {
          chaveEnvio: randomUUID(), canal: "#bd-operadoras", tipo: "card",
          origem: "radar", campos,
        },
      });

    const ativa = await compartilhar({ contaId: "operadora-ficticia" });
    expect(ativa.status).toBe(201);
    expect((ativa.corpo.item as Corpo).titulo).toBe("Conta: Operadora Fictícia");
    expect((ativa.corpo.item as Corpo).texto).toContain("Maior aderência: Frictape");
    expect(JSON.stringify(ativa.corpo)).not.toContain("Compradora Fictícia");

    // Campo vindo da tela não entra: só o identificador da conta.
    const comCampo = await compartilhar({ contaId: "operadora-ficticia", nome: "Outra" });
    expect(comCampo.status).toBe(400);

    const inexistente = await compartilhar({ contaId: "conta-que-nao-existe" });
    expect(inexistente.status).toBe(422);

    await importar(ambiente, baseFicticia({ semContaB: true }));
    const inativa = await compartilhar({ contaId: "estaleiro-ficticio" });
    expect(inativa.status).toBe(422);
    // Card já gravado continua igual depois da conta sair da base.
    const workspace = await ambiente.pedir("/api/workspace?canal=%23bd-operadoras", {
      email: "admin@exemplo.test",
    });
    expect(JSON.stringify(workspace.corpo)).toContain("Conta: Operadora Fictícia");
  });

  it("avaliação de RFQ vem do servidor com aderência da conta ativa", async () => {
    await importar(ambiente, baseFicticia());
    const resposta = await ambiente.pedir("/api/rfq/avaliar", {
      metodo: "POST", email: "processos@exemplo.test",
      corpo: {
        conta: "Operadora Fictícia", titulo: "Rede de helideck",
        texto: "landing net do helideque", exclusiva: false,
      },
    });
    expect(resposta.status).toBe(200);
    expect(resposta.corpo.produtos).toContain("Frictape");
    expect((resposta.corpo.contaBase as Corpo).maiorAderencia).toBe("Frictape");
    expect(JSON.stringify(resposta.corpo)).not.toContain("estrategiaMargem");
  });

  it("parte com campo desconhecido ou e-mail de contato é recusada", async () => {
    const base = baseFicticia();
    const partes = partirBaseRadar(base);
    const inicio = await ambiente.pedir("/api/radar/importar/iniciar", {
      metodo: "POST", email: "admin@exemplo.test",
      corpo: { totalPartes: partes.length },
    });
    const importacaoId = inicio.corpo.importacaoId as string;
    const bloco = JSON.parse(JSON.stringify(partes[0])) as Record<string, Corpo[]>;
    bloco.contatos[0] = { ...bloco.contatos[0], email: "x@exemplo.test" } as never;
    const resposta = await ambiente.pedir("/api/radar/importar/partes", {
      metodo: "POST", email: "admin@exemplo.test",
      corpo: { importacaoId, numero: 0, bloco },
    });
    expect(resposta.status).toBe(400);
  });

  it("1.000 contas fictícias: importar e conferir medindo o tempo local", async () => {
    const contas = Array.from({ length: 1000 }, (_, i) => ({
      id: `conta-ficticia-${i}`,
      name: `Conta Fictícia ${i}`,
      priority: (["A", "B", "C"] as const)[i % 3],
      segment: "Operadoras",
      potential: "FPSO com helideck",
      helideck: "Sim",
      coreFit: "nucleo" as const,
      portal: {
        name: "Portal Fictício", identified: true,
        confidence: "Alta" as const, note: null,
      },
    }));
    const base: SeedData = {
      accounts: contas,
      contacts: contas.map((conta, i) => ({
        id: `contato-ficticio-${i}`,
        accountId: conta.id,
        empresaNome: conta.name,
        name: `Contato Fictício ${i}`,
        role: "Gerente de Suprimentos",
        buyingRole: "Comprador direto (processo de compra)",
      })),
      offers: contas.map((conta) => ({
        accountId: conta.id,
        strongestFit: "Frictape",
        openingOffer: "Rede de helideck",
        crossSell: "Wolf Safety",
        buyerContact: "Comprador Fictício",
        specifierContact: "Especificador Fictício",
        nextListAction: "Confirmar canal de compras",
      })),
      orphanContacts: [],
    };
    const inicio = performance.now();
    const resultado = await importar(ambiente, base);
    const duracaoMs = performance.now() - inicio;
    expect(resultado.confirmacao?.status).toBe(200);
    const conf = resultado.conferencia?.corpo.conferencia as unknown as Corpo;
    expect((conf.totais as Record<string, Corpo>).contas.total).toBe(1000);
    // Tempo local registrado para a PR; CPU real do plano gratuito só
    // aparece na Cloudflare.
    console.log(`importação de 1.000 contas (3.000 itens): ${Math.round(duracaoMs)} ms local`);
    expect(duracaoMs).toBeLessThan(30_000);

    const radar = await ambiente.pedir("/api/radar?q=Conta%20Fict%C3%ADcia%20999", {
      email: "admin@exemplo.test",
    });
    expect(radar.corpo.contas).toHaveLength(1);
  });
});
