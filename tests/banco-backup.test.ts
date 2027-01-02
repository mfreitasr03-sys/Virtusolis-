import { generateKeyPairSync, createSign, randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import worker from "../worker/index";
import { cookieSessaoTeste } from "./sessao-teste";
import {
  exportarBackupCompartilhado,
  lerArquivoBackup,
  partirArquivo,
  prepararRestauracao,
  confirmarRestauracao,
  type ArquivoBackup,
} from "../src/components/backupCompartilhado";

/**
 * Backup compartilhado com D1 local de verdade (SQLite com as mesmas
 * migrations) e tokens fictícios. Nomes e e-mails são fictícios.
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
    "0001_pessoas", "0002_rfqs_pipeline", "0003_workspace", "0004_backup", "0005_radar", "0006_vinculos_autor", "0009_gestao_90_dias", "0011_cotacoes", "0012_cotacoes_mutacao", "0013_auth_propria", "0014_auth_tabelas", "0015_tentativas_auth", "0016_totp", "0017_totp_correcoes",
  ]) {
    banco.exec(readFileSync(`migrations/${migration}.sql`, "utf8"));
  }
  banco.exec(readFileSync("migrations/0018_feed_offshore.sql", "utf8"));
  banco.exec(readFileSync("migrations/0019_limpeza_apagados_teste.sql", "utf8"));
  banco.exec(readFileSync("migrations/0020_inteligencia_offshore.sql", "utf8"));
  banco.prepare(
    "INSERT INTO radar_contas (id, nome, prioridade, ativo, dados, versao, atualizado_em) VALUES (?, ?, 'A', 1, ?, 1, ?)",
  ).run("conta-exemplo", "Conta Exemplo", JSON.stringify({
    id: "conta-exemplo", name: "Conta Exemplo", priority: "A",
    segment: "FPSO", potential: "FPSO", helideck: null, coreFit: "nucleo",
    portal: { name: "Portal Exemplo", identified: true, confidence: "Alta", note: null },
  }), "2026-12-17T12:00:00.000Z");
  banco.prepare(
    "INSERT INTO radar_ofertas (conta_id, ativo, dados, versao, atualizado_em) VALUES (?, 1, ?, 1, ?)",
  ).run("conta-exemplo", JSON.stringify({
    accountId: "conta-exemplo", strongestFit: "Frictape",
    openingOffer: "Frictape", crossSell: "Roxtec",
    buyerContact: "Comprador Exemplo", specifierContact: "Especificador Exemplo",
    nextListAction: "Validar",
  }), "2026-12-17T12:00:00.000Z");
  const controle = { falharBatch: false };
  // O D1 recusa SELECT composto com mais de 5 termos ("too many terms in
  // compound SELECT"); o SQLite puro aceita centenas. Sem impor o mesmo
  // limite aqui, uma consulta que o D1 recusa passaria no teste e só
  // falharia no navegador/CI. Conta os UNION de cada nível de parênteses.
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
        const resultados = [];
        for (const [indice, stmt] of statements.entries()) {
          resultados.push(stmt.executar());
          if (controle.falharBatch && indice === 1) {
            throw new Error("falha simulada no meio do batch");
          }
        }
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

  /** Adaptador para o módulo cliente, como o navegador chamaria. */
  function pedirCliente(email = "admin@exemplo.test") {
    return async (caminho: string, metodo = "GET", corpo?: Record<string, unknown>) => {
      const resposta = await pedir(caminho, { metodo, email, corpo });
      return { status: resposta.status, corpo: resposta.corpo };
    };
  }

  async function prepararEquipe() {
    await pedir("/api/eu", { email: "admin@exemplo.test" });
    for (const [nome, email, papel] of [
      ["Diretora Exemplo", "diretora@exemplo.test", "diretora"],
      ["Comercial Exemplo", "comercial@exemplo.test", "comercial"],
    ] as const) {
      const resposta = await pedir("/api/pessoas", {
        metodo: "POST", email: "admin@exemplo.test",
        corpo: { nome, email, papel },
      });
      expect(resposta.status).toBe(201);
    }
  }

  return { banco, controle, env, pedir, pedirCliente, prepararEquipe };
}

type Ambiente = ReturnType<typeof criarAmbiente>;

function arquivoManual(
  parcial: Partial<ArquivoBackup["dados"]>,
  versao = 2,
): ArquivoBackup {
  return {
    sistema: "virtusolis-ai-hub",
    versao,
    exportadoEm: "2026-12-17T12:00:00.000Z",
    dados: {
      rfqs: [], oportunidades: [], workspace: [], autores: [], vinculos: [],
      gestao90: [], cotacoes: [], cotacoesHistorico: [], feedItens: [], feedSalvos: [], offshore: [], ...parcial,
    } as ArquivoBackup["dados"],
  };
}

const AUTORIA = {
  versao: 1,
  criadoPor: "autor-ausente",
  criadoEm: "2026-12-01T10:00:00.000Z",
  atualizadoPor: "autor-ausente",
  atualizadoEm: "2026-12-01T10:00:00.000Z",
  apagadoPor: null,
  apagadoEm: null,
  restauradoPor: null,
  restauradoEm: null,
};

function mensagemManual(id: string, seq: number, texto = "Mensagem do arquivo") {
  return {
    id, seq, canal: "#geral-virtusolis", tipo: "mensagem", origem: null,
    titulo: "", texto, ...AUTORIA,
  };
}

function cotacaoManual(id: string, extra: Record<string, unknown> = {}) {
  return {
    id, origemTipo: "oportunidade", origemId: "opp-origem", status: "nova",
    conta: "Conta Exemplo", titulo: "Cotação do arquivo", referencia: "",
    produtos: "", itens: "", quantidade: "10 unidades", especificacao: "",
    certificacoes: "", localEntrega: "", prazoRfq: "",
    dataResposta: "2027-02-01", linkAnexos: "", observacoesComercial: "",
    fabricante: "", custo: null, moeda: "", incoterm: "", leadTime: "",
    validadeCotacao: "", observacoesCompras: "", ...AUTORIA, ...extra,
  };
}

function historicoManual(
  id: string,
  cotacaoId: string,
  extra: Record<string, unknown> = {},
) {
  return {
    id, cotacaoId, acao: "criada", deStatus: null, paraStatus: "nova",
    motivo: "", feitoPor: "autor-ausente",
    feitoEm: "2026-12-01T10:00:00.000Z", ...extra,
  };
}

async function restaurarArquivo(ambiente: Ambiente, arquivo: ArquivoBackup) {
  const preparada = await prepararRestauracao(
    arquivo, () => {}, ambiente.pedirCliente(),
  );
  if ("aviso" in preparada) throw new Error(preparada.aviso);
  return preparada;
}

describe("Backup compartilhado no banco", () => {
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

  async function criarDados() {
    const textoGrande = `Wolf Safety iluminação ${"áéíóú <>&\"' ".repeat(8000)}`;
    const rfq = await ambiente.pedir("/api/rfqs", {
      metodo: "POST", email: "comercial@exemplo.test",
      corpo: {
        chaveEnvio: randomUUID(), conta: "PRIO", titulo: "Iluminação área classificada",
        referencia: "7004707427", prazo: "2027-01-04", texto: textoGrande,
        exclusiva: false,
      },
    });
    expect(rfq.status).toBe(201);
    const rfqId = (rfq.corpo.item as Corpo).id as string;
    const editada = await ambiente.pedir(`/api/rfqs/${rfqId}`, {
      metodo: "PATCH", email: "admin@exemplo.test",
      corpo: {
        conta: "PRIO", titulo: "Iluminação área classificada (revisada)",
        referencia: "7004707427", prazo: "2027-01-04", texto: textoGrande,
        exclusiva: false, versao: 1,
      },
    });
    expect(editada.status).toBe(200);

    const oportunidade = await ambiente.pedir("/api/oportunidades", {
      metodo: "POST", email: "comercial@exemplo.test",
      corpo: {
        chaveEnvio: randomUUID(), conta: "MODEC", titulo: "Frictape helideck",
        estagio: "proposta", valorBrl: 123456.78, probabilidade: 0.4,
        exclusivaFrictape: true, proximaAcao: "Enviar proposta", followUpDate: "2027-01-10",
      },
    });
    expect(oportunidade.status).toBe(201);

    for (const texto of ["Primeira mensagem", "Mensagem que será apagada", "Última mensagem"]) {
      const msg = await ambiente.pedir("/api/workspace", {
        metodo: "POST", email: "comercial@exemplo.test",
        corpo: {
          chaveEnvio: randomUUID(), canal: "#geral-virtusolis",
          tipo: "mensagem", texto,
        },
      });
      expect(msg.status).toBe(201);
      if (texto.includes("apagada")) {
        const apagada = await ambiente.pedir(
          `/api/workspace/${(msg.corpo.item as Corpo).id}`,
          { metodo: "DELETE", email: "admin@exemplo.test", corpo: { versao: 1 } },
        );
        expect(apagada.status).toBe(200);
      }
    }
    const card = await ambiente.pedir("/api/workspace", {
      metodo: "POST", email: "admin@exemplo.test",
      corpo: {
        chaveEnvio: randomUUID(), canal: "#bd-operadoras", tipo: "card",
        origem: "radar",
        campos: { contaId: "conta-exemplo" },
      },
    });
    expect(card.status).toBe(201);
    return { textoGrande };
  }

  it("exporta, zera o banco, restaura e compara item por item", async () => {
    const { textoGrande } = await criarDados();
    const exportado = await exportarBackupCompartilhado(ambiente.pedirCliente());
    if (!exportado.ok) throw new Error(exportado.aviso);
    const arquivo = exportado.arquivo;
    expect(arquivo.dados.rfqs).toHaveLength(1);
    expect(arquivo.dados.rfqs[0].texto).toBe(textoGrande);
    expect(arquivo.dados.rfqs[0].versao).toBe(2);
    expect(arquivo.dados.oportunidades).toHaveLength(1);
    expect(arquivo.dados.workspace).toHaveLength(4);
    expect(arquivo.dados.workspace.some((item) => item.apagadoEm)).toBe(true);
    // Sem e-mails, papéis, lista de pessoas nem chave de envio no arquivo.
    const textoArquivo = JSON.stringify(arquivo);
    expect(textoArquivo).not.toContain("@exemplo.test");
    expect(textoArquivo).not.toContain("papel");
    expect(textoArquivo).not.toContain("chave");
    expect(arquivo.dados.autores.map((a) => a.nome).sort()).toEqual([
      "Comercial Exemplo", "admin",
    ]);
    // Exportar não grava nada.
    const staging = ambiente.banco
      .prepare("SELECT COUNT(*) AS total FROM backup_restauracao")
      .get() as { total: number };
    expect(staging.total).toBe(0);

    // Banco zerado: só o administrador nasce de novo, com outro id.
    const novo = criarAmbiente(chave);
    await novo.pedir("/api/eu", { email: "admin@exemplo.test" });
    const preparada = await restaurarArquivo(novo, arquivo);
    expect(preparada.conferencia.invalidos).toBe(0);
    expect(preparada.conferencia.totais.rfqs.novos).toBe(1);
    expect(preparada.conferencia.totais.workspace.novos).toBe(4);
    const confirmada = await confirmarRestauracao(
      preparada.restauracaoId, false, novo.pedirCliente(),
    );
    expect(confirmada.ok).toBe(true);

    const reexportado = await exportarBackupCompartilhado(novo.pedirCliente());
    if (!reexportado.ok) throw new Error(reexportado.aviso);
    const semMarca = (itens: Record<string, unknown>[], conferirMarca = false) =>
      itens.map((item) => {
        if (conferirMarca) {
          expect(item.restauradoPor).toBeTruthy();
          expect(item.restauradoEm).toBeTruthy();
        }
        const resto = { ...item };
        delete resto.restauradoPor;
        delete resto.restauradoEm;
        return resto;
      });
    expect(semMarca(reexportado.arquivo.dados.rfqs, true)).toEqual(
      semMarca(arquivo.dados.rfqs),
    );
    expect(semMarca(reexportado.arquivo.dados.oportunidades, true)).toEqual(
      semMarca(arquivo.dados.oportunidades),
    );
    expect(semMarca(reexportado.arquivo.dados.workspace, true)).toEqual(
      semMarca(arquivo.dados.workspace),
    );
    // Autores originais voltam pelo nome, sem virar pessoa nem acesso.
    const pessoas = await novo.pedir("/api/pessoas", { email: "admin@exemplo.test" });
    expect((pessoas.corpo.pessoas as unknown[])).toHaveLength(1);
    const canal = await novo.pedir(
      "/api/workspace?canal=%23geral-virtusolis",
      { email: "admin@exemplo.test" },
    );
    const itens = canal.corpo.itens as Corpo[];
    expect(itens.map((i) => i.texto)).toEqual(["Última mensagem", "Primeira mensagem"]);
    expect(itens[0].criadoPorNome).toBe("Comercial Exemplo");
    expect(itens[0].restauradoPorNome).toBe("admin");
    expect(itens[0].restauradoEm).toBeTruthy();
    const semCadastro = await novo.pedir("/api/eu", { email: "comercial@exemplo.test" });
    expect(semCadastro.corpo.estado).toBe("sem-identidade");
    // Chave reservada gravada; envio normal não pode usá-la.
    const chaves = novo.banco
      .prepare("SELECT chave_envio FROM workspace_itens")
      .all() as { chave_envio: string }[];
    expect(chaves.every((c) => c.chave_envio.startsWith("backup-restaurado:"))).toBe(true);
    const forjado = await novo.pedir("/api/workspace", {
      metodo: "POST", email: "admin@exemplo.test",
      corpo: {
        chaveEnvio: chaves[0].chave_envio, canal: "#geral-virtusolis",
        tipo: "mensagem", texto: "tentativa",
      },
    });
    expect(forjado.status).toBe(400);
  });


  it("conferência: inválido aparece só como inválido e a soma fecha com o arquivo", async () => {
    const arquivo = arquivoManual({
      oportunidades: [{
        id: "opp-valida", conta: "PRIO", titulo: "Válida", estagio: "proposta",
        valorBrl: null, probabilidade: null, exclusivaFrictape: false,
        proximaAcao: "", followUp: "", ...AUTORIA,
      }, {
        id: "opp-valida", conta: "PRIO", titulo: "Duplicada", estagio: "proposta",
        valorBrl: null, probabilidade: null, exclusivaFrictape: false,
        proximaAcao: "", followUp: "", ...AUTORIA,
      }, {
        id: "opp-invalida", conta: "PRIO", titulo: "Inválida", estagio: "inventado",
        valorBrl: null, probabilidade: null, exclusivaFrictape: false,
        proximaAcao: "", followUp: "", ...AUTORIA,
      }],
      autores: [{ id: "autor-ausente", nome: "Autor Ausente" }],
    });
    const preparada = await restaurarArquivo(ambiente, arquivo);
    const totais = preparada.conferencia.totais.oportunidades;
    expect(totais).toMatchObject({ total: 3, novos: 1, iguais: 0, diferentes: 0, invalidos: 2 });
    expect(totais.novos + totais.iguais + totais.diferentes + totais.invalidos).toBe(totais.total);
  });

  it("autor citado ausente da lista bloqueia dizendo nome, id e quantidade", async () => {
    const arquivo = arquivoManual({
      workspace: [mensagemManual("msg-sem-autor-1", 5), mensagemManual("msg-sem-autor-2", 6)],
      autores: [],
    });
    const preparada = await restaurarArquivo(ambiente, arquivo);
    const conferencia = preparada.conferencia as unknown as Corpo;
    expect(conferencia.autoresAusentes).toEqual([
      expect.objectContaining({ id: "autor-ausente", itens: 2 }),
    ]);
    expect(JSON.stringify(conferencia.problemas)).toContain("autor-ausente");
    expect(JSON.stringify(conferencia.problemas)).toContain("2 item");
    expect(preparada.conferencia.totais.autores).toMatchObject({ total: 0, novos: 0, invalidos: 0 });
    const confirmada = await confirmarRestauracao(
      preparada.restauracaoId, false, ambiente.pedirCliente(),
    );
    expect(confirmada.ok).toBe(false);
    expect(confirmada.aviso).toContain("autor");
  });

  it("vínculo de autor restaurado devolve apagar o próprio e nome atual, sem trocar id", async () => {
    const arquivo = arquivoManual({
      workspace: [
        mensagemManual("msg-do-autor-antigo", 5, "Mensagem do autor antigo"),
        { ...mensagemManual("msg-de-outro-autor", 6, "Mensagem de outro autor"),
          criadoPor: "outro-autor", atualizadoPor: "outro-autor" },
      ],
      autores: [
        { id: "autor-ausente", nome: "Nome Antigo" },
        { id: "outro-autor", nome: "Outro Autor" },
      ],
    });
    const preparada = await restaurarArquivo(ambiente, arquivo);
    expect((await confirmarRestauracao(
      preparada.restauracaoId, false, ambiente.pedirCliente(),
    )).ok).toBe(true);

    const pessoas = await ambiente.pedir("/api/pessoas", { email: "admin@exemplo.test" });
    const lista = pessoas.corpo.pessoas as Corpo[];
    const comercial = lista.find((p) => p.email === "comercial@exemplo.test")!;
    const diretora = lista.find((p) => p.email === "diretora@exemplo.test")!;
    expect((pessoas.corpo.autoresBackup as Corpo[]).map((a) => a.id).sort())
      .toEqual(["autor-ausente", "outro-autor"]);

    // Outro papel não vincula nem desfaz, direto na API.
    for (const metodo of ["POST", "DELETE"] as const) {
      const negado = await ambiente.pedir(
        metodo === "POST" ? "/api/pessoas/vinculos" : "/api/pessoas/vinculos/autor-ausente",
        { metodo, email: "diretora@exemplo.test",
          corpo: metodo === "POST" ? { autorId: "autor-ausente", pessoaId: comercial.id } : {} },
      );
      expect(negado.status).toBe(403);
    }
    // Autor que já é pessoa cadastrada não vincula.
    ambiente.banco.prepare("INSERT INTO autores_backup (id, nome) VALUES (?, ?)")
      .run(diretora.id, "Diretora Exemplo");
    const ativa = await ambiente.pedir("/api/pessoas/vinculos", {
      metodo: "POST", email: "admin@exemplo.test",
      corpo: { autorId: diretora.id, pessoaId: comercial.id },
    });
    expect(ativa.status).toBe(422);

    const vinculado = await ambiente.pedir("/api/pessoas/vinculos", {
      metodo: "POST", email: "admin@exemplo.test",
      corpo: { autorId: "autor-ausente", pessoaId: comercial.id },
    });
    expect(vinculado.status).toBe(201);
    const segundaPessoa = await ambiente.pedir("/api/pessoas/vinculos", {
      metodo: "POST", email: "admin@exemplo.test",
      corpo: { autorId: "autor-ausente", pessoaId: diretora.id },
    });
    expect(segundaPessoa.status).toBe(409);

    const canal = await ambiente.pedir(
      "/api/workspace?canal=%23geral-virtusolis", { email: "comercial@exemplo.test" },
    );
    const minha = (canal.corpo.itens as Corpo[])
      .find((i) => i.id === "msg-do-autor-antigo")!;
    expect(minha.criadoPorId).toBe("autor-ausente");
    expect(minha.criadoPorNome).toBe("Comercial Exemplo");
    expect(canal.corpo.autoresVinculados).toContain("autor-ausente");

    // Vinculada não apaga item de outro autor.
    const outro = await ambiente.pedir("/api/workspace/msg-de-outro-autor", {
      metodo: "DELETE", email: "comercial@exemplo.test", corpo: { versao: 1 },
    });
    expect(outro.status).toBe(403);

    // Desfazer perde o apagar o próprio; vincular de novo devolve.
    const desfeito = await ambiente.pedir("/api/pessoas/vinculos/autor-ausente", {
      metodo: "DELETE", email: "admin@exemplo.test", corpo: {},
    });
    expect(desfeito.status).toBe(200);
    const semVinculo = await ambiente.pedir("/api/workspace/msg-do-autor-antigo", {
      metodo: "DELETE", email: "comercial@exemplo.test", corpo: { versao: 1 },
    });
    expect(semVinculo.status).toBe(403);
    expect((await ambiente.pedir("/api/pessoas/vinculos", {
      metodo: "POST", email: "admin@exemplo.test",
      corpo: { autorId: "autor-ausente", pessoaId: comercial.id },
    })).status).toBe(201);
    const apagada = await ambiente.pedir("/api/workspace/msg-do-autor-antigo", {
      metodo: "DELETE", email: "comercial@exemplo.test", corpo: { versao: 1 },
    });
    expect(apagada.status).toBe(200);

    // Backup exporta o vínculo sem e-mail e restaura em outro banco.
    const exportado = await exportarBackupCompartilhado(ambiente.pedirCliente());
    if (!exportado.ok) throw new Error(exportado.aviso);
    expect(exportado.arquivo.dados.vinculos).toEqual([
      expect.objectContaining({ autorId: "autor-ausente", pessoaId: comercial.id }),
    ]);
    expect(JSON.stringify(exportado.arquivo.dados.vinculos)).not.toContain("@exemplo.test");
    const novo = criarAmbiente(chave);
    await novo.pedir("/api/eu", { email: "admin@exemplo.test" });
    novo.banco.prepare(
      `INSERT INTO pessoas (id, email, nome, papel, ativo, criado_em, atualizado_em)
       VALUES (?, 'comercial@exemplo.test', 'Comercial Exemplo', 'comercial', 1, ?, ?)`,
    ).run(comercial.id, "2026-12-18T10:00:00.000Z", "2026-12-18T10:00:00.000Z");
    const preparadaNova = await restaurarArquivo(novo, exportado.arquivo);
    expect(preparadaNova.conferencia.invalidos).toBe(0);
    expect(preparadaNova.conferencia.totais.vinculos.novos).toBe(1);
    expect((await confirmarRestauracao(
      preparadaNova.restauracaoId, false, novo.pedirCliente(),
    )).ok).toBe(true);
    const canalNovo = await novo.pedir(
      "/api/workspace?canal=%23geral-virtusolis", { email: "comercial@exemplo.test" },
    );
    expect(canalNovo.corpo.autoresVinculados).toContain("autor-ausente");
  });

  it("só administrador exporta e restaura, direto na API", async () => {
    for (const email of ["diretora@exemplo.test", "comercial@exemplo.test"]) {
      expect((await ambiente.pedir("/api/backup/marca", { email })).status).toBe(403);
      expect((await ambiente.pedir("/api/backup/exportar?tipo=rfqs", { email })).status).toBe(403);
      expect((await ambiente.pedir("/api/backup/restaurar/iniciar", {
        metodo: "POST", email, corpo: { versao: 2, totalPartes: 1 },
      })).status).toBe(403);
    }
  });

  it("arquivo antigo e versão desconhecida são recusados com aviso claro", async () => {
    const antigo = lerArquivoBackup(JSON.stringify({
      sistema: "virtusolis-ai-hub", versao: 1, dados: { "workspace-messages": [] },
    }));
    expect("aviso" in antigo && antigo.aviso).toContain("arquivo antigo do navegador");
    const desconhecida = lerArquivoBackup(JSON.stringify({
      sistema: "virtusolis-ai-hub", versao: 99, dados: {},
    }));
    expect("aviso" in desconhecida && desconhecida.aviso).toContain("desconhecida");
    const viaApi = await ambiente.pedir("/api/backup/restaurar/iniciar", {
      metodo: "POST", email: "admin@exemplo.test",
      corpo: { versao: 1, totalPartes: 1 },
    });
    expect(viaApi.status).toBe(400);
    expect(String(viaApi.corpo.erro)).toContain("arquivo antigo do navegador");
  });

  it("seq ocupado entra no fim e é contado; seq gigante bloqueia tudo", async () => {
    const existente = await ambiente.pedir("/api/workspace", {
      metodo: "POST", email: "admin@exemplo.test",
      corpo: {
        chaveEnvio: randomUUID(), canal: "#geral-virtusolis",
        tipo: "mensagem", texto: "Já estava aqui",
      },
    });
    const seqExistente = (existente.corpo.item as Corpo).seq as number;
    const arquivo = arquivoManual({
      workspace: [mensagemManual("msg-arquivo", seqExistente)],
      autores: [{ id: "autor-ausente", nome: "Autor Ausente" }],
    });
    const preparada = await restaurarArquivo(ambiente, arquivo);
    expect(preparada.conferencia.seqRemanejados).toBe(1);
    const confirmada = await confirmarRestauracao(
      preparada.restauracaoId, false, ambiente.pedirCliente(),
    );
    expect(confirmada.ok).toBe(true);
    expect(confirmada.aviso).toContain("fim do canal");
    const canal = await ambiente.pedir(
      "/api/workspace?canal=%23geral-virtusolis", { email: "admin@exemplo.test" },
    );
    expect((canal.corpo.itens as Corpo[]).map((i) => i.texto)).toEqual([
      "Mensagem do arquivo", "Já estava aqui",
    ]);

    const gigante = arquivoManual({
      workspace: [mensagemManual("msg-gigante", 999_999_999)],
      autores: [{ id: "autor-ausente", nome: "Autor Ausente" }],
    });
    const preparadaGigante = await restaurarArquivo(ambiente, gigante);
    expect(preparadaGigante.conferencia.invalidos).toBe(1);
    const confirmadaGigante = await confirmarRestauracao(
      preparadaGigante.restauracaoId, false, ambiente.pedirCliente(),
    );
    expect(confirmadaGigante.ok).toBe(false);
    const total = ambiente.banco
      .prepare("SELECT COUNT(*) AS total FROM workspace_itens WHERE id = 'msg-gigante'")
      .get() as { total: number };
    expect(total.total).toBe(0);
  });

  it("regra de negócio diferente não bloqueia e mantém o valor do arquivo", async () => {
    const arquivo = arquivoManual({
      rfqs: [{
        id: "rfq-exclusiva", conta: "MODEC", titulo: "Frictape helideck",
        referencia: "", prazo: "", texto: "revestimento frictape do helideck",
        exclusiva: true, produtos: ["Frictape"], ...AUTORIA,
      }],
      workspace: [{
        id: "card-margem", seq: 10, canal: "#comex-importacao", tipo: "card",
        origem: "translator", titulo: "Minuta fábrica: Wolf Safety",
        texto: "Please quote. Margem de 30% já incluída.", ...AUTORIA,
      }],
      autores: [{ id: "autor-ausente", nome: "Autor Ausente" }],
    });
    const preparada = await restaurarArquivo(ambiente, arquivo);
    expect(preparada.conferencia.invalidos).toBe(0);
    expect(preparada.conferencia.totais.rfqs.regraDiferente).toBe(1);
    expect(preparada.conferencia.totais.workspace.regraDiferente).toBe(1);
    const confirmada = await confirmarRestauracao(
      preparada.restauracaoId, false, ambiente.pedirCliente(),
    );
    expect(confirmada.ok).toBe(true);
    const rfq = ambiente.banco
      .prepare("SELECT exclusiva, produtos FROM rfqs WHERE id = 'rfq-exclusiva'")
      .get() as { exclusiva: number; produtos: string };
    expect(rfq.exclusiva).toBe(1);
    expect(JSON.parse(rfq.produtos)).toEqual(["Frictape"]);
  });

  it("formato inválido bloqueia tudo: campo desconhecido, estágio, data e id repetido", async () => {
    const arquivo = arquivoManual({
      oportunidades: [{
        id: "opp-1", conta: "PRIO", titulo: "Oportunidade", estagio: "inventado",
        valorBrl: null, probabilidade: null, exclusivaFrictape: false,
        proximaAcao: "", followUp: "", ...AUTORIA,
      }, {
        id: "opp-1", conta: "PRIO", titulo: "Repetida", estagio: "proposta",
        valorBrl: null, probabilidade: null, exclusivaFrictape: false,
        proximaAcao: "", followUp: "", campoExtra: "x", ...AUTORIA,
        criadoEm: "não é data",
      }],
      autores: [{ id: "autor-ausente", nome: "Autor Ausente" }],
    });
    const preparada = await restaurarArquivo(ambiente, arquivo);
    expect(preparada.conferencia.invalidos).toBeGreaterThanOrEqual(2);
    const confirmada = await confirmarRestauracao(
      preparada.restauracaoId, false, ambiente.pedirCliente(),
    );
    expect(confirmada.ok).toBe(false);
    const total = ambiente.banco
      .prepare("SELECT COUNT(*) AS total FROM oportunidades")
      .get() as { total: number };
    expect(total.total).toBe(0);
  });

  it("existente diferente é contado e não alterado; restaurar duas vezes não duplica", async () => {
    const arquivo = arquivoManual({
      workspace: [mensagemManual("msg-1", 5)],
      autores: [{ id: "autor-ausente", nome: "Autor Ausente" }],
    });
    const primeira = await restaurarArquivo(ambiente, arquivo);
    expect((await confirmarRestauracao(
      primeira.restauracaoId, false, ambiente.pedirCliente(),
    )).ok).toBe(true);
    // Repetir a confirmação após perder a resposta.
    const repetida = await ambiente.pedir("/api/backup/restaurar/confirmar", {
      metodo: "POST", email: "admin@exemplo.test",
      corpo: { restauracaoId: primeira.restauracaoId },
    });
    expect(repetida.status).toBe(200);
    expect(repetida.corpo.jaConcluida).toBe(true);

    const alterado = arquivoManual({
      workspace: [mensagemManual("msg-1", 5, "Texto mudado à mão")],
      autores: [{ id: "autor-ausente", nome: "Autor Ausente" }],
    });
    const segunda = await restaurarArquivo(ambiente, alterado);
    expect(segunda.conferencia.totais.workspace.diferentes).toBe(1);
    expect(segunda.conferencia.totais.workspace.novos).toBe(0);
    expect((await confirmarRestauracao(
      segunda.restauracaoId, false, ambiente.pedirCliente(),
    )).ok).toBe(true);
    const linha = ambiente.banco
      .prepare("SELECT texto FROM workspace_itens WHERE id = 'msg-1'")
      .get() as { texto: string };
    expect(linha.texto).toBe("Mensagem do arquivo");

    const terceira = await restaurarArquivo(ambiente, arquivo);
    expect(terceira.conferencia.totais.workspace.iguais).toBe(1);
    expect((await confirmarRestauracao(
      terceira.restauracaoId, false, ambiente.pedirCliente(),
    )).ok).toBe(true);
    const total = ambiente.banco
      .prepare("SELECT COUNT(*) AS total FROM workspace_itens")
      .get() as { total: number };
    expect(total.total).toBe(1);
  });

  it("duas restaurações ao mesmo tempo: começar outra descarta a anterior", async () => {
    const arquivo = arquivoManual({
      workspace: [mensagemManual("msg-1", 5)],
      autores: [{ id: "autor-ausente", nome: "Autor Ausente" }],
    });
    const partes = partirArquivo(arquivo);
    const iniciar = () => ambiente.pedir("/api/backup/restaurar/iniciar", {
      metodo: "POST", email: "admin@exemplo.test",
      corpo: { versao: 2, totalPartes: partes.length },
    });
    const a = await iniciar();
    const b = await iniciar();
    const parteA = await ambiente.pedir("/api/backup/restaurar/partes", {
      metodo: "POST", email: "admin@exemplo.test",
      corpo: { restauracaoId: a.corpo.restauracaoId, numero: 0, bloco: partes[0] },
    });
    expect(parteA.status).toBe(409);
    const parteB = await ambiente.pedir("/api/backup/restaurar/partes", {
      metodo: "POST", email: "admin@exemplo.test",
      corpo: { restauracaoId: b.corpo.restauracaoId, numero: 0, bloco: partes[0] },
    });
    expect(parteB.status).toBe(200);
  });

  it("restauração é ligada a quem começou: outro administrador não continua", async () => {
    await ambiente.pedir("/api/pessoas", {
      metodo: "POST", email: "admin@exemplo.test",
      corpo: { nome: "Admin Dois", email: "admin2@exemplo.test", papel: "administrador" },
    });
    const arquivo = arquivoManual({
      workspace: [mensagemManual("msg-1", 5)],
      autores: [{ id: "autor-ausente", nome: "Autor Ausente" }],
    });
    const preparada = await restaurarArquivo(ambiente, arquivo);
    const confirmar = await ambiente.pedir("/api/backup/restaurar/confirmar", {
      metodo: "POST", email: "admin2@exemplo.test",
      corpo: { restauracaoId: preparada.restauracaoId },
    });
    expect(confirmar.status).toBe(409);
    expect((await confirmarRestauracao(
      preparada.restauracaoId, false, ambiente.pedirCliente(),
    )).ok).toBe(true);
  });

  it("cancelar no meio limpa a área temporária e não grava nada", async () => {
    const arquivo = arquivoManual({
      workspace: [mensagemManual("msg-1", 5)],
      autores: [{ id: "autor-ausente", nome: "Autor Ausente" }],
    });
    const preparada = await restaurarArquivo(ambiente, arquivo);
    const cancelada = await ambiente.pedir("/api/backup/restaurar/cancelar", {
      metodo: "POST", email: "admin@exemplo.test",
      corpo: { restauracaoId: preparada.restauracaoId },
    });
    expect(cancelada.status).toBe(200);
    const confirmar = await ambiente.pedir("/api/backup/restaurar/confirmar", {
      metodo: "POST", email: "admin@exemplo.test",
      corpo: { restauracaoId: preparada.restauracaoId },
    });
    expect(confirmar.status).toBe(409);
    const partes = ambiente.banco
      .prepare("SELECT COUNT(*) AS total FROM backup_partes")
      .get() as { total: number };
    expect(partes.total).toBe(0);
    const itens = ambiente.banco
      .prepare("SELECT COUNT(*) AS total FROM workspace_itens")
      .get() as { total: number };
    expect(itens.total).toBe(0);
  });

  it("banco mudado entre conferência e confirmação pede nova conferência", async () => {
    const arquivo = arquivoManual({
      workspace: [mensagemManual("msg-1", 5)],
      autores: [{ id: "autor-ausente", nome: "Autor Ausente" }],
    });
    const preparada = await restaurarArquivo(ambiente, arquivo);
    await ambiente.pedir("/api/workspace", {
      metodo: "POST", email: "comercial@exemplo.test",
      corpo: {
        chaveEnvio: randomUUID(), canal: "#geral-virtusolis",
        tipo: "mensagem", texto: "Chegou no meio",
      },
    });
    const confirmada = await confirmarRestauracao(
      preparada.restauracaoId, false, ambiente.pedirCliente(),
    );
    expect(confirmada.ok).toBe(false);
    expect(confirmada.aviso).toContain("banco mudou");
    const reconferida = await ambiente.pedir("/api/backup/restaurar/conferir", {
      metodo: "POST", email: "admin@exemplo.test",
      corpo: { restauracaoId: preparada.restauracaoId },
    });
    expect(reconferida.status).toBe(200);
    expect((await confirmarRestauracao(
      preparada.restauracaoId, false, ambiente.pedirCliente(),
    )).ok).toBe(true);
  });

  it("falha no meio da confirmação não grava nada e repetir funciona", async () => {
    const arquivo = arquivoManual({
      workspace: [mensagemManual("msg-1", 5), mensagemManual("msg-2", 6)],
      autores: [{ id: "autor-ausente", nome: "Autor Ausente" }],
    });
    const preparada = await restaurarArquivo(ambiente, arquivo);
    ambiente.controle.falharBatch = true;
    const falhou = await ambiente.pedir("/api/backup/restaurar/confirmar", {
      metodo: "POST", email: "admin@exemplo.test",
      corpo: { restauracaoId: preparada.restauracaoId },
    });
    expect(falhou.status).toBe(500);
    const total = ambiente.banco
      .prepare("SELECT COUNT(*) AS total FROM workspace_itens")
      .get() as { total: number };
    expect(total.total).toBe(0);
    ambiente.controle.falharBatch = false;
    expect((await confirmarRestauracao(
      preparada.restauracaoId, false, ambiente.pedirCliente(),
    )).ok).toBe(true);
  });

  it("depois de restaurar: enviar, apagar e carregar anteriores funcionam", async () => {
    const mensagens = Array.from({ length: 60 }, (_, i) =>
      mensagemManual(`msg-${i + 1}`, i + 1, `Mensagem ${i + 1}`));
    const arquivo = arquivoManual({
      workspace: mensagens,
      autores: [{ id: "autor-ausente", nome: "Autor Ausente" }],
    });
    const preparada = await restaurarArquivo(ambiente, arquivo);
    expect((await confirmarRestauracao(
      preparada.restauracaoId, false, ambiente.pedirCliente(),
    )).ok).toBe(true);

    const primeira = await ambiente.pedir(
      "/api/workspace?canal=%23geral-virtusolis", { email: "admin@exemplo.test" },
    );
    expect((primeira.corpo.itens as unknown[])).toHaveLength(50);
    expect(primeira.corpo.temMais).toBe(true);
    const anteriores = await ambiente.pedir(
      `/api/workspace?canal=%23geral-virtusolis&antes=${primeira.corpo.proximoCursor}`,
      { email: "admin@exemplo.test" },
    );
    expect((anteriores.corpo.itens as Corpo[]).map((i) => i.texto)).toContain("Mensagem 1");

    const nova = await ambiente.pedir("/api/workspace", {
      metodo: "POST", email: "comercial@exemplo.test",
      corpo: {
        chaveEnvio: randomUUID(), canal: "#geral-virtusolis",
        tipo: "mensagem", texto: "Depois da restauração",
      },
    });
    expect(nova.status).toBe(201);
    expect((nova.corpo.item as Corpo).seq).toBe(61);
    const apagada = await ambiente.pedir("/api/workspace/msg-60", {
      metodo: "DELETE", email: "admin@exemplo.test", corpo: { versao: 1 },
    });
    expect(apagada.status).toBe(200);
  });

  it("exportação refaz quando o banco muda e desiste após três tentativas", async () => {
    let marca = 0;
    const pedir = async (caminho: string) => {
      if (caminho === "/api/backup/marca") {
        marca += 1;
        return { status: 200, corpo: { marca: { rfqs: [marca, marca] } } as unknown as Corpo };
      }
      return { status: 200, corpo: { itens: [], proximoCursor: null } as unknown as Corpo };
    };
    const resultado = await exportarBackupCompartilhado(pedir as never);
    expect(resultado.ok).toBe(false);
    if (!resultado.ok) expect(resultado.aviso).toContain("sistema está em uso");
  });

  it("estimativa acima de 60 mil linhas exige confirmação extra", async () => {
    const mensagens = Array.from({ length: 16_000 }, (_, i) =>
      mensagemManual(`msg-${i + 1}`, i + 1, `M${i + 1}`));
    const arquivo = arquivoManual({
      workspace: mensagens,
      autores: [{ id: "autor-ausente", nome: "Autor Ausente" }],
    });
    const preparada = await restaurarArquivo(ambiente, arquivo);
    expect(preparada.conferencia.estimativaLinhasGravadas).toBeGreaterThan(60_000);
    expect(preparada.conferencia.exigeConfirmacaoExtra).toBe(true);
    const semExtra = await confirmarRestauracao(
      preparada.restauracaoId, false, ambiente.pedirCliente(),
    );
    expect(semExtra.ok).toBe(false);
    expect(semExtra.aviso).toContain("00:00 UTC");
    const comExtra = await confirmarRestauracao(
      preparada.restauracaoId, true, ambiente.pedirCliente(),
    );
    expect(comExtra.ok).toBe(true);
  }, 60_000);

  it("volume proposto: 500 RFQs, 2.000 Pipeline, 10.000 Workspace", async () => {
    const inserir = ambiente.banco.prepare(
      `INSERT INTO pessoas (id, email, nome, papel, ativo, criado_em, atualizado_em)
       VALUES ('autor-volume', 'volume@exemplo.test', 'Autor Volume', 'comercial', 1,
               '2026-12-01T00:00:00.000Z', '2026-12-01T00:00:00.000Z')`,
    );
    inserir.run();
    const textoRfq = "Wolf Safety iluminação área classificada. ".repeat(50);
    ambiente.banco.exec("BEGIN");
    const stmtRfq = ambiente.banco.prepare(
      `INSERT INTO rfqs (id, chave_envio, conta, titulo, referencia, prazo, texto,
         exclusiva, produtos, versao, criado_por, criado_em, atualizado_por, atualizado_em)
       VALUES (?, ?, 'PRIO', ?, 'REF', '2027-01-04', ?, 0, '["Wolf Safety"]', 1,
               'autor-volume', '2026-12-01T00:00:00.000Z', 'autor-volume',
               '2026-12-01T00:00:00.000Z')`,
    );
    for (let i = 1; i <= 500; i++) stmtRfq.run(`rfq-${i}`, `chave-rfq-${i}`, `RFQ ${i}`, textoRfq);
    const stmtOpp = ambiente.banco.prepare(
      `INSERT INTO oportunidades (id, chave_envio, conta, titulo, estagio, valor_brl,
         probabilidade, exclusiva_frictape, proxima_acao, follow_up, versao,
         criado_por, criado_em, atualizado_por, atualizado_em)
       VALUES (?, ?, 'MODEC', ?, 'proposta', 1000, 0.5, 0, 'Acompanhar', '', 1,
               'autor-volume', '2026-12-01T00:00:00.000Z', 'autor-volume',
               '2026-12-01T00:00:00.000Z')`,
    );
    for (let i = 1; i <= 2_000; i++) stmtOpp.run(`opp-${i}`, `chave-opp-${i}`, `Oportunidade ${i}`);
    const stmtWs = ambiente.banco.prepare(
      `INSERT INTO workspace_itens (id, chave_envio, canal, tipo, origem, titulo, texto,
         versao, criado_por, criado_em, atualizado_por, atualizado_em)
       VALUES (?, ?, '#geral-virtusolis', 'mensagem', NULL, '', ?, 1,
               'autor-volume', '2026-12-01T00:00:00.000Z', 'autor-volume',
               '2026-12-01T00:00:00.000Z')`,
    );
    for (let i = 1; i <= 10_000; i++) stmtWs.run(`msg-${i}`, `chave-msg-${i}`, `Mensagem ${i}`);
    ambiente.banco.exec("COMMIT");

    const inicioExportacao = Date.now();
    const exportado = await exportarBackupCompartilhado(ambiente.pedirCliente());
    if (!exportado.ok) throw new Error(exportado.aviso);
    const tempoExportacao = Date.now() - inicioExportacao;
    const tamanhoArquivo = new TextEncoder()
      .encode(JSON.stringify(exportado.arquivo, null, 2)).length;
    expect(exportado.arquivo.dados.rfqs).toHaveLength(500);
    expect(exportado.arquivo.dados.oportunidades).toHaveLength(2_000);
    expect(exportado.arquivo.dados.workspace).toHaveLength(10_000);

    const novo = criarAmbiente(chave);
    await novo.pedir("/api/eu", { email: "admin@exemplo.test" });
    const inicioRestauracao = Date.now();
    const preparada = await restaurarArquivo(novo, exportado.arquivo);
    expect(preparada.conferencia.invalidos).toBe(0);
    const confirmacao = await novo.pedir("/api/backup/restaurar/confirmar", {
      metodo: "POST", email: "admin@exemplo.test",
      corpo: { restauracaoId: preparada.restauracaoId },
    });
    const tempoRestauracao = Date.now() - inicioRestauracao;
    expect(confirmacao.status).toBe(200);
    const totais = novo.banco.prepare(
      `SELECT (SELECT COUNT(*) FROM rfqs) AS rfqs,
              (SELECT COUNT(*) FROM oportunidades) AS oportunidades,
              (SELECT COUNT(*) FROM workspace_itens) AS workspace`,
    ).get() as Record<string, number>;
    expect(totais).toEqual({ rfqs: 500, oportunidades: 2_000, workspace: 10_000 });
    console.info(
      `volume backup: arquivo=${tamanhoArquivo} bytes ` +
      `exportacao=${tempoExportacao}ms restauracao=${tempoRestauracao}ms ` +
      `estimativaLinhas=${preparada.conferencia.estimativaLinhasGravadas} ` +
      `linhasGravadasLocal=${confirmacao.corpo.linhasGravadas}`,
    );
  }, 120_000);

  it("backup v5 leva cotações e histórico, restaura sem sobrescrever e marca a chave", async () => {
    const oportunidade = await ambiente.pedir("/api/oportunidades", {
      metodo: "POST", email: "comercial@exemplo.test",
      corpo: {
        chaveEnvio: randomUUID(), conta: "Conta Exemplo",
        titulo: "Oportunidade para cotação", estagio: "proposta",
        valorBrl: null, probabilidade: null, exclusivaFrictape: false,
        proximaAcao: "", followUpDate: "",
      },
    });
    expect(oportunidade.status).toBe(201);
    const origemId = (oportunidade.corpo.item as Corpo).id as string;
    const criada = await ambiente.pedir("/api/cotacoes", {
      metodo: "POST", email: "comercial@exemplo.test",
      corpo: {
        chaveEnvio: randomUUID(), origemTipo: "oportunidade", origemId,
        quantidade: "10 unidades", dataResposta: "2027-02-01",
      },
    });
    expect(criada.status).toBe(201);
    const cotacaoId = (criada.corpo.item as Corpo).id as string;
    // Diretora só aparece no histórico: o autor citado também é exportado.
    const solicitada = await ambiente.pedir(`/api/cotacoes/${cotacaoId}`, {
      metodo: "PATCH", email: "diretora@exemplo.test",
      corpo: { versao: 1, status: "solicitada" },
    });
    expect(solicitada.status).toBe(200);
    const emCotacao = await ambiente.pedir(`/api/cotacoes/${cotacaoId}`, {
      metodo: "PATCH", email: "admin@exemplo.test",
      corpo: { versao: 2, status: "em-cotacao" },
    });
    expect(emCotacao.status).toBe(200);
    const cotada = await ambiente.pedir(`/api/cotacoes/${cotacaoId}`, {
      metodo: "PATCH", email: "admin@exemplo.test",
      corpo: {
        versao: 3, fabricante: "Fabricante Exemplo", custo: 1250.5,
        moeda: "USD", incoterm: "FOB", leadTime: "45 dias",
        validadeCotacao: "2027-03-01", status: "cotada",
      },
    });
    expect(cotada.status).toBe(200);
    // Cotação apagada também entra no arquivo.
    const outra = await ambiente.pedir("/api/cotacoes", {
      metodo: "POST", email: "comercial@exemplo.test",
      corpo: { chaveEnvio: randomUUID(), origemTipo: "oportunidade", origemId },
    });
    const outraId = (outra.corpo.item as Corpo).id as string;
    expect((await ambiente.pedir(`/api/cotacoes/${outraId}`, {
      metodo: "DELETE", email: "admin@exemplo.test", corpo: { versao: 1 },
    })).status).toBe(200);

    const marca = await ambiente.pedir("/api/backup/marca", {
      email: "admin@exemplo.test",
    });
    expect((marca.corpo.marca as Corpo).cotacoes).toEqual([2, 6]);
    expect((marca.corpo.marca as Corpo).cotacoesHistorico).toEqual([6, 0]);

    const exportado = await exportarBackupCompartilhado(ambiente.pedirCliente());
    if (!exportado.ok) throw new Error(exportado.aviso);
    const arquivo = exportado.arquivo;
    expect(arquivo.versao).toBe(6);
    expect(arquivo.dados.cotacoes).toHaveLength(2);
    expect(arquivo.dados.cotacoesHistorico).toHaveLength(6);
    expect(arquivo.dados.cotacoes.find((c) => c.id === cotacaoId)).toMatchObject({
      status: "cotada", custo: 1250.5, moeda: "USD", origemId,
    });
    expect(arquivo.dados.cotacoes.some((c) => c.apagadoEm)).toBe(true);
    expect(JSON.stringify(arquivo)).not.toContain("chaveEnvio");
    expect(JSON.stringify(arquivo)).not.toContain("chave_envio");
    expect(arquivo.dados.autores.map((a) => a.nome)).toContain("Diretora Exemplo");

    const novo = criarAmbiente(chave);
    await novo.pedir("/api/eu", { email: "admin@exemplo.test" });
    const preparada = await restaurarArquivo(novo, arquivo);
    expect(preparada.conferencia.invalidos).toBe(0);
    expect(preparada.conferencia.totais.cotacoes).toMatchObject({
      total: 2, novos: 2, iguais: 0, diferentes: 0, invalidos: 0,
    });
    expect(preparada.conferencia.totais.cotacoesHistorico).toMatchObject({
      total: 6, novos: 6, iguais: 0, diferentes: 0, invalidos: 0,
    });
    expect((await confirmarRestauracao(
      preparada.restauracaoId, false, novo.pedirCliente(),
    )).ok).toBe(true);

    const chaves = novo.banco
      .prepare("SELECT chave_envio FROM cotacoes ORDER BY id")
      .all() as { chave_envio: string }[];
    expect(chaves).toHaveLength(2);
    expect(chaves.every((c) => c.chave_envio.startsWith("backup-restaurado:cotacoes:")))
      .toBe(true);
    const detalhe = await novo.pedir(`/api/cotacoes/${cotacaoId}`, {
      email: "admin@exemplo.test",
    });
    expect(detalhe.status).toBe(200);
    expect((detalhe.corpo.item as Corpo).status).toBe("cotada");
    expect((detalhe.corpo.item as Corpo).restauradoPorNome).toBe("admin");
    const historico = detalhe.corpo.historico as Corpo[];
    expect(historico.map((h) => h.acao)).toEqual([
      "criada", "status:nova->solicitada", "status:solicitada->em-cotacao",
      "status:em-cotacao->cotada",
    ]);
    expect(historico[1].feitoPorNome).toBe("Diretora Exemplo");

    const reexportado = await exportarBackupCompartilhado(novo.pedirCliente());
    if (!reexportado.ok) throw new Error(reexportado.aviso);
    const semMarca = (itens: Record<string, unknown>[]) =>
      itens.map((item) => {
        const resto = { ...item };
        delete resto.restauradoPor;
        delete resto.restauradoEm;
        return resto;
      });
    expect(semMarca(reexportado.arquivo.dados.cotacoes)).toEqual(
      semMarca(arquivo.dados.cotacoes),
    );
    const porId = (itens: Record<string, unknown>[]) =>
      [...itens].sort((a, b) => String(a.id).localeCompare(String(b.id)));
    expect(porId(reexportado.arquivo.dados.cotacoesHistorico)).toEqual(
      porId(arquivo.dados.cotacoesHistorico),
    );

    // Restaurar de novo: tudo igual, nada duplica.
    const deNovo = await restaurarArquivo(novo, arquivo);
    expect(deNovo.conferencia.totais.cotacoes.iguais).toBe(2);
    expect(deNovo.conferencia.totais.cotacoesHistorico.iguais).toBe(6);
    expect((await confirmarRestauracao(
      deNovo.restauracaoId, false, novo.pedirCliente(),
    )).ok).toBe(true);
    const total = novo.banco
      .prepare("SELECT COUNT(*) AS total FROM cotacoes_historico")
      .get() as { total: number };
    expect(total.total).toBe(6);

    // Existente diferente é contado e não alterado.
    const alterado = structuredClone(arquivo);
    alterado.dados.cotacoes[0].titulo = "Título mudado à mão";
    alterado.dados.cotacoesHistorico[0].motivo = "Motivo mudado à mão";
    const diferente = await restaurarArquivo(novo, alterado);
    expect(diferente.conferencia.totais.cotacoes.diferentes).toBe(1);
    expect(diferente.conferencia.totais.cotacoesHistorico.diferentes).toBe(1);
    expect((await confirmarRestauracao(
      diferente.restauracaoId, false, novo.pedirCliente(),
    )).ok).toBe(true);
    const titulos = novo.banco
      .prepare("SELECT titulo FROM cotacoes")
      .all() as { titulo: string }[];
    expect(titulos.map((t) => t.titulo)).not.toContain("Título mudado à mão");
  });

  it("v2 e v3 sem cotações restauram; v2/v3 com cotações são recusados", async () => {
    for (const versao of [2, 3]) {
      const lido = lerArquivoBackup(JSON.stringify({
        sistema: "virtusolis-ai-hub", versao, exportadoEm: "", dados: {},
      }));
      expect(lido).toMatchObject({ versao });
      const arquivo = arquivoManual({
        workspace: [mensagemManual(`msg-v${versao}`, 50 + versao)],
        autores: [{ id: "autor-ausente", nome: "Autor Ausente" }],
      }, versao);
      const preparada = await restaurarArquivo(ambiente, arquivo);
      expect(preparada.conferencia.invalidos).toBe(0);
      expect(preparada.conferencia.totais.cotacoes.total).toBe(0);
      expect((await confirmarRestauracao(
        preparada.restauracaoId, false, ambiente.pedirCliente(),
      )).ok).toBe(true);

      const comCotacao = arquivoManual({
        cotacoes: [cotacaoManual(`cotacao-v${versao}`)],
        autores: [{ id: "autor-ausente", nome: "Autor Ausente" }],
      }, versao);
      const recusada = await prepararRestauracao(
        comCotacao, () => {}, ambiente.pedirCliente(),
      );
      expect("aviso" in recusada && recusada.aviso).toContain("não contém Cotações");
      const comHistorico = arquivoManual({
        cotacoesHistorico: [historicoManual(`hist-v${versao}`, "cotacao-x")],
        autores: [{ id: "autor-ausente", nome: "Autor Ausente" }],
      }, versao);
      const recusadaHistorico = await prepararRestauracao(
        comHistorico, () => {}, ambiente.pedirCliente(),
      );
      expect("aviso" in recusadaHistorico && recusadaHistorico.aviso)
        .toContain("não contém Cotações");
    }
    const v6 = lerArquivoBackup(JSON.stringify({
      sistema: "virtusolis-ai-hub", versao: 6, dados: {},
    }));
    expect("aviso" in v6 && v6.aviso).toContain("desconhecida");
  });

  it("cotação e histórico inválidos bloqueiam tudo e a soma fecha", async () => {
    const arquivo = arquivoManual({
      cotacoes: [
        cotacaoManual("cotacao-valida"),
        cotacaoManual("cotacao-status", { status: "inventado" }),
        cotacaoManual("cotacao-custo", { custo: -1 }),
        cotacaoManual("cotacao-custo-texto", { custo: "10" }),
        cotacaoManual("cotacao-data", { dataResposta: "2027-02-30" }),
        cotacaoManual("cotacao-validade", { validadeCotacao: "01/03/2027" }),
        cotacaoManual("cotacao-origem", { origemTipo: "planilha" }),
        cotacaoManual("cotacao-moeda", { moeda: "usd" }),
        cotacaoManual("cotacao-link", { linkAnexos: "javascript:alert(1)" }),
        cotacaoManual("cotacao-cotada-incompleta", { status: "cotada" }),
        // Só espaços não é incoterm/lead time: a API apara e recusaria.
        cotacaoManual("cotacao-cotada-incoterm-espacos", {
          status: "cotada", custo: 10, moeda: "USD", incoterm: "   ",
          leadTime: "45 dias", validadeCotacao: "2027-03-01",
        }),
        cotacaoManual("cotacao-cotada-leadtime-espacos", {
          status: "cotada", custo: 10, moeda: "USD", incoterm: "FOB",
          leadTime: "  ", validadeCotacao: "2027-03-01",
        }),
        cotacaoManual("cotacao-chave", { chaveEnvio: "segredo" }),
        cotacaoManual("cotacao-titulo-longo", { titulo: "x".repeat(501) }),
        cotacaoManual("cotacao-data-numero", { dataResposta: 20270201 }),
      ],
      cotacoesHistorico: [
        historicoManual("hist-valido", "cotacao-valida"),
        historicoManual("hist-acao", "cotacao-valida", { acao: "hackeada" }),
        historicoManual("hist-status", "cotacao-valida", { deStatus: "inventado" }),
        historicoManual("hist-data", "cotacao-valida", { feitoEm: "ontem" }),
        historicoManual("hist-orfao", "cotacao-que-nao-existe"),
        // Ação e de/para precisam contar a mesma história.
        historicoManual("hist-criada-incoerente", "cotacao-valida", {
          deStatus: "nova", paraStatus: "nova",
        }),
        historicoManual("hist-status-invertido", "cotacao-valida", {
          acao: "status:nova->solicitada",
          deStatus: "solicitada", paraStatus: "nova",
        }),
        historicoManual("hist-status-igual", "cotacao-valida", {
          acao: "status:nova->nova", deStatus: "nova", paraStatus: "nova",
        }),
        historicoManual("hist-apagada-incoerente", "cotacao-valida", {
          acao: "apagada", deStatus: "nova", paraStatus: "solicitada",
        }),
        historicoManual("hist-edicao-incoerente", "cotacao-valida", {
          acao: "edicao-compras", deStatus: null, paraStatus: "nova",
        }),
        historicoManual("hist-restaurada-incoerente", "cotacao-valida", {
          acao: "restaurada", deStatus: "nova", paraStatus: null,
        }),
      ],
      autores: [{ id: "autor-ausente", nome: "Autor Ausente" }],
    }, 4);
    const preparada = await restaurarArquivo(ambiente, arquivo);
    const cotacoes = preparada.conferencia.totais.cotacoes;
    expect(cotacoes).toMatchObject({ total: 15, novos: 1, invalidos: 14 });
    expect(cotacoes.novos + cotacoes.iguais + cotacoes.diferentes + cotacoes.invalidos)
      .toBe(cotacoes.total);
    const historico = preparada.conferencia.totais.cotacoesHistorico;
    expect(historico).toMatchObject({ total: 11, novos: 1, invalidos: 10 });
    expect(historico.novos + historico.iguais + historico.diferentes + historico.invalidos)
      .toBe(historico.total);
    const confirmada = await confirmarRestauracao(
      preparada.restauracaoId, false, ambiente.pedirCliente(),
    );
    expect(confirmada.ok).toBe(false);
    const total = ambiente.banco
      .prepare("SELECT COUNT(*) AS total FROM cotacoes")
      .get() as { total: number };
    expect(total.total).toBe(0);
  });

  it("cotada completa e histórico coerente de cada ação restauram", async () => {
    const arquivo = arquivoManual({
      cotacoes: [cotacaoManual("cotacao-cotada", {
        status: "cotada", custo: 10, moeda: "USD", incoterm: " FOB ",
        leadTime: " 45 dias ", validadeCotacao: "2027-03-01",
      })],
      cotacoesHistorico: [
        historicoManual("hist-1", "cotacao-cotada"),
        historicoManual("hist-2", "cotacao-cotada", {
          acao: "edicao-comercial", deStatus: "nova", paraStatus: "nova",
        }),
        historicoManual("hist-3", "cotacao-cotada", {
          acao: "status:nova->solicitada",
          deStatus: "nova", paraStatus: "solicitada",
        }),
        historicoManual("hist-4", "cotacao-cotada", {
          acao: "edicao-compras",
          deStatus: "solicitada", paraStatus: "solicitada",
        }),
        historicoManual("hist-5", "cotacao-cotada", {
          acao: "apagada", deStatus: "solicitada", paraStatus: "solicitada",
        }),
        historicoManual("hist-6", "cotacao-cotada", {
          acao: "restaurada",
          deStatus: "solicitada", paraStatus: "solicitada",
        }),
        historicoManual("hist-7", "cotacao-cotada", {
          acao: "edicao", deStatus: "solicitada", paraStatus: "solicitada",
        }),
      ],
      autores: [{ id: "autor-ausente", nome: "Autor Ausente" }],
    }, 4);
    const preparada = await restaurarArquivo(ambiente, arquivo);
    expect(preparada.conferencia.invalidos).toBe(0);
    expect(preparada.conferencia.totais.cotacoesHistorico)
      .toMatchObject({ total: 7, novos: 7, invalidos: 0 });
    expect((await confirmarRestauracao(
      preparada.restauracaoId, false, ambiente.pedirCliente(),
    )).ok).toBe(true);
    expect(ambiente.banco
      .prepare("SELECT COUNT(*) AS total FROM cotacoes_historico")
      .get()).toMatchObject({ total: 7 });
  });

  it("histórico órfão bloqueia; histórico de cotação existente entra depois", async () => {
    const orfao = arquivoManual({
      cotacoes: [cotacaoManual("cotacao-1")],
      cotacoesHistorico: [historicoManual("hist-orfao", "cotacao-ausente")],
      autores: [{ id: "autor-ausente", nome: "Autor Ausente" }],
    }, 4);
    const preparadaOrfao = await restaurarArquivo(ambiente, orfao);
    expect(preparadaOrfao.conferencia.totais.cotacoesHistorico)
      .toMatchObject({ total: 1, novos: 0, invalidos: 1 });
    expect((await confirmarRestauracao(
      preparadaOrfao.restauracaoId, false, ambiente.pedirCliente(),
    )).ok).toBe(false);
    expect(ambiente.banco
      .prepare("SELECT COUNT(*) AS total FROM cotacoes")
      .get()).toMatchObject({ total: 0 });

    const soCotacao = arquivoManual({
      cotacoes: [cotacaoManual("cotacao-1")],
      autores: [{ id: "autor-ausente", nome: "Autor Ausente" }],
    }, 4);
    const preparada = await restaurarArquivo(ambiente, soCotacao);
    // Estimativa: cotação 5 linhas + autor 2 + partes + 1.
    expect(preparada.conferencia.estimativaLinhasGravadas)
      .toBe(5 + 2 + 1 + 1);
    expect((await confirmarRestauracao(
      preparada.restauracaoId, false, ambiente.pedirCliente(),
    )).ok).toBe(true);
    const chave = ambiente.banco
      .prepare("SELECT chave_envio FROM cotacoes WHERE id = 'cotacao-1'")
      .get() as { chave_envio: string };
    expect(chave.chave_envio).toBe("backup-restaurado:cotacoes:cotacao-1");

    const soHistorico = arquivoManual({
      cotacoesHistorico: [historicoManual("hist-1", "cotacao-1")],
      autores: [{ id: "autor-ausente", nome: "Autor Ausente" }],
    }, 4);
    const preparadaHistorico = await restaurarArquivo(ambiente, soHistorico);
    expect(preparadaHistorico.conferencia.totais.cotacoesHistorico.novos).toBe(1);
    expect(preparadaHistorico.conferencia.estimativaLinhasGravadas)
      .toBe(3 + 0 + 1 + 1);
    expect((await confirmarRestauracao(
      preparadaHistorico.restauracaoId, false, ambiente.pedirCliente(),
    )).ok).toBe(true);
    expect(ambiente.banco
      .prepare("SELECT COUNT(*) AS total FROM cotacoes_historico")
      .get()).toMatchObject({ total: 1 });
  });

  it("autor citado só em cotação ou histórico e ausente da lista bloqueia", async () => {
    const arquivo = arquivoManual({
      cotacoes: [cotacaoManual("cotacao-1", {
        criadoPor: "autor-cotacao", atualizadoPor: "autor-cotacao",
      })],
      cotacoesHistorico: [historicoManual("hist-1", "cotacao-1", {
        feitoPor: "autor-historico",
      })],
      autores: [],
    }, 4);
    const preparada = await restaurarArquivo(ambiente, arquivo);
    const ids = preparada.conferencia.autoresAusentes.map((a) => a.id).sort();
    expect(ids).toEqual(["autor-cotacao", "autor-historico"]);
    expect((await confirmarRestauracao(
      preparada.restauracaoId, false, ambiente.pedirCliente(),
    )).ok).toBe(false);
    expect(ambiente.banco
      .prepare("SELECT COUNT(*) AS total FROM cotacoes")
      .get()).toMatchObject({ total: 0 });
  });

});
