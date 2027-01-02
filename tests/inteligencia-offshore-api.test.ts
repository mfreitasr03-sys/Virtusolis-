import { generateKeyPairSync, createSign, randomUUID } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import worker from "../worker/index";
import { cookieSessaoTeste, emailDoTokenTeste } from "./sessao-teste";
import {
  chavesEsperadasAtivos, normalizarOffshore, type BaseOffshore,
} from "../src/domain/inteligenciaOffshore";
import {
  confirmarRestauracao, exportarBackupCompartilhado, lerArquivoBackup,
  prepararRestauracao,
} from "../src/components/backupCompartilhado";

const EQUIPE = "equipe-exemplo.cloudflareaccess.com";
const AUD = "0123456789abcdef".repeat(4);

function bancoLocal() {
  const banco = new DatabaseSync(":memory:");
  for (const arquivo of readdirSync("migrations").sort()) {
    banco.exec(readFileSync(`migrations/${arquivo}`, "utf8"));
  }
  return {
    banco,
    prepare(sql: string) {
      // Travas do D1 que o SQLite local não impõe: função com mais
      // de 32 argumentos (json_object do snapshot) quebra em produção.
      for (const achado of sql.matchAll(/json_object\(/g)) {
        let profundidade = 1;
        let argumentos = 1;
        for (let i = (achado.index ?? 0) + achado[0].length;
          i < sql.length && profundidade > 0; i++) {
          if (sql[i] === "(") profundidade += 1;
          else if (sql[i] === ")") profundidade -= 1;
          else if (sql[i] === "," && profundidade === 1) argumentos += 1;
        }
        if (argumentos > 32) {
          throw new Error(
            `json_object com ${argumentos} argumentos passa do teto D1`);
        }
      }
      const comando = banco.prepare(sql);
      let valores: unknown[] = [];
      const stmt = {
        bind(...novos: unknown[]) {
          if (novos.length > 100) {
            throw new Error(
              `statement com ${novos.length} binds passa do teto D1`);
          }
          valores = novos;
          return stmt;
        },
        async first<T>() { return (comando.get(...(valores as never[])) as T) ?? null; },
        async all<T>() { return { results: comando.all(...(valores as never[])) as T[] }; },
        async run() {
          const r = comando.run(...(valores as never[]));
          return { meta: { changes: Number(r.changes) } };
        },
      };
      return stmt;
    },
    async batch(statements: { run(): Promise<unknown> }[]) {
      // Transação de verdade: batch que falha no meio não grava nada.
      banco.exec("BEGIN");
      try {
        const resultados = [];
        for (const stmt of statements) resultados.push(await stmt.run());
        banco.exec("COMMIT");
        return resultados;
      } catch (problema) {
        banco.exec("ROLLBACK");
        throw problema;
      }
    },
  };
}

function ativoSintetico(nome: string, extras: Record<string, string> = {}) {
  return {
    chave: `nome:brasil|${normalizarOffshore(nome)}`,
    tipoRegistro: "ativo" as const, nome, pais: "Brasil",
    campo: "Campo Exemplo", operadora: "Operadora Exemplo",
    om: "A confirmar", proprietario: "A confirmar", tipo: "FPSO",
    status: "Em operação (lista ANP nov/2026)", bacia: "Santos",
    anoInicio: 2024, anosOperacao: 3, sigla: "", capacidadeNominal: "",
    capacidadePetroleo: "", capacidadeGas: "", laminaAgua: "",
    latitude: "", longitude: "", escoamento: "", construtorEpc: "A levantar",
    compradorCanal: "A levantar", compradorTecnico: "",
    compradorContratual: "", responsavelIntegridade: "A identificar",
    frictapeInstalada: "Não verificado", frictapeProduto: "A verificar",
    frictapeAno: "", helideck: "A confirmar", helideckRede: "A confirmar",
    vidaEstimadaAte: "", descomissionamento: "",
    fonteNome: "ANP – lista de instalações marítimas em operação",
    fonteUrl: "https://www.gov.br/anp/exemplo",
    confiancaRegistro: "Alta para presença/status ANP",
    ultimaValidacao: "02/12/2026 – ANP", prioridadeSugerida: "Alta",
    justificativaSugerida: "Validar helideck",
    proximaAcaoSugerida: "Validar base instalada",
    dadosOriginais: { "Unidade / nome comercial": nome },
    ...extras,
  };
}

function baseSintetica(
  ativos: BaseOffshore["ativos"] = [ativoSintetico("FPSO Exemplo Um")],
): BaseOffshore {
  return {
    dataReferencia: "01/01/2027",
    metodologia: [{ chave: "Limitação importante", valor: "Base em construção" }],
    ativos,
    projetos: [{
      chave: "projeto:brasil|projeto exemplo", nome: "Projeto Exemplo",
      pais: "Brasil", tipo: "FPSO", campo: "Campo Exemplo",
      operadora: "Operadora Exemplo", epc: "A confirmar",
      status: "Em construção", primeiroOleo: "2028",
      acaoSugerida: "Mapear helideck", dadosOriginais: {},
    }],
    cobertura: [{
      pais: "Brasil", situacao: "Produção consolidada",
      baseInicial: "Lista ANP", lacuna: "Auditar",
      prioridadeInvestigacao: "Muito alta", dadosOriginais: {},
    }],
  };
}

function gemeosFenix() {
  const itens = [
    ativoSintetico("Fénix Exemplo"),
    { ...ativoSintetico("Fénix Exemplo"),
      operadora: "Outra Operadora", tipo: "Plataforma fixa" },
  ];
  const chaves = chavesEsperadasAtivos(itens);
  return itens.map((item, indice) => ({ ...item, chave: chaves[indice] }));
}

describe("inteligência offshore — API, papéis e importação", () => {
  let env: Record<string, unknown>;
  let chave: { privateKey: import("node:crypto").KeyObject; publica: object };
  const banco = () => (env.DB as { banco: DatabaseSync }).banco;

  beforeEach(async () => {
    const par = generateKeyPairSync("rsa", { modulusLength: 2048 });
    const jwk = par.publicKey.export({ format: "jwk" }) as { n: string; e: string };
    chave = { privateKey: par.privateKey,
      publica: { kid: "chave-teste", kty: "RSA", n: jwk.n, e: jwk.e } };
    vi.stubGlobal("fetch", vi.fn(async () =>
      new Response(JSON.stringify({ keys: [chave.publica] }), { status: 200 })));
    env = {
      DB: bancoLocal(), ACCESS_TEAM_DOMAIN: EQUIPE, ACCESS_AUD: AUD,
      PRIMEIRO_ADMIN_EMAIL: "admin@exemplo.test",
      TOTP_CHAVE_CIFRAGEM: "chave-de-teste-totp-com-mais-de-32-caracteres",
      ACCESS_CERTS_URL: `http://127.0.0.1:3101/certs?caso=${randomUUID()}`,
    };
    await pedir("/api/eu", { token: token("admin@exemplo.test") });
    for (const papel of ["diretora", "comercial", "procurement",
      "processos", "estagiaria"]) {
      await pedir("/api/pessoas", {
        metodo: "POST", token: token("admin@exemplo.test"),
        corpo: { nome: `Pessoa ${papel}`, email: `${papel}@exemplo.test`, papel },
      });
    }
  });
  afterEach(() => vi.unstubAllGlobals());

  function token(email: string): string {
    const agora = Math.floor(Date.now() / 1000);
    const codificar = (v: unknown) =>
      Buffer.from(JSON.stringify(v)).toString("base64url");
    const corpo = `${codificar({ alg: "RS256", kid: "chave-teste", typ: "JWT" })}.` +
      codificar({ iss: `https://${EQUIPE}`, aud: AUD, exp: agora + 3600,
        iat: agora, email });
    return `${corpo}.${createSign("RSA-SHA256").update(corpo)
      .sign(chave.privateKey).toString("base64url")}`;
  }

  async function pedir(
    caminho: string,
    opcoes: { metodo?: string; token?: string; corpo?: unknown } = {},
  ) {
    const request = new Request(`https://sistema.exemplo.test${caminho}`, {
      method: opcoes.metodo ?? "GET",
      headers: {
        ...(opcoes.token ? { cookie: cookieSessaoTeste(
          banco(), emailDoTokenTeste(opcoes.token), "admin@exemplo.test") } : {}),
        ...(opcoes.corpo !== undefined
          ? { "content-type": "application/json",
            origin: "https://sistema.exemplo.test" } : {}),
      },
      body: opcoes.corpo !== undefined ? JSON.stringify(opcoes.corpo) : undefined,
    });
    const resposta = await worker.fetch(request, env as never);
    return { status: resposta.status,
      corpo: await resposta.json() as Record<string, never> };
  }

  const admin = () => token("admin@exemplo.test");
  const como = (papel: string) => token(`${papel}@exemplo.test`);

  async function importar(base: BaseOffshore, extras: Record<string, unknown> = {}) {
    const inicio = await pedir("/api/inteligencia-offshore/importar/iniciar", {
      metodo: "POST", token: admin(),
      corpo: { arquivoNome: "exemplo.xlsx", totalPartes: 1 },
    });
    const importacaoId = (inicio.corpo as unknown as { importacaoId: string })
      .importacaoId;
    await pedir("/api/inteligencia-offshore/importar/partes", {
      metodo: "POST", token: admin(),
      corpo: { importacaoId, numero: 0, bloco: base },
    });
    const conferencia = await pedir(
      "/api/inteligencia-offshore/importar/conferir",
      { metodo: "POST", token: admin(), corpo: { importacaoId } });
    const conferenciaHash = (conferencia.corpo as unknown as {
      conferenciaHash?: string }).conferenciaHash;
    const confirmacao = await pedir(
      "/api/inteligencia-offshore/importar/confirmar", {
        metodo: "POST", token: admin(),
        corpo: { importacaoId, confirmado: true, conferenciaHash, ...extras },
      });
    return { importacaoId, conferencia, confirmacao };
  }

  const listar = (quem = admin()) =>
    pedir("/api/inteligencia-offshore", { token: quem });
  type Lista = {
    resumo: { ativosIndividuais: number; agregados: number;
      percentualFonteOficial: number; duplicadosPendentes: number };
    ativos: { id: string; nome: string; prioridadeManual: string;
      pendencias: number }[];
    duplicados: { id: string; estado: string }[];
    importacoes: { id: string; estado: string }[];
  };
  const dados = (corpo: Record<string, never>) => corpo as unknown as Lista;

  it("procurement, processos e estagiária recebem 403 sem dado", async () => {
    await importar(baseSintetica());
    for (const papel of ["procurement", "processos", "estagiaria"]) {
      const negado = await listar(como(papel));
      expect(negado.status).toBe(403);
      expect(JSON.stringify(negado.corpo)).not.toContain("FPSO Exemplo");
      const importarNegado = await pedir(
        "/api/inteligencia-offshore/importar/iniciar",
        { metodo: "POST", token: como(papel), corpo: { totalPartes: 1 } });
      expect(importarNegado.status).toBe(403);
    }
  });

  it("conferência mostra diff e nada grava antes da confirmação", async () => {
    const inicio = await pedir("/api/inteligencia-offshore/importar/iniciar", {
      metodo: "POST", token: admin(),
      corpo: { arquivoNome: "exemplo.xlsx", totalPartes: 1 },
    });
    const importacaoId = (inicio.corpo as unknown as { importacaoId: string })
      .importacaoId;
    await pedir("/api/inteligencia-offshore/importar/partes", {
      metodo: "POST", token: admin(),
      corpo: { importacaoId, numero: 0, bloco: baseSintetica() },
    });
    const conferencia = await pedir(
      "/api/inteligencia-offshore/importar/conferir",
      { metodo: "POST", token: admin(), corpo: { importacaoId } });
    const diff = (conferencia.corpo as unknown as {
      conferencia: { ativos: { novos: unknown[] }; placeholders: { total: number } };
    }).conferencia;
    expect(diff.ativos.novos).toHaveLength(1);
    expect(diff.placeholders.total).toBeGreaterThan(0);
    expect(dados((await listar()).corpo).resumo.ativosIndividuais).toBe(0);

    const semConfirmar = await pedir(
      "/api/inteligencia-offshore/importar/confirmar",
      { metodo: "POST", token: admin(), corpo: { importacaoId } });
    expect(semConfirmar.status).toBe(400);
    const semHash = await pedir(
      "/api/inteligencia-offshore/importar/confirmar",
      { metodo: "POST", token: admin(),
        corpo: { importacaoId, confirmado: true } });
    expect(semHash.status).toBe(409);
    const conferenciaHash = (conferencia.corpo as unknown as {
      conferenciaHash: string }).conferenciaHash;
    expect(conferenciaHash).toMatch(/^[0-9a-f]{64}$/);
    expect(dados((await listar()).corpo).resumo.ativosIndividuais).toBe(0);

    const confirmado = await pedir(
      "/api/inteligencia-offshore/importar/confirmar", {
        metodo: "POST", token: admin(),
        corpo: { importacaoId, confirmado: true, conferenciaHash },
      });
    expect(confirmado.status).toBe(200);
    const lista = dados((await listar()).corpo);
    expect(lista.resumo.ativosIndividuais).toBe(1);
    expect(lista.resumo.percentualFonteOficial).toBe(100);
    expect(lista.ativos[0].pendencias).toBeGreaterThan(0);
    // Repetir a confirmação não duplica.
    const repetido = await pedir(
      "/api/inteligencia-offshore/importar/confirmar", {
        metodo: "POST", token: admin(),
        corpo: { importacaoId, confirmado: true },
      });
    expect(repetido.status).toBe(200);
    expect(dados((await listar()).corpo).resumo.ativosIndividuais).toBe(1);
  });

  it("comercial edita só comercial; diretora só consulta", async () => {
    await importar(baseSintetica());
    const id = dados((await listar()).corpo).ativos[0].id;
    const semJustificativa = await pedir(
      `/api/inteligencia-offshore/ativos/${id}`, {
        metodo: "PATCH", token: como("comercial"),
        corpo: { prioridadeManual: "Alta" },
      });
    expect(semJustificativa.status).toBe(400);
    const ok = await pedir(`/api/inteligencia-offshore/ativos/${id}`, {
      metodo: "PATCH", token: como("comercial"),
      corpo: { prioridadeManual: "Alta",
        justificativaManual: "Helideck a validar com a operadora",
        proximaAcao: "Ligar para integridade" },
    });
    expect(ok.status).toBe(200);
    const estrutura = await pedir(`/api/inteligencia-offshore/ativos/${id}`, {
      metodo: "PATCH", token: como("comercial"), corpo: { nome: "Outro" },
    });
    expect(estrutura.status).toBe(403);
    const diretora = await pedir(`/api/inteligencia-offshore/ativos/${id}`, {
      metodo: "PATCH", token: como("diretora"),
      corpo: { observacoes: "tentativa" },
    });
    expect(diretora.status).toBe(403);
    const listaDiretora = dados((await listar(como("diretora"))).corpo);
    expect(listaDiretora.ativos[0].prioridadeManual).toBe("Alta");
  });

  it("conflito com edição manual exige decisão e protege o Hub", async () => {
    await importar(baseSintetica());
    const id = dados((await listar()).corpo).ativos[0].id;
    await pedir(`/api/inteligencia-offshore/ativos/${id}`, {
      metodo: "PATCH", token: admin(), corpo: { campo: "Campo Corrigido" },
    });
    const novaBase = baseSintetica([
      ativoSintetico("FPSO Exemplo Um", { campo: "Campo da Planilha" }),
    ]);
    const bloqueada = await importar(novaBase);
    expect(bloqueada.confirmacao.status).toBe(409);
    const chave = novaBase.ativos[0].chave;
    const decidida = await importar(novaBase, {
      decisoesConflito: { [chave]: "manter-hub" },
    });
    expect(decidida.confirmacao.status).toBe(200);
    const detalhe = await pedir(`/api/inteligencia-offshore/ativos/${id}`,
      { token: admin() });
    expect(JSON.stringify(detalhe.corpo)).toContain("Campo Corrigido");
    // Manter-Hub sem mudança efetiva não gera histórico de alterado.
    expect(JSON.stringify(detalhe.corpo)).not.toContain("importado-alterado");
  });

  it("trava de remoção acima de 20% e reversão da última importação", async () => {
    const cinco = ["Um", "Dois", "Três", "Quatro", "Cinco"]
      .map((sufixo) => ativoSintetico(`FPSO Exemplo ${sufixo}`));
    await importar(baseSintetica(cinco));
    expect(dados((await listar()).corpo).resumo.ativosIndividuais).toBe(5);
    const removendo = await importar(baseSintetica(cinco.slice(0, 3)));
    expect(removendo.confirmacao.status).toBe(409);
    expect(dados((await listar()).corpo).resumo.ativosIndividuais).toBe(5);
    const confirmada = await importar(baseSintetica(cinco.slice(0, 3)),
      { confirmacaoRemocao: true });
    expect(confirmada.confirmacao.status).toBe(200);
    expect(dados((await listar()).corpo).resumo.ativosIndividuais).toBe(3);

    const revertida = await pedir(
      "/api/inteligencia-offshore/importar/reverter", {
        metodo: "POST", token: admin(),
        corpo: { importacaoId: confirmada.importacaoId, confirmado: true },
      });
    expect(revertida.status).toBe(200);
    expect(dados((await listar()).corpo).resumo.ativosIndividuais).toBe(5);
  });

  it("duplicado entra na fila e mesclagem preserva rastreabilidade", async () => {
    const gemeos = gemeosFenix();
    await importar(baseSintetica(gemeos));
    const lista = dados((await listar()).corpo);
    expect(lista.resumo.duplicadosPendentes).toBe(1);
    const duplicadoId = lista.duplicados[0].id;
    const semJustificativa = await pedir(
      `/api/inteligencia-offshore/duplicados/${duplicadoId}/mesclar`,
      { metodo: "POST", token: admin(), corpo: {} });
    expect(semJustificativa.status).toBe(400);
    const mesclado = await pedir(
      `/api/inteligencia-offshore/duplicados/${duplicadoId}/mesclar`, {
        metodo: "POST", token: admin(),
        corpo: { justificativa: "Mesma unidade, duas fontes",
          campos: { operadora: "secundario" } },
      });
    expect(mesclado.status).toBe(200);
    const depois = dados((await listar()).corpo);
    expect(depois.resumo.ativosIndividuais).toBe(1);
    expect(depois.resumo.duplicadosPendentes).toBe(0);
    // Secundário continua no banco, fora das listas.
    const total = banco().prepare(
      "SELECT COUNT(*) AS total FROM offshore_ativos").get() as { total: number };
    expect(total.total).toBe(2);
  });


  it("parte faltando ou trocada depois da conferência não grava", async () => {
    const inicio = await pedir("/api/inteligencia-offshore/importar/iniciar", {
      metodo: "POST", token: admin(),
      corpo: { arquivoNome: "exemplo.xlsx", totalPartes: 2 },
    });
    const importacaoId = (inicio.corpo as unknown as { importacaoId: string })
      .importacaoId;
    await pedir("/api/inteligencia-offshore/importar/partes", {
      metodo: "POST", token: admin(),
      corpo: { importacaoId, numero: 0, bloco: baseSintetica() },
    });
    const incompleta = await pedir(
      "/api/inteligencia-offshore/importar/conferir",
      { metodo: "POST", token: admin(), corpo: { importacaoId } });
    expect(incompleta.status).toBe(409);
    const foraDoTotal = await pedir(
      "/api/inteligencia-offshore/importar/partes", {
        metodo: "POST", token: admin(),
        corpo: { importacaoId, numero: 2, bloco: {} },
      });
    expect(foraDoTotal.status).toBe(400);
    await pedir("/api/inteligencia-offshore/importar/partes", {
      metodo: "POST", token: admin(),
      corpo: { importacaoId, numero: 1,
        bloco: { ativos: [], projetos: [], cobertura: [], metodologia: [] } },
    });
    const conferencia = await pedir(
      "/api/inteligencia-offshore/importar/conferir",
      { metodo: "POST", token: admin(), corpo: { importacaoId } });
    expect(conferencia.status).toBe(200);
    const conferenciaHash = (conferencia.corpo as unknown as {
      conferenciaHash: string }).conferenciaHash;
    // Troca a parte depois de conferir: hash não casa, nada grava.
    await pedir("/api/inteligencia-offshore/importar/partes", {
      metodo: "POST", token: admin(),
      corpo: { importacaoId, numero: 0,
        bloco: baseSintetica([ativoSintetico("FPSO Trocado")]) },
    });
    const trocada = await pedir(
      "/api/inteligencia-offshore/importar/confirmar", {
        metodo: "POST", token: admin(),
        corpo: { importacaoId, confirmado: true, conferenciaHash },
      });
    expect(trocada.status).toBe(409);
    expect(dados((await listar()).corpo).resumo.ativosIndividuais).toBe(0);
  });

  it("manual não é removido pela planilha e duplicado manual vai à fila", async () => {
    await importar(baseSintetica());
    const manual = await pedir("/api/inteligencia-offshore/ativos", {
      metodo: "POST", token: admin(),
      corpo: { nome: "FPSO Manual", pais: "Brasil", campo: "Campo Manual",
        operadora: "Operadora Manual", tipo: "FPSO", status: "Em operação" },
    });
    expect(manual.status).toBe(200);
    const gemeo = await pedir("/api/inteligencia-offshore/ativos", {
      metodo: "POST", token: admin(),
      corpo: { nome: "FPSO Exemplo Um", pais: "Brasil" },
    });
    expect(JSON.stringify(gemeo.corpo)).toContain("duplicados");
    // Reimportar a mesma planilha: manual continua, sem trava de remoção.
    const reimportada = await importar(baseSintetica());
    expect(reimportada.confirmacao.status).toBe(200);
    const lista = dados((await listar()).corpo);
    expect(lista.ativos.map((a) => a.nome)).toContain("FPSO Manual");
    const linhaManual = banco().prepare(
      "SELECT campos_manuais_json FROM offshore_ativos WHERE nome = ?",
    ).get("FPSO Manual") as { campos_manuais_json: string };
    expect(linhaManual.campos_manuais_json).toContain("operadora");
    expect(lista.resumo.duplicadosPendentes).toBeGreaterThan(0);
  });

  it("projeto editado à mão vira conflito e histórico não repete", async () => {
    await importar(baseSintetica());
    const projeto = banco().prepare(
      "SELECT id FROM offshore_projetos LIMIT 1").get() as { id: string };
    await pedir(`/api/inteligencia-offshore/projetos/${projeto.id}`, {
      metodo: "PATCH", token: admin(), corpo: { epc: "EPC Corrigido" },
    });
    const novaBase = baseSintetica();
    novaBase.projetos[0] = { ...novaBase.projetos[0], epc: "EPC Planilha" };
    const bloqueada = await importar(novaBase);
    expect(bloqueada.confirmacao.status).toBe(409);
    const decidida = await importar(novaBase, {
      decisoesConflito: { [novaBase.projetos[0].chave]: "manter-hub" },
    });
    expect(decidida.confirmacao.status).toBe(200);
    const linha = banco().prepare(
      "SELECT epc FROM offshore_projetos WHERE id = ?",
    ).get(projeto.id) as { epc: string };
    expect(linha.epc).toBe("EPC Corrigido");
    const historicoAntes = (banco().prepare(
      "SELECT COUNT(*) AS total FROM offshore_historico " +
      "WHERE entidade_tipo = 'projeto'").get() as { total: number }).total;
    await importar(novaBase, {
      decisoesConflito: { [novaBase.projetos[0].chave]: "manter-hub" },
    });
    const historicoDepois = (banco().prepare(
      "SELECT COUNT(*) AS total FROM offshore_historico " +
      "WHERE entidade_tipo = 'projeto'").get() as { total: number }).total;
    expect(historicoDepois).toBe(historicoAntes);
  });

  it("inativação manual não é desfeita pela planilha sem decisão", async () => {
    await importar(baseSintetica());
    const id = dados((await listar()).corpo).ativos[0].id;
    await pedir(`/api/inteligencia-offshore/ativos/${id}`, {
      metodo: "PATCH", token: admin(), corpo: { ativo: false },
    });
    const bloqueada = await importar(baseSintetica());
    expect(bloqueada.confirmacao.status).toBe(409);
    const chave = baseSintetica().ativos[0].chave;
    const decidida = await importar(baseSintetica(), {
      decisoesConflito: { [chave]: "manter-hub" },
    });
    expect(decidida.confirmacao.status).toBe(200);
    expect(dados((await listar()).corpo).resumo.ativosIndividuais).toBe(0);
  });

  it("reversão bloqueia sem snapshot íntegro e após mudança sem histórico", async () => {
    const importada = await importar(baseSintetica());
    // Mudança direta na cobertura (sem linha de histórico) diverge do
    // snapshot_depois e bloqueia a reversão.
    banco().exec(
      "UPDATE offshore_cobertura SET lacuna = 'Editada fora' " +
      "WHERE pais = 'Brasil'");
    const bloqueada = await pedir(
      "/api/inteligencia-offshore/importar/reverter", {
        metodo: "POST", token: admin(),
        corpo: { importacaoId: importada.importacaoId, confirmado: true },
      });
    expect(bloqueada.status).toBe(409);
    banco().exec(
      "UPDATE offshore_cobertura SET lacuna = 'Auditar' WHERE pais = 'Brasil'");
    banco().exec("UPDATE offshore_importacoes SET snapshot_antes_json = NULL");
    const semSnapshot = await pedir(
      "/api/inteligencia-offshore/importar/reverter", {
        metodo: "POST", token: admin(),
        corpo: { importacaoId: importada.importacaoId, confirmado: true },
      });
    expect(semSnapshot.status).toBe(409);
    // Nada foi apagado pela tentativa.
    expect(dados((await listar()).corpo).resumo.ativosIndividuais).toBe(1);
  });

  it("mesclagem atualiza normas, comercial campo a campo e não repete", async () => {
    const gemeos = gemeosFenix();
    await importar(baseSintetica(gemeos));
    const lista = dados((await listar()).corpo);
    const principal = lista.ativos[0];
    await pedir(`/api/inteligencia-offshore/ativos/${principal.id}`, {
      metodo: "PATCH", token: como("comercial"),
      corpo: { observacoes: "Observação do principal" },
    });
    const secundario = lista.ativos.find((a) => a.id !== principal.id);
    if (!secundario) throw new Error("secundário deveria existir");
    await pedir(`/api/inteligencia-offshore/ativos/${secundario.id}`, {
      metodo: "PATCH", token: como("comercial"),
      corpo: { prioridadeManual: "Alta",
        justificativaManual: "Classificado no secundário" },
    });
    const duplicadoId = lista.duplicados[0].id;
    const mesclado = await pedir(
      `/api/inteligencia-offshore/duplicados/${duplicadoId}/mesclar`, {
        metodo: "POST", token: admin(),
        corpo: { justificativa: "Mesma unidade",
          campos: { operadora: "secundario", tipo: "secundario" } },
      });
    expect(mesclado.status).toBe(200);
    const linha = banco().prepare(
      "SELECT operadora_norm, tipo_norm, prioridade_manual, observacoes " +
      "FROM offshore_ativos WHERE id = ?",
    ).get(principal.id) as Record<string, string>;
    expect(linha.operadora_norm).toBe("outra operadora");
    expect(linha.tipo_norm).toBe("Plataforma fixa");
    expect(linha.prioridade_manual).toBe("Alta");
    expect(linha.observacoes).toBe("Observação do principal");
  });

  it("backup v6 inclui o módulo, restaura sem sobrescrever e lê v5", async () => {
    await importar(baseSintetica());
    const pedirAdmin = (caminho: string, metodo = "GET",
      corpo?: Record<string, unknown>) =>
      pedir(caminho, { metodo, token: admin(), corpo });
    const exportado = await exportarBackupCompartilhado(pedirAdmin as never);
    if (!exportado.ok) throw new Error(exportado.aviso);
    expect(exportado.arquivo.versao).toBe(6);
    expect(exportado.arquivo.dados.inteligenciaOffshore.length)
      .toBeGreaterThan(0);
    banco().exec(
      "DELETE FROM offshore_historico; DELETE FROM offshore_campo_confianca;" +
      "DELETE FROM offshore_duplicados; DELETE FROM offshore_fontes;" +
      "DELETE FROM offshore_cobertura; DELETE FROM offshore_projetos;" +
      "DELETE FROM offshore_ativos; DELETE FROM offshore_importacoes;");
    expect(dados((await listar()).corpo).resumo.ativosIndividuais).toBe(0);
    const preparada = await prepararRestauracao(
      exportado.arquivo, () => {}, pedirAdmin as never);
    if (!("restauracaoId" in preparada)) throw new Error(preparada.aviso);
    expect(preparada.conferencia.totais.inteligenciaOffshore.novos)
      .toBeGreaterThan(0);
    const confirmada = await confirmarRestauracao(
      preparada.restauracaoId, false, pedirAdmin as never);
    expect(confirmada.ok).toBe(true);
    expect(dados((await listar()).corpo).resumo.ativosIndividuais).toBe(1);
    const antigo = lerArquivoBackup(JSON.stringify({
      sistema: "virtusolis-ai-hub", versao: 5, exportadoEm: "", dados: {},
    }));
    expect("aviso" in antigo).toBe(false);
  });

  it("backup: cursor inválido, marca, validação e conferência offshore", async () => {
    await importar(baseSintetica());
    const pedirAdmin = (caminho: string, metodo = "GET",
      corpo?: Record<string, unknown>) =>
      pedir(caminho, { metodo, token: admin(), corpo });
    const cursorRuim = await pedir(
      "/api/backup/exportar?tipo=inteligenciaOffshore&depois=tabela-x|abc",
      { token: admin() });
    expect(cursorRuim.status).toBe(400);
    const marcaAntes = JSON.stringify(
      (await pedir("/api/backup/marca", { token: admin() })).corpo);
    banco().exec(
      "UPDATE offshore_cobertura SET lacuna = 'Mudou', " +
      "atualizado_em = '2027-01-03T00:00:00.000Z' WHERE pais = 'Brasil'");
    const marcaDepois = JSON.stringify(
      (await pedir("/api/backup/marca", { token: admin() })).corpo);
    expect(marcaDepois).not.toBe(marcaAntes);

    const exportado = await exportarBackupCompartilhado(pedirAdmin as never);
    if (!exportado.ok) throw new Error(exportado.aviso);
    // Mesmo arquivo de novo: tudo igual por conteúdo, nada novo.
    const repetida = await prepararRestauracao(
      exportado.arquivo, () => {}, pedirAdmin as never);
    if (!("restauracaoId" in repetida)) throw new Error(repetida.aviso);
    expect(repetida.conferencia.totais.inteligenciaOffshore.novos).toBe(0);
    expect(repetida.conferencia.totais.inteligenciaOffshore.iguais)
      .toBe(exportado.arquivo.dados.inteligenciaOffshore.length);
    expect(repetida.conferencia.totais.inteligenciaOffshore.diferentes)
      .toBe(0);

    // Item com enum inválido e item com chave única já existente (outro
    // id): inválido bloqueia, conflito conta diferente, não novo.
    const adulterado = JSON.parse(JSON.stringify(exportado.arquivo)) as
      typeof exportado.arquivo;
    const ativoItem = adulterado.dados.inteligenciaOffshore.find(
      (item) => item.tabela === "offshore_ativos");
    if (!ativoItem) throw new Error("ativo deveria estar no backup");
    const registro = ativoItem.registro as Record<string, unknown>;
    // Mesmo id, conteúdo diferente: conta diferente, não igual/novo.
    registro.nome = "Nome Adulterado no Arquivo";
    registro.nome_norm = "nome adulterado no arquivo";
    const invalido = JSON.parse(JSON.stringify(ativoItem)) as
      Record<string, unknown>;
    (invalido.registro as Record<string, unknown>).id =
      "00000000-0000-4000-8000-000000000002";
    (invalido.registro as Record<string, unknown>).chave = "nome:brasil|outro";
    (invalido.registro as Record<string, unknown>).prioridade_manual =
      "Urgente";
    invalido.id =
      `offshore_ativos:${(invalido.registro as Record<string, unknown>).id}`;
    expect(registro.chave).toBeTruthy();
    adulterado.dados.inteligenciaOffshore.push(invalido as never);
    const conferencia = await prepararRestauracao(
      adulterado, () => {}, pedirAdmin as never);
    if (!("restauracaoId" in conferencia)) throw new Error(conferencia.aviso);
    expect(conferencia.conferencia.totais.inteligenciaOffshore.diferentes)
      .toBe(1);
    expect(conferencia.conferencia.totais.inteligenciaOffshore.invalidos)
      .toBe(1);
    const confirmada = await confirmarRestauracao(
      conferencia.restauracaoId, false, pedirAdmin as never);
    expect(confirmada.ok).toBe(false);
  });

  it("marca manual sobrevive sem conflito e só sai no campo decidido", async () => {
    await importar(baseSintetica());
    const id = dados((await listar()).corpo).ativos[0].id;
    await pedir(`/api/inteligencia-offshore/ativos/${id}`, {
      metodo: "PATCH", token: admin(),
      corpo: { campo: "Campo Corrigido", bacia: "Bacia Manual" },
    });
    await pedir(`/api/inteligencia-offshore/ativos/${id}`, {
      metodo: "PATCH", token: admin(), corpo: { ativo: false },
    });
    await pedir(`/api/inteligencia-offshore/ativos/${id}`, {
      metodo: "PATCH", token: admin(), corpo: { ativo: true },
    });
    const projeto = banco().prepare(
      "SELECT id FROM offshore_projetos LIMIT 1").get() as { id: string };
    await pedir(`/api/inteligencia-offshore/projetos/${projeto.id}`, {
      metodo: "PATCH", token: admin(), corpo: { epc: "EPC Corrigido" },
    });
    // Sem conflito (planilha igual ao manual): nenhuma marca é apagada.
    const igual = baseSintetica([
      ativoSintetico("FPSO Exemplo Um",
        { campo: "Campo Corrigido", bacia: "Bacia Manual" }),
    ]);
    igual.projetos[0] = { ...igual.projetos[0], epc: "EPC Corrigido" };
    expect((await importar(igual)).confirmacao.status).toBe(200);
    let linha = banco().prepare(
      "SELECT campos_manuais_json FROM offshore_ativos WHERE id = ?",
    ).get(id) as { campos_manuais_json: string };
    expect(linha.campos_manuais_json).toContain("campo");
    expect(linha.campos_manuais_json).toContain("bacia");
    expect(linha.campos_manuais_json).toContain("ativo");
    const linhaProjeto = banco().prepare(
      "SELECT campos_manuais_json FROM offshore_projetos WHERE id = ?",
    ).get(projeto.id) as { campos_manuais_json: string };
    expect(linhaProjeto.campos_manuais_json).toContain("epc");
    // Usar-planilha decide só o campo em conflito: bacia/ativo ficam.
    const conflito = baseSintetica([
      ativoSintetico("FPSO Exemplo Um",
        { campo: "Campo da Planilha", bacia: "Bacia Manual" }),
    ]);
    conflito.projetos[0] = { ...conflito.projetos[0], epc: "EPC Corrigido" };
    const decidida = await importar(conflito, {
      decisoesConflito: { [conflito.ativos[0].chave]: "usar-planilha" },
    });
    expect(decidida.confirmacao.status).toBe(200);
    linha = banco().prepare(
      "SELECT campos_manuais_json, campo FROM offshore_ativos WHERE id = ?",
    ).get(id) as { campos_manuais_json: string };
    expect(linha.campos_manuais_json).not.toContain('"campo"');
    expect(linha.campos_manuais_json).toContain("bacia");
    expect(linha.campos_manuais_json).toContain("ativo");
  });

  it("trava de remoção cobre projetos, cobertura e protegido decidido", async () => {
    const base = baseSintetica();
    base.projetos = ["Um", "Dois", "Três", "Quatro", "Cinco"].map((s) => ({
      chave: `projeto:brasil|projeto ${normalizarOffshore(s)}`,
      nome: `Projeto ${s}`, pais: "Brasil", tipo: "FPSO",
      campo: "Campo", operadora: "Operadora", epc: "EPC",
      status: "Em construção", primeiroOleo: "2028",
      acaoSugerida: "Mapear", dadosOriginais: {},
    }));
    await importar(base);
    const semProjetos = baseSintetica();
    semProjetos.projetos = [];
    const bloqueada = await importar(semProjetos);
    expect(bloqueada.confirmacao.status).toBe(409);
    const confirmada = await importar(semProjetos,
      { confirmacaoRemocao: true });
    expect(confirmada.confirmacao.status).toBe(200);
    const projetosAtivos = banco().prepare(
      "SELECT COUNT(*) AS total FROM offshore_projetos WHERE ativo = 1",
    ).get() as { total: number };
    expect(projetosAtivos.total).toBe(0);
    // Cobertura zerada também exige confirmação separada.
    const semCobertura = baseSintetica();
    semCobertura.projetos = [];
    semCobertura.cobertura = [];
    expect((await importar(semCobertura)).confirmacao.status).toBe(409);
    expect((await importar(semCobertura, { confirmacaoRemocao: true }))
      .confirmacao.status).toBe(200);
    const coberturaAtiva = banco().prepare(
      "SELECT COUNT(*) AS total FROM offshore_cobertura WHERE ativo = 1",
    ).get() as { total: number };
    expect(coberturaAtiva.total).toBe(0);
  });

  it("remoção de protegido por usar-planilha conta na trava de 20%", async () => {
    const cinco = ["Um", "Dois", "Três", "Quatro", "Cinco"]
      .map((sufixo) => ativoSintetico(`FPSO Exemplo ${sufixo}`));
    await importar(baseSintetica(cinco));
    const protegido = dados((await listar()).corpo).ativos
      .find((a) => a.nome === "FPSO Exemplo Cinco");
    if (!protegido) throw new Error("protegido deveria existir");
    await pedir(`/api/inteligencia-offshore/ativos/${protegido.id}`, {
      metodo: "PATCH", token: admin(), corpo: { ativo: false },
    });
    await pedir(`/api/inteligencia-offshore/ativos/${protegido.id}`, {
      metodo: "PATCH", token: admin(), corpo: { ativo: true },
    });
    // Remove o protegido (decisão) + um comum: 2/5 = 40%, exige trava
    // mesmo com só 1 remoção comum na lista.
    const reduzida = baseSintetica(cinco.slice(0, 3));
    const chaveProtegido = cinco[4].chave;
    const semTrava = await importar(reduzida, {
      decisoesConflito: { [chaveProtegido]: "usar-planilha" },
    });
    expect(semTrava.confirmacao.status).toBe(409);
    expect(JSON.stringify(semTrava.confirmacao.corpo)).toContain("20%");
    const comTrava = await importar(reduzida, {
      decisoesConflito: { [chaveProtegido]: "usar-planilha" },
      confirmacaoRemocao: true,
    });
    expect(comTrava.confirmacao.status).toBe(200);
    expect(dados((await listar()).corpo).resumo.ativosIndividuais).toBe(3);
  });

  it("atualização de mesclado aparece, vai ao principal e não toca o secundário", async () => {
    const gemeos = gemeosFenix();
    await importar(baseSintetica(gemeos));
    const lista = dados((await listar()).corpo);
    const comChave = lista.ativos as unknown as
      { id: string; chave: string }[];
    const principal = comChave.find((a) => a.chave === gemeos[0].chave);
    const secundario = comChave.find((a) => a.chave === gemeos[1].chave);
    if (!principal || !secundario) {
      throw new Error("principal e secundário deveriam existir");
    }
    await pedir(
      `/api/inteligencia-offshore/duplicados/${lista.duplicados[0].id}/mesclar`,
      { metodo: "POST", token: admin(),
        corpo: { justificativa: "Mesma unidade",
          principalId: principal.id,
          campos: { operadora: "secundario" } } });
    // Planilha nova só com a linha do secundário, operadora mudada:
    // casa com o secundário mesclado, o diff vai contra o principal
    // e o campo manual da mesclagem exige decisão pela chave do alias.
    const novaBase = baseSintetica([
      { ...gemeos[1], chave: gemeos[0].chave.split("#")[0],
        operadora: "Operadora Nova" },
    ]);
    const semDecisao = await importar(novaBase);
    expect(semDecisao.confirmacao.status).toBe(409);
    const decidida = await importar(novaBase, {
      decisoesConflito: { [gemeos[1].chave]: "usar-planilha" },
    });
    expect(decidida.confirmacao.status).toBe(200);
    const linhaPrincipal = banco().prepare(
      "SELECT operadora, ativo FROM offshore_ativos WHERE id = ?",
    ).get(principal.id) as { operadora: string; ativo: number };
    expect(linhaPrincipal.operadora).toBe("Operadora Nova");
    expect(linhaPrincipal.ativo).toBe(1);
    const linhaSecundario = banco().prepare(
      "SELECT operadora, mesclado_em_id FROM offshore_ativos WHERE id = ?",
    ).get(secundario.id) as { operadora: string; mesclado_em_id: string };
    expect(linhaSecundario.operadora).toBe("Outra Operadora");
    expect(linhaSecundario.mesclado_em_id).toBe(principal.id);
  });

  it("snapshot_depois nasce com a importação e repetir sem snapshot não finge sucesso", async () => {
    const importada = await importar(baseSintetica());
    const linha = banco().prepare(
      "SELECT estado, snapshot_antes_json, snapshot_depois_json " +
      "FROM offshore_importacoes WHERE id = ?",
    ).get(importada.importacaoId) as Record<string, string>;
    expect(linha.estado).toBe("concluida");
    expect(linha.snapshot_antes_json).toBeTruthy();
    expect(linha.snapshot_depois_json).toBeTruthy();
    expect(linha.snapshot_depois_json).toContain("FPSO Exemplo Um");
    banco().exec(
      "UPDATE offshore_importacoes SET snapshot_depois_json = NULL");
    const repetida = await pedir(
      "/api/inteligencia-offshore/importar/confirmar", {
        metodo: "POST", token: admin(),
        corpo: { importacaoId: importada.importacaoId, confirmado: true },
      });
    expect(repetida.status).toBe(409);
    expect(JSON.stringify(repetida.corpo)).toContain("snapshot");
  });

  it("edição entre conferir e confirmar bloqueia; cancelar encerra o preparo", async () => {
    await importar(baseSintetica());
    const id = dados((await listar()).corpo).ativos[0].id;
    const inicio = await pedir("/api/inteligencia-offshore/importar/iniciar", {
      metodo: "POST", token: admin(),
      corpo: { arquivoNome: "exemplo.xlsx", totalPartes: 1 },
    });
    const importacaoId = (inicio.corpo as unknown as { importacaoId: string })
      .importacaoId;
    await pedir("/api/inteligencia-offshore/importar/partes", {
      metodo: "POST", token: admin(),
      corpo: { importacaoId, numero: 0, bloco: baseSintetica() },
    });
    const conferencia = await pedir(
      "/api/inteligencia-offshore/importar/conferir",
      { metodo: "POST", token: admin(), corpo: { importacaoId } });
    const conferenciaHash = (conferencia.corpo as unknown as {
      conferenciaHash: string }).conferenciaHash;
    await pedir(`/api/inteligencia-offshore/ativos/${id}`, {
      metodo: "PATCH", token: admin(), corpo: { campo: "Editado Depois" },
    });
    const bloqueada = await pedir(
      "/api/inteligencia-offshore/importar/confirmar", {
        metodo: "POST", token: admin(),
        corpo: { importacaoId, confirmado: true, conferenciaHash,
          decisoesConflito: {
            [baseSintetica().ativos[0].chave]: "manter-hub" } },
      });
    expect(bloqueada.status).toBe(409);
    const linha = banco().prepare(
      "SELECT campo FROM offshore_ativos WHERE id = ?",
    ).get(id) as { campo: string };
    expect(linha.campo).toBe("Editado Depois");
    await pedir("/api/inteligencia-offshore/importar/cancelar", {
      metodo: "POST", token: admin(), corpo: { importacaoId },
    });
    const aposCancelar = await pedir(
      "/api/inteligencia-offshore/importar/confirmar", {
        metodo: "POST", token: admin(),
        corpo: { importacaoId, confirmado: true, conferenciaHash },
      });
    expect(aposCancelar.status).toBe(409);
  });

  it("duplicado planilha x manual entra na conferência e na fila", async () => {
    const manual = await pedir("/api/inteligencia-offshore/ativos", {
      metodo: "POST", token: admin(),
      corpo: { nome: "FPSO Exemplo Um", pais: "Brasil",
        operadora: "Operadora Manual", tipo: "FPSO" },
    });
    expect(manual.status).toBe(200);
    const importada = await importar(baseSintetica());
    expect(importada.confirmacao.status).toBe(200);
    expect(JSON.stringify(importada.conferencia.corpo))
      .toContain("Registro manual");
    const lista = dados((await listar()).corpo);
    expect(lista.resumo.duplicadosPendentes).toBe(1);
    expect(lista.ativos).toHaveLength(2);
  });

  it("mesclagem recalcula chave e reimportar a mesma planilha não desfaz", async () => {
    const gemeos = [
      { ...ativoSintetico("Fénix Exemplo", { sigla: "AAA1" }),
        chave: "sigla:brasil|aaa1" },
      { ...ativoSintetico("Fénix Exemplo",
          { sigla: "BBB1", operadora: "Outra Operadora" }),
        chave: "sigla:brasil|bbb1" },
    ];
    await importar(baseSintetica(gemeos));
    const lista = dados((await listar()).corpo);
    expect(lista.resumo.duplicadosPendentes).toBe(1);
    const principalId = (lista.ativos as unknown as
      { id: string; chave: string }[])
      .find((a) => a.chave === "sigla:brasil|aaa1")?.id;
    const mesclado = await pedir(
      `/api/inteligencia-offshore/duplicados/${lista.duplicados[0].id}/mesclar`,
      { metodo: "POST", token: admin(),
        corpo: { justificativa: "Mesma unidade, sigla corrigida",
          principalId,
          campos: { sigla: "secundario", operadora: "secundario" } } });
    expect(mesclado.status).toBe(200);
    const principal = banco().prepare(
      "SELECT chave, sigla, operadora, campos_manuais_json " +
      "FROM offshore_ativos WHERE mesclado_em_id IS NULL",
    ).get() as Record<string, string>;
    // Chave não troca: as duas identidades continuam casando.
    expect(principal.chave).toBe("sigla:brasil|aaa1");
    expect(principal.sigla).toBe("BBB1");
    expect(principal.operadora).toBe("Outra Operadora");
    expect(principal.campos_manuais_json).toContain("operadora");
    const secundario = banco().prepare(
      "SELECT chave, mesclado_em_id FROM offshore_ativos " +
      "WHERE mesclado_em_id IS NOT NULL",
    ).get() as Record<string, string>;
    expect(secundario.chave).toBe("sigla:brasil|bbb1");
    // Mesma planilha de novo: principal mantém a mesclagem.
    const reimportada = await importar(baseSintetica(gemeos), {
      decisoesConflito: { "sigla:brasil|bbb1": "manter-hub",
        "sigla:brasil|aaa1": "manter-hub" },
    });
    expect(reimportada.confirmacao.status).toBe(200);
    const depois = banco().prepare(
      "SELECT operadora, sigla FROM offshore_ativos " +
      "WHERE mesclado_em_id IS NULL",
    ).get() as Record<string, string>;
    expect(depois.operadora).toBe("Outra Operadora");
    expect(depois.sigla).toBe("BBB1");
    // Reimportar não ressuscita principal novo nem duplicado novo.
    const listaDepois = dados((await listar()).corpo);
    expect(listaDepois.resumo.ativosIndividuais).toBe(1);
    expect(listaDepois.resumo.duplicadosPendentes).toBe(0);
    const aindaMesclado = banco().prepare(
      "SELECT COUNT(*) AS total FROM offshore_ativos " +
      "WHERE mesclado_em_id IS NOT NULL",
    ).get() as { total: number };
    expect(aindaMesclado.total).toBe(1);
  });

  it("confiança da API não confirma complemento e edição recalcula", async () => {
    const ativo = ativoSintetico("FPSO Exemplo Um", {
      om: "Empresa O&M", proprietario: "Empresa Dona", helideck: "Sim",
      frictapeInstalada: "Sim", prioridadeSugerida: "A confirmar",
      confiancaRegistro: "Parcial",
    });
    await importar(baseSintetica([ativo]));
    const id = dados((await listar()).corpo).ativos[0].id;
    const detalhe = await pedir(`/api/inteligencia-offshore/ativos/${id}`,
      { token: admin() });
    const confiancas = (detalhe.corpo as unknown as {
      confiancas: { campo: string; nivel: string }[] }).confiancas;
    const nivel = (campo: string) =>
      confiancas.find((item) => item.campo === campo)?.nivel;
    expect(nivel("nome")).toBe("Parcialmente confirmado");
    for (const campo of ["om", "proprietario", "helideck",
      "frictapeInstalada"]) {
      expect(nivel(campo)).toBe("Parcialmente confirmado");
    }
    expect(nivel("prioridadeSugerida")).toBe("Não verificado");
    // Tirar a URL da fonte recalcula: nome de fonte sozinho não eleva.
    await pedir(`/api/inteligencia-offshore/ativos/${id}`, {
      metodo: "PATCH", token: admin(),
      corpo: { fonteUrl: "", confiancaRegistro: "" },
    });
    const depois = await pedir(`/api/inteligencia-offshore/ativos/${id}`,
      { token: admin() });
    const niveisDepois = (depois.corpo as unknown as {
      confiancas: { campo: string; nivel: string }[] }).confiancas;
    expect(niveisDepois.find((item) => item.campo === "nome")?.nivel)
      .toBe("Não verificado");
    expect(niveisDepois.find((item) => item.campo === "om")?.nivel)
      .toBe("Não verificado");
  });

  it("dono da importação, cancelar revertida e validações de edição", async () => {
    await pedir("/api/pessoas", {
      metodo: "POST", token: admin(),
      corpo: { nome: "Admin Dois", email: "admin2@exemplo.test",
        papel: "administrador" },
    });
    const admin2 = token("admin2@exemplo.test");
    const inicio = await pedir("/api/inteligencia-offshore/importar/iniciar", {
      metodo: "POST", token: admin(),
      corpo: { arquivoNome: "exemplo.xlsx", totalPartes: 1 },
    });
    const importacaoId = (inicio.corpo as unknown as { importacaoId: string })
      .importacaoId;
    // Outro admin não cancela o preparo alheio ao iniciar a dele.
    const inicioAlheio = await pedir(
      "/api/inteligencia-offshore/importar/iniciar", {
        metodo: "POST", token: admin2,
        corpo: { arquivoNome: "outra.xlsx", totalPartes: 1 },
      });
    expect(inicioAlheio.status).toBe(409);
    for (const rota of ["partes", "conferir", "confirmar", "cancelar"]) {
      const negado = await pedir(
        `/api/inteligencia-offshore/importar/${rota}`, {
          metodo: "POST", token: admin2,
          corpo: { importacaoId, numero: 0, bloco: {}, confirmado: true },
        });
      expect(negado.status).toBe(403);
    }
    const estado = banco().prepare(
      "SELECT estado FROM offshore_importacoes WHERE id = ?",
    ).get(importacaoId) as { estado: string };
    expect(estado.estado).toBe("preparando");
    await pedir("/api/inteligencia-offshore/importar/cancelar", {
      metodo: "POST", token: admin(), corpo: { importacaoId },
    });
    // Cancelar importação revertida não reescreve o estado.
    const importada = await importar(baseSintetica());
    await pedir("/api/inteligencia-offshore/importar/reverter", {
      metodo: "POST", token: admin(),
      corpo: { importacaoId: importada.importacaoId, confirmado: true },
    });
    const cancelada = await pedir(
      "/api/inteligencia-offshore/importar/cancelar", {
        metodo: "POST", token: admin(),
        corpo: { importacaoId: importada.importacaoId },
      });
    expect(JSON.stringify(cancelada.corpo)).toContain("revertida");
    const estadoFinal = banco().prepare(
      "SELECT estado FROM offshore_importacoes WHERE id = ?",
    ).get(importada.importacaoId) as { estado: string };
    expect(estadoFinal.estado).toBe("revertida");
  });

  it("edição valida ano, tipo de registro e nome; URL malformada é 400", async () => {
    await importar(baseSintetica());
    const id = dados((await listar()).corpo).ativos[0].id;
    for (const corpo of [{ anoInicio: 1800 }, { anoInicio: 2201 },
      { anosOperacao: 201 }, { anosOperacao: -1 },
      { tipoRegistro: "outro" }, { nome: "A confirmar" },
      { pais: "Não informado" }]) {
      const negado = await pedir(`/api/inteligencia-offshore/ativos/${id}`, {
        metodo: "PATCH", token: admin(), corpo,
      });
      expect(negado.status).toBe(400);
    }
    const manualNegado = await pedir("/api/inteligencia-offshore/ativos", {
      metodo: "POST", token: admin(),
      corpo: { nome: "Pendente", pais: "Brasil" },
    });
    expect(manualNegado.status).toBe(400);
    const malformada = await pedir(
      "/api/inteligencia-offshore/ativos/%E0%A4%A", { token: admin() });
    expect(malformada.status).toBe(400);
    // Contadores contam vazio e placeholder.
    await pedir(`/api/inteligencia-offshore/ativos/${id}`, {
      metodo: "PATCH", token: admin(),
      corpo: { frictapeInstalada: "", helideck: "Não informado",
        sigla: "A confirmar" },
    });
    const resumo = (dados((await listar()).corpo) as unknown as {
      resumo: { frictapeNaoVerificado: number;
        helideckNaoVerificado: number; semSigla: number } }).resumo;
    expect(resumo.frictapeNaoVerificado).toBe(1);
    expect(resumo.helideckNaoVerificado).toBe(1);
    expect(resumo.semSigla).toBe(1);
  });

  it("backup: referência órfã ou para item que não entra é inválida", async () => {
    await importar(baseSintetica());
    const pedirAdmin = (caminho: string, metodo = "GET",
      corpo?: Record<string, unknown>) =>
      pedir(caminho, { metodo, token: admin(), corpo });
    const exportado = await exportarBackupCompartilhado(pedirAdmin as never);
    if (!exportado.ok) throw new Error(exportado.aviso);
    const adulterado = JSON.parse(JSON.stringify(exportado.arquivo)) as
      typeof exportado.arquivo;
    const itens = adulterado.dados.inteligenciaOffshore;
    const clonar = (tabela: string) => {
      const item = itens.find((i) => i.tabela === tabela);
      if (!item) throw new Error(`${tabela} deveria estar no backup`);
      return JSON.parse(JSON.stringify(item)) as Record<string, unknown>;
    };
    let sequencia = 0;
    const novoId = () =>
      `00000000-0000-4000-8000-${String(++sequencia).padStart(12, "0")}`;
    const adicionar = (item: Record<string, unknown>) => {
      const registro = item.registro as Record<string, unknown>;
      registro.id = novoId();
      item.id = `${item.tabela}:${registro.id}`;
      itens.push(item as never);
      return registro;
    };
    // Confiança para ativo inexistente e com fonte órfã.
    const conf = clonar("offshore_campo_confianca");
    (conf.registro as Record<string, unknown>).entidade_id = "nao-existe";
    (conf.registro as Record<string, unknown>).fonte_id = "fonte-orfa";
    adicionar(conf);
    // Histórico com importação órfã.
    const hist = clonar("offshore_historico");
    (hist.registro as Record<string, unknown>).importacao_id = "imp-orfa";
    adicionar(hist);
    // Ativo mesclado em id órfão e com última importação órfã.
    const ativoOrfao = clonar("offshore_ativos");
    (ativoOrfao.registro as Record<string, unknown>).chave =
      "nome:brasil|orfao exemplo";
    (ativoOrfao.registro as Record<string, unknown>).nome = "Órfão Exemplo";
    (ativoOrfao.registro as Record<string, unknown>).mesclado_em_id =
      "principal-orfo";
    (ativoOrfao.registro as Record<string, unknown>).ultima_importacao_id =
      "imp-orfa";
    adicionar(ativoOrfao);
    // Cobertura com importação órfã.
    const cobertura = clonar("offshore_cobertura");
    (cobertura.registro as Record<string, unknown>).pais = "País Órfão";
    (cobertura.registro as Record<string, unknown>).ultima_importacao_id =
      "imp-orfa";
    adicionar(cobertura);
    // Duplicado com secundário órfão.
    const duplicado = clonar("offshore_campo_confianca");
    duplicado.tabela = "offshore_duplicados";
    duplicado.registro = {
      id: "", entidade_tipo: "ativo",
      principal_id: (itens.find((i) => i.tabela === "offshore_ativos")
        ?.registro as Record<string, unknown>).id,
      secundario_id: "secundario-orfo", motivo: "teste", estado: "pendente",
      decisao_json: null, justificativa: "", decidido_por: null,
      decidido_em: null, criado_em: "2027-01-02T00:00:00.000Z",
      atualizado_em: "2027-01-02T00:00:00.000Z",
    };
    adicionar(duplicado);
    // Referência a item diferente (chave única ocupada no banco, id
    // novo que não entra): a confiança que aponta para ele também é
    // órfã. O original sai do arquivo (continua no banco) para a chave
    // única não repetir dentro do próprio arquivo.
    const diferente = clonar("offshore_ativos");
    const indiceOriginal = itens.findIndex(
      (i) => i.tabela === "offshore_ativos");
    itens.splice(indiceOriginal, 1);
    const registroDiferente = adicionar(diferente);
    const confParaDiferente = clonar("offshore_campo_confianca");
    (confParaDiferente.registro as Record<string, unknown>).entidade_id =
      registroDiferente.id;
    (confParaDiferente.registro as Record<string, unknown>).campo =
      "campo-orfo";
    adicionar(confParaDiferente);

    const conferencia = await prepararRestauracao(
      adulterado, () => {}, pedirAdmin as never);
    if (!("restauracaoId" in conferencia)) throw new Error(conferencia.aviso);
    const totais = conferencia.conferencia.totais.inteligenciaOffshore;
    // 6 órfãos inválidos + 1 diferente; nenhum novo falso.
    expect(totais.invalidos).toBe(6);
    expect(totais.diferentes).toBe(1);
    expect(totais.novos).toBe(0);
    const confirmada = await confirmarRestauracao(
      conferencia.restauracaoId, false, pedirAdmin as never);
    expect(confirmada.ok).toBe(false);
    const orfaosNoBanco = banco().prepare(
      "SELECT COUNT(*) AS total FROM offshore_campo_confianca " +
      "WHERE entidade_id = 'nao-existe'",
    ).get() as { total: number };
    expect(orfaosNoBanco.total).toBe(0);
  });
  it("trava de remoção não é diluída por agregados", async () => {
    const individuais = ["Um", "Dois", "Três", "Quatro", "Cinco"]
      .map((sufixo) => ativoSintetico(`FPSO Exemplo ${sufixo}`));
    const agregados = Array.from({ length: 20 }, (_, indice) => ({
      ...ativoSintetico(
        `Lote ${indice} – mais de 70 plataformas (cadastro nominal pendente)`,
        { tipo: "Conjunto de plataformas" }),
      tipoRegistro: "agregado" as const,
    }));
    await importar(baseSintetica([...individuais, ...agregados]));
    // Remove 2 de 5 individuais (40%), só 2 de 25 no total.
    const reduzida = baseSintetica(
      [...individuais.slice(0, 3), ...agregados]);
    const bloqueada = await importar(reduzida);
    expect(bloqueada.confirmacao.status).toBe(409);
    const conferencia = (bloqueada.conferencia.corpo as unknown as {
      conferencia: { remocoes: { individuais: { removidos: number;
        antes: number } } } }).conferencia;
    expect(conferencia.remocoes.individuais)
      .toEqual({ removidos: 2, antes: 5 });
    expect((await importar(reduzida, { confirmacaoRemocao: true }))
      .confirmacao.status).toBe(200);
  });

  it("sigla preenchida e removida casa com o mesmo registro", async () => {
    await importar(baseSintetica());
    const idAntes = dados((await listar()).corpo).ativos[0].id;
    const comSigla = baseSintetica([
      ativoSintetico("FPSO Exemplo Um", { sigla: "FPEX1" }),
    ]);
    comSigla.ativos[0] = { ...comSigla.ativos[0],
      chave: "sigla:brasil|fpex1" };
    expect((await importar(comSigla)).confirmacao.status).toBe(200);
    let lista = dados((await listar()).corpo);
    expect(lista.resumo.ativosIndividuais).toBe(1);
    expect(lista.ativos[0].id).toBe(idAntes);
    expect(JSON.stringify(lista.ativos[0])).toContain("FPEX1");
    // Remover a sigla também não cria registro novo nem remove o atual.
    expect((await importar(baseSintetica())).confirmacao.status).toBe(200);
    lista = dados((await listar()).corpo);
    expect(lista.resumo.ativosIndividuais).toBe(1);
    expect(lista.ativos[0].id).toBe(idAntes);
  });

  it("via mesclado: diff contra principal, conflito só manual, manter-Hub aplica o resto", async () => {
    const gemeos = [
      { ...ativoSintetico("Fénix Exemplo", { sigla: "AAA1" }),
        chave: "sigla:brasil|aaa1" },
      { ...ativoSintetico("Fénix Exemplo",
          { sigla: "BBB1", operadora: "Outra Operadora" }),
        chave: "sigla:brasil|bbb1" },
    ];
    await importar(baseSintetica(gemeos));
    const lista = dados((await listar()).corpo);
    const principalId = (lista.ativos as unknown as
      { id: string; chave: string }[])
      .find((a) => a.chave === "sigla:brasil|aaa1")?.id;
    if (!principalId) throw new Error("principal não encontrado na lista");
    await pedir(
      `/api/inteligencia-offshore/duplicados/${lista.duplicados[0].id}/mesclar`,
      { metodo: "POST", token: admin(),
        corpo: { justificativa: "Mesma unidade", principalId,
          campos: { sigla: "secundario" } } });
    // Campo manual do principal depois da mesclagem.
    await pedir(`/api/inteligencia-offshore/ativos/${principalId}`, {
      metodo: "PATCH", token: admin(), corpo: { campo: "Campo Manual" },
    });
    // Planilha só com a linha mesclada: campo diverge do manual,
    // bacia (não manual) diverge do principal.
    const novaBase = baseSintetica([
      { ...gemeos[1], campo: "Campo Planilha", bacia: "Bacia Nova" },
    ]);
    const semDecisao = await importar(novaBase);
    expect(semDecisao.confirmacao.status).toBe(409);
    const conflitos = (semDecisao.conferencia.corpo as unknown as {
      conferencia: { conflitos: { conflitos: { campo: string;
        antes: string }[]; diferencas: { campo: string;
        antes: string }[] }[] } }).conferencia.conflitos;
    const camposConflito = conflitos[0].conflitos.map((d) => d.campo);
    expect(camposConflito).toContain("campo");
    expect(camposConflito).not.toContain("bacia");
    expect(conflitos[0].diferencas.find((d) => d.campo === "bacia")?.antes)
      .toBe("Santos");
    const decidida = await importar(novaBase, {
      decisoesConflito: { "sigla:brasil|bbb1": "manter-hub" },
    });
    expect(decidida.confirmacao.status).toBe(200);
    const linha = banco().prepare(
      "SELECT campo, bacia, sigla FROM offshore_ativos WHERE id = ?",
    ).get(principalId) as Record<string, string>;
    expect(linha.campo).toBe("Campo Manual");
    expect(linha.bacia).toBe("Bacia Nova");
    expect(linha.sigla).toBe("BBB1");
  });

  it("contadores contam preenchido sem evidência e comercial não vê duplicados", async () => {
    const ativo = ativoSintetico("FPSO Exemplo Um", {
      frictapeInstalada: "Sim", helideck: "Sim",
      fonteNome: "", fonteUrl: "",
    });
    await importar(baseSintetica([ativo, ...gemeosFenix()]));
    const resumoAdmin = (dados((await listar()).corpo) as unknown as {
      resumo: { frictapeNaoVerificado: number;
        helideckNaoVerificado: number; duplicadosPendentes: number } })
      .resumo;
    expect(resumoAdmin.duplicadosPendentes).toBeGreaterThan(0);
    // Gêmeos placeholder + preenchido sem fonte: os 3 não verificados.
    expect(resumoAdmin.frictapeNaoVerificado).toBe(3);
    expect(resumoAdmin.helideckNaoVerificado).toBe(3);
    const resumoComercial = (dados((await listar(como("comercial"))).corpo) as
      unknown as { resumo: { duplicadosPendentes: number } }).resumo;
    expect(resumoComercial.duplicadosPendentes).toBe(0);
  });

  it("manual grava ano, recusa desconhecido e enfileira todos os pares", async () => {
    await importar(baseSintetica(gemeosFenix()));
    const desconhecido = await pedir("/api/inteligencia-offshore/ativos", {
      metodo: "POST", token: admin(),
      corpo: { nome: "FPSO Novo", pais: "Brasil", campoInventado: "x" },
    });
    expect(desconhecido.status).toBe(400);
    const manual = await pedir("/api/inteligencia-offshore/ativos", {
      metodo: "POST", token: admin(),
      corpo: { nome: "Fénix Exemplo", pais: "Brasil", anoInicio: 2019,
        anosOperacao: 7, frictapeAno: "2021" },
    });
    expect(manual.status).toBe(200);
    const linha = banco().prepare(
      "SELECT ano_inicio, anos_operacao, frictape_ano " +
      "FROM offshore_ativos WHERE chave LIKE 'manual:%'",
    ).get() as Record<string, number | string>;
    expect(linha.ano_inicio).toBe(2019);
    expect(linha.anos_operacao).toBe(7);
    expect(linha.frictape_ano).toBe("2021");
    // Par gêmeo original + manual x cada gêmeo = 3 pendentes.
    expect(dados((await listar()).corpo).resumo.duplicadosPendentes)
      .toBe(3);
  });

  it("edição cria duplicado na fila, pré-condição e justificativa placeholder", async () => {
    const dois = [
      { ...ativoSintetico("FPSO Um", { sigla: "AAA1" }),
        chave: "sigla:brasil|aaa1" },
      { ...ativoSintetico("FPSO Dois", { sigla: "BBB1" }),
        chave: "sigla:brasil|bbb1" },
    ];
    await importar(baseSintetica(dois));
    const lista = dados((await listar()).corpo);
    const alvo = lista.ativos.find((a) => a.nome === "FPSO Dois");
    if (!alvo) throw new Error("alvo deveria existir");
    const desatualizada = await pedir(
      `/api/inteligencia-offshore/ativos/${alvo.id}`, {
        metodo: "PATCH", token: admin(),
        corpo: { campo: "Outro", atualizadoEmEsperado: "2000-01-01" },
      });
    expect(desatualizada.status).toBe(409);
    const placeholder = await pedir(
      `/api/inteligencia-offshore/ativos/${alvo.id}`, {
        metodo: "PATCH", token: como("comercial"),
        corpo: { prioridadeManual: "Alta",
          justificativaManual: "A confirmar" },
      });
    expect(placeholder.status).toBe(400);
    const editado = await pedir(
      `/api/inteligencia-offshore/ativos/${alvo.id}`, {
        metodo: "PATCH", token: admin(), corpo: { nome: "FPSO Um" },
      });
    expect(editado.status).toBe(200);
    expect(dados((await listar()).corpo).resumo.duplicadosPendentes)
      .toBe(1);
  });

  it("parte após cancelar e cancelar concluída não fingem sucesso", async () => {
    const inicio = await pedir("/api/inteligencia-offshore/importar/iniciar", {
      metodo: "POST", token: admin(),
      corpo: { arquivoNome: "exemplo.xlsx", totalPartes: 1 },
    });
    const importacaoId = (inicio.corpo as unknown as {
      importacaoId: string }).importacaoId;
    await pedir("/api/inteligencia-offshore/importar/cancelar", {
      metodo: "POST", token: admin(), corpo: { importacaoId },
    });
    const parte = await pedir("/api/inteligencia-offshore/importar/partes", {
      metodo: "POST", token: admin(),
      corpo: { importacaoId, numero: 0, bloco: baseSintetica() },
    });
    expect(parte.status).toBe(409);
    const importada = await importar(baseSintetica());
    const cancelarConcluida = await pedir(
      "/api/inteligencia-offshore/importar/cancelar", {
        metodo: "POST", token: admin(),
        corpo: { importacaoId: importada.importacaoId },
      });
    expect(JSON.stringify(cancelarConcluida.corpo)).toContain("concluida");
    // snapshot_antes é o estado anterior, montado no batch.
    const segunda = await importar(baseSintetica([
      ativoSintetico("FPSO Exemplo Dois"),
    ]), { confirmacaoRemocao: true });
    const linha = banco().prepare(
      "SELECT snapshot_antes_json FROM offshore_importacoes WHERE id = ?",
    ).get(segunda.importacaoId) as { snapshot_antes_json: string };
    expect(linha.snapshot_antes_json).toContain("FPSO Exemplo Um");
    expect(linha.snapshot_antes_json).not.toContain("FPSO Exemplo Dois");
  });

  it("elemento nulo na base é 400 na conferência, não 500", async () => {
    const inicio = await pedir("/api/inteligencia-offshore/importar/iniciar", {
      metodo: "POST", token: admin(),
      corpo: { arquivoNome: "exemplo.xlsx", totalPartes: 1 },
    });
    const importacaoId = (inicio.corpo as unknown as {
      importacaoId: string }).importacaoId;
    await pedir("/api/inteligencia-offshore/importar/partes", {
      metodo: "POST", token: admin(),
      corpo: { importacaoId, numero: 0,
        bloco: { ativos: [null], projetos: [], cobertura: [] } },
    });
    const conferencia = await pedir(
      "/api/inteligencia-offshore/importar/conferir",
      { metodo: "POST", token: admin(), corpo: { importacaoId } });
    expect(conferencia.status).toBe(400);
  });

  it("backup: ciclo de mesclado é inválido e chave única não colide por separador", async () => {
    await importar(baseSintetica());
    const pedirAdmin = (caminho: string, metodo = "GET",
      corpo?: Record<string, unknown>) =>
      pedir(caminho, { metodo, token: admin(), corpo });
    const exportado = await exportarBackupCompartilhado(pedirAdmin as never);
    if (!exportado.ok) throw new Error(exportado.aviso);
    const adulterado = JSON.parse(JSON.stringify(exportado.arquivo)) as
      typeof exportado.arquivo;
    const itens = adulterado.dados.inteligenciaOffshore;
    const ativoItem = itens.find((i) => i.tabela === "offshore_ativos");
    const fonteItem = itens.find((i) => i.tabela === "offshore_fontes");
    if (!ativoItem || !fonteItem) throw new Error("itens deveriam existir");
    let sequencia = 100;
    const clonarComId = (item: Record<string, unknown>) => {
      const copia = JSON.parse(JSON.stringify(item)) as
        Record<string, unknown>;
      const registro = copia.registro as Record<string, unknown>;
      registro.id = `00000000-0000-4000-8000-${
        String(++sequencia).padStart(12, "0")}`;
      copia.id = `${copia.tabela}:${registro.id}`;
      itens.push(copia as never);
      return registro;
    };
    // Ciclo A -> B -> A, ambos inativos mesclados.
    const cicloA = clonarComId(ativoItem as never);
    const cicloB = clonarComId(ativoItem as never);
    cicloA.chave = "nome:brasil|ciclo a";
    cicloA.nome = "Ciclo A";
    cicloA.nome_norm = "ciclo a";
    cicloA.ativo = 0;
    cicloA.mesclado_em_id = cicloB.id;
    cicloB.chave = "nome:brasil|ciclo b";
    cicloB.nome = "Ciclo B";
    cicloB.nome_norm = "ciclo b";
    cicloB.ativo = 0;
    cicloB.mesclado_em_id = cicloA.id;
    // Fontes que colidiriam com chave "nome|url" ingênua.
    const fonteA = clonarComId(fonteItem as never);
    fonteA.nome = "Fonte|A";
    fonteA.url = "https://exemplo.test/c";
    fonteA.tipo = "setorial";
    const fonteB = clonarComId(fonteItem as never);
    fonteB.nome = "Fonte";
    fonteB.url = "https://exemplo.test/a|c";
    fonteB.tipo = "setorial";
    const conferencia = await prepararRestauracao(
      adulterado, () => {}, pedirAdmin as never);
    if (!("restauracaoId" in conferencia)) throw new Error(conferencia.aviso);
    const totais = conferencia.conferencia.totais.inteligenciaOffshore;
    expect(totais.invalidos).toBe(2);
    expect(totais.novos).toBe(2);
  });


  it("comercial salva com atualizadoEmEsperado e edição repetida não grava", async () => {
    await importar(baseSintetica());
    const lista = dados((await listar()).corpo) as unknown as {
      ativos: { id: string; atualizadoEm: string }[] };
    const ativo = lista.ativos[0];
    const ok = await pedir(
      `/api/inteligencia-offshore/ativos/${ativo.id}`, {
        metodo: "PATCH", token: como("comercial"),
        corpo: { prioridadeManual: "Alta",
          justificativaManual: "Confirmar com a operadora o helideck",
          atualizadoEmEsperado: ativo.atualizadoEm },
      });
    expect(ok.status).toBe(200);
    const historicoAntes = (banco().prepare(
      "SELECT COUNT(*) AS total FROM offshore_historico").get() as
      { total: number }).total;
    const repetida = await pedir(
      `/api/inteligencia-offshore/ativos/${ativo.id}`, {
        metodo: "PATCH", token: admin(),
        corpo: { campo: "Campo Concorrente",
          atualizadoEmEsperado: ativo.atualizadoEm },
      });
    expect(repetida.status).toBe(409);
    const historicoDepois = (banco().prepare(
      "SELECT COUNT(*) AS total FROM offshore_historico").get() as
      { total: number }).total;
    expect(historicoDepois).toBe(historicoAntes);
  });

  it("reimportação de 103 ativos e poda de snapshot antigo", async () => {
    const muitos = Array.from({ length: 103 }, (_, indice) =>
      ativoSintetico(`FPSO Exemplo ${indice}`));
    const primeira = await importar(baseSintetica(muitos));
    expect(primeira.confirmacao.status).toBe(200);
    const segunda = await importar(baseSintetica(muitos));
    expect(segunda.confirmacao.status).toBe(200);
    const linhas = banco().prepare(
      `SELECT id, snapshot_antes_json, snapshot_depois_json
       FROM offshore_importacoes WHERE estado = 'concluida'`).all() as
      { id: string; snapshot_antes_json: string | null;
        snapshot_depois_json: string | null }[];
    const antiga = linhas.find((linha) =>
      linha.id === primeira.importacaoId);
    const atual = linhas.find((linha) =>
      linha.id === segunda.importacaoId);
    expect(antiga?.snapshot_antes_json).toBeNull();
    expect(antiga?.snapshot_depois_json).toBeNull();
    expect(atual?.snapshot_depois_json).toContain("FPSO Exemplo 102");
    // Snapshot preserva colunas nulas (json_patch apagaria).
    expect(atual?.snapshot_depois_json).toContain('"mesclado_em_id":null');
  });

  it("parte e confirmação durante confirmando são recusadas", async () => {
    const inicio = await pedir("/api/inteligencia-offshore/importar/iniciar", {
      metodo: "POST", token: admin(),
      corpo: { arquivoNome: "exemplo.xlsx", totalPartes: 1 },
    });
    const importacaoId = (inicio.corpo as unknown as {
      importacaoId: string }).importacaoId;
    await pedir("/api/inteligencia-offshore/importar/partes", {
      metodo: "POST", token: admin(),
      corpo: { importacaoId, numero: 0, bloco: baseSintetica() },
    });
    banco().exec(
      `UPDATE offshore_importacoes SET estado = 'confirmando'
       WHERE id = '${importacaoId}'`);
    const parte = await pedir(
      "/api/inteligencia-offshore/importar/partes", {
        metodo: "POST", token: admin(),
        corpo: { importacaoId, numero: 0,
          bloco: baseSintetica([ativoSintetico("FPSO Trocado")]) },
      });
    expect(parte.status).toBe(409);
    const confirmar = await pedir(
      "/api/inteligencia-offshore/importar/confirmar", {
        metodo: "POST", token: admin(),
        corpo: { importacaoId, confirmado: true, conferenciaHash: "x" },
      });
    expect(confirmar.status).toBe(409);
  });

  it("dois aliases do mesmo principal encadeiam na importação", async () => {
    await importar(baseSintetica([ativoSintetico("FPSO Principal")]));
    const principalId = dados((await listar()).corpo).ativos[0].id;
    for (const [sufixo, nome] of [["a", "Alias Um"], ["b", "Alias Dois"]]) {
      banco().exec(
        `INSERT INTO offshore_ativos
           (id, chave, tipo_registro, nome, nome_norm, pais, campo,
            operadora, operadora_norm, tipo, tipo_norm, status,
            status_grupo, ativo, mesclado_em_id, criado_em, atualizado_em)
         VALUES ('alias-${sufixo}', 'nome:brasil|${nome.toLowerCase()}',
           'ativo', '${nome}', '${nome.toLowerCase()}', 'Brasil',
           'Campo Exemplo', 'Operadora Exemplo', 'operadora exemplo',
           'FPSO', 'FPSO', 'Em operação', 'Em operação', 0,
           '${principalId}', '2027-01-02T00:00:00.000Z',
           '2027-01-02T00:00:00.000Z')`);
    }
    const base = baseSintetica([
      ativoSintetico("Alias Um", { campo: "Campo A" }),
      ativoSintetico("Alias Dois", { campo: "Campo B" }),
    ]);
    const resultado = await importar(base, {
      decisoesConflito: {
        [base.ativos[0].chave]: "usar-planilha",
        [base.ativos[1].chave]: "usar-planilha",
      },
    });
    expect(resultado.confirmacao.status).toBe(200);
    const principal = banco().prepare(
      "SELECT campo FROM offshore_ativos WHERE id = ?").get(principalId) as
      { campo: string };
    expect(principal.campo).toBe("Campo B");
    const historico = banco().prepare(
      `SELECT COUNT(*) AS total FROM offshore_historico
       WHERE entidade_id = ? AND depois LIKE '%via registro mesclado%'`)
      .get(principalId) as { total: number };
    expect(historico.total).toBe(2);
  });

  it("principal inativo de mesclado é conflito acionável", async () => {
    await importar(baseSintetica([ativoSintetico("FPSO Principal")]));
    const principalId = dados((await listar()).corpo).ativos[0].id;
    banco().exec(
      `INSERT INTO offshore_ativos
         (id, chave, tipo_registro, nome, nome_norm, pais, campo,
          operadora, operadora_norm, tipo, tipo_norm, status,
          status_grupo, ativo, mesclado_em_id, criado_em, atualizado_em)
       VALUES ('alias-x', 'nome:brasil|alias um', 'ativo', 'Alias Um',
         'alias um', 'Brasil', 'Campo Exemplo', 'Operadora Exemplo',
         'operadora exemplo', 'FPSO', 'FPSO', 'Em operação',
         'Em operação', 0, '${principalId}',
         '2027-01-02T00:00:00.000Z', '2027-01-02T00:00:00.000Z');
       UPDATE offshore_ativos SET ativo = 0 WHERE id = '${principalId}'`);
    const base = baseSintetica([
      ativoSintetico("Alias Um", { campo: "Campo Novo" })]);
    const manter = await importar(base, {
      decisoesConflito: { [base.ativos[0].chave]: "manter-hub" },
    });
    expect(manter.confirmacao.status).toBe(200);
    let principal = banco().prepare(
      "SELECT ativo, campo FROM offshore_ativos WHERE id = ?")
      .get(principalId) as { ativo: number; campo: string };
    expect(principal.ativo).toBe(0);
    expect(principal.campo).toBe("Campo Exemplo");
    const usar = await importar(base, {
      decisoesConflito: { [base.ativos[0].chave]: "usar-planilha" },
    });
    expect(usar.confirmacao.status).toBe(200);
    principal = banco().prepare(
      "SELECT ativo, campo FROM offshore_ativos WHERE id = ?")
      .get(principalId) as { ativo: number; campo: string };
    expect(principal.ativo).toBe(1);
    expect(principal.campo).toBe("Campo Novo");
  });

  it("empate de reconciliação não herda e manter-Hub não cria", async () => {
    await importar(baseSintetica(gemeosFenix()));
    const base = baseSintetica([
      ativoSintetico("Fénix Exemplo",
        { operadora: "Terceira Operadora", tipo: "Semissubmersível" })]);
    const resultado = await importar(base, {
      decisoesConflito: { [base.ativos[0].chave]: "manter-hub" },
    });
    expect(resultado.confirmacao.status).toBe(200);
    const total = banco().prepare(
      "SELECT COUNT(*) AS total FROM offshore_ativos").get() as
      { total: number };
    expect(total.total).toBe(2);
    expect(dados((await listar()).corpo).resumo.ativosIndividuais).toBe(2);
  });

  it("sigla e país corrigidos reconciliam com o mesmo registro", async () => {
    await importar(baseSintetica([
      { ...ativoSintetico("FPSO Exemplo Um", { sigla: "ABC1" }),
        chave: "sigla:brasil|abc1" }]));
    const idAntes = dados((await listar()).corpo).ativos[0].id;
    const corrigida = baseSintetica([
      ativoSintetico("FPSO Exemplo Um", { sigla: "XYZ9" })]);
    corrigida.ativos[0] = { ...corrigida.ativos[0],
      chave: "sigla:brasil|xyz9" };
    expect((await importar(corrigida)).confirmacao.status).toBe(200);
    expect(dados((await listar()).corpo).ativos[0].id).toBe(idAntes);
    const outroPais = baseSintetica([
      { ...ativoSintetico("FPSO Exemplo Um", { sigla: "XYZ9" }),
        pais: "Argentina", chave: "sigla:argentina|xyz9" }]);
    expect((await importar(outroPais)).confirmacao.status).toBe(200);
    const lista = dados((await listar()).corpo);
    expect(lista.ativos).toHaveLength(1);
    expect(lista.ativos[0].id).toBe(idAntes);
  });

  it("colisão de edição enfileira, rejeitado reabre e reativar reavalia", async () => {
    await importar(baseSintetica([
      ativoSintetico("FPSO Um"), ativoSintetico("FPSO Dois")]));
    const ativos = dados((await listar()).corpo).ativos;
    const um = ativos.find((a) => a.nome === "FPSO Um");
    const dois = ativos.find((a) => a.nome === "FPSO Dois");
    if (!um || !dois) throw new Error("ativos deveriam existir");
    const colisao = await pedir(
      `/api/inteligencia-offshore/ativos/${dois.id}`, {
        metodo: "PATCH", token: admin(), corpo: { nome: "FPSO Um" },
      });
    expect(colisao.status).toBe(409);
    expect(dados((await listar()).corpo).resumo.duplicadosPendentes)
      .toBe(1);
    const duplicadoId = dados((await listar()).corpo).duplicados[0].id;
    await pedir(
      `/api/inteligencia-offshore/duplicados/${duplicadoId}/rejeitar`, {
        metodo: "POST", token: admin(),
        corpo: { justificativa: "São unidades distintas" },
      });
    expect(dados((await listar()).corpo).resumo.duplicadosPendentes)
      .toBe(0);
    // Identidade muda (sigla dos dois): par rejeitado reabre.
    await pedir(`/api/inteligencia-offshore/ativos/${um.id}`, {
      metodo: "PATCH", token: admin(), corpo: { sigla: "ABC-1" },
    });
    await pedir(`/api/inteligencia-offshore/ativos/${dois.id}`, {
      metodo: "PATCH", token: admin(), corpo: { sigla: "ABC1" },
    });
    expect(dados((await listar()).corpo).resumo.duplicadosPendentes)
      .toBe(1);
  });

  it("agregado forçado em manual e edição; fonte indivisível", async () => {
    const manual = await pedir("/api/inteligencia-offshore/ativos", {
      metodo: "POST", token: admin(),
      corpo: { nome: "Conjunto de FPSOs Exemplo", pais: "Brasil",
        tipo: "FPSO", tipoRegistro: "ativo" },
    });
    expect(manual.status).toBe(200);
    const manualId = (manual.corpo as unknown as { id: string }).id;
    const linhaManual = banco().prepare(
      "SELECT tipo_registro FROM offshore_ativos WHERE id = ?")
      .get(manualId) as { tipo_registro: string };
    expect(linhaManual.tipo_registro).toBe("agregado");

    const gemeos = gemeosFenix();
    gemeos[1] = { ...gemeos[1], fonteNome: "Fonte Secundária",
      fonteUrl: "https://exemplo.test/fonte" };
    const chavesGemeos = chavesEsperadasAtivos(gemeos);
    gemeos[0] = { ...gemeos[0], chave: chavesGemeos[0] };
    gemeos[1] = { ...gemeos[1], chave: chavesGemeos[1] };
    expect((await importar(baseSintetica(gemeos)))
      .confirmacao.status).toBe(200);
    const duplicadoId = dados((await listar()).corpo).duplicados[0].id;
    const divergente = await pedir(
      `/api/inteligencia-offshore/duplicados/${duplicadoId}/mesclar`, {
        metodo: "POST", token: admin(),
        corpo: { justificativa: "Mesma unidade",
          campos: { fonte_nome: "principal", fonte_url: "secundario" } },
      });
    expect(divergente.status).toBe(400);
    const mesclado = await pedir(
      `/api/inteligencia-offshore/duplicados/${duplicadoId}/mesclar`, {
        metodo: "POST", token: admin(),
        corpo: { justificativa: "Mesma unidade",
          campos: { fonte_url: "secundario" } },
      });
    expect(mesclado.status).toBe(200);
    const principal = banco().prepare(
      `SELECT fonte_nome, fonte_url FROM offshore_ativos
       WHERE mesclado_em_id IS NULL AND nome LIKE 'Fénix%'`).get() as
      { fonte_nome: string; fonte_url: string };
    expect(principal.fonte_nome).toBe("Fonte Secundária");
    expect(principal.fonte_url).toBe("https://exemplo.test/fonte");
  });

  it("trava de remoção desconta protegido manter-Hub", async () => {
    const cinco = ["Um", "Dois", "Três", "Quatro", "Cinco"]
      .map((sufixo) => ativoSintetico(`FPSO Exemplo ${sufixo}`));
    await importar(baseSintetica(cinco));
    const protegido = dados((await listar()).corpo).ativos
      .find((ativo) => ativo.nome === "FPSO Exemplo Quatro");
    if (!protegido) throw new Error("protegido deveria existir");
    await pedir(`/api/inteligencia-offshore/ativos/${protegido.id}`, {
      metodo: "PATCH", token: admin(), corpo: { ativo: false },
    });
    await pedir(`/api/inteligencia-offshore/ativos/${protegido.id}`, {
      metodo: "PATCH", token: admin(), corpo: { ativo: true },
    });
    const resultado = await importar(baseSintetica(cinco.slice(0, 3)), {
      decisoesConflito: {
        [cinco[3].chave]: "manter-hub",
      },
    });
    expect(resultado.confirmacao.status).toBe(200);
    expect(dados((await listar()).corpo).resumo.ativosIndividuais).toBe(4);
  });

  it("backup: derivado inválido, cobertura canônica e autores offshore", async () => {
    await importar(baseSintetica());
    const pedirAdmin = (caminho: string, metodo = "GET",
      corpo?: Record<string, unknown>) =>
      pedir(caminho, { metodo, token: admin(), corpo });
    const exportado = await exportarBackupCompartilhado(pedirAdmin as never);
    if (!exportado.ok) throw new Error(exportado.aviso);
    const adminId = (banco().prepare(
      "SELECT id FROM pessoas WHERE email = 'admin@exemplo.test'")
      .get() as { id: string }).id;
    expect(exportado.arquivo.dados.autores.map((autor) => autor.id))
      .toContain(adminId);
    const adulterado = JSON.parse(JSON.stringify(exportado.arquivo)) as
      typeof exportado.arquivo;
    const itens = adulterado.dados.inteligenciaOffshore;
    const cobertura = itens.find((i) => i.tabela === "offshore_cobertura");
    const ativoItem = itens.find((i) => i.tabela === "offshore_ativos");
    if (!cobertura || !ativoItem) throw new Error("itens deveriam existir");
    const coberturaBr = JSON.parse(JSON.stringify(cobertura)) as
      Record<string, unknown>;
    (coberturaBr.registro as Record<string, unknown>).id =
      "00000000-0000-4000-8000-000000000101";
    (coberturaBr.registro as Record<string, unknown>).pais = "BR";
    coberturaBr.id =
      `offshore_cobertura:${(coberturaBr.registro as Record<string, unknown>).id}`;
    // Original sai do arquivo (continua no banco) para a chave única
    // canônica não repetir dentro do próprio arquivo.
    itens.splice(itens.indexOf(cobertura), 1);
    itens.push(coberturaBr as never);
    const derivado = JSON.parse(JSON.stringify(ativoItem)) as
      Record<string, unknown>;
    (derivado.registro as Record<string, unknown>).id =
      "00000000-0000-4000-8000-000000000102";
    (derivado.registro as Record<string, unknown>).chave =
      "nome:brasil|derivado errado";
    (derivado.registro as Record<string, unknown>).nome_norm = "errado";
    derivado.id =
      `offshore_ativos:${(derivado.registro as Record<string, unknown>).id}`;
    itens.push(derivado as never);
    const conferencia = await prepararRestauracao(
      adulterado, () => {}, pedirAdmin as never);
    if (!("restauracaoId" in conferencia)) throw new Error(conferencia.aviso);
    const totais = conferencia.conferencia.totais.inteligenciaOffshore;
    expect(totais.diferentes).toBe(1);
    expect(totais.invalidos).toBe(1);
    expect(totais.novos).toBe(0);
  });
});
