import { generateKeyPairSync, createSign, randomUUID } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import worker from "../worker/index";
import { cookieSessaoTeste, emailDoTokenTeste } from "./sessao-teste";
import type { BaseOffshore } from "../src/domain/inteligenciaOffshore";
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
      const comando = banco.prepare(sql);
      let valores: unknown[] = [];
      const stmt = {
        bind(...novos: unknown[]) { valores = novos; return stmt; },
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
    chave: `nome|brasil|${nome.toLowerCase()}|operadora exemplo|fpso`,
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

function baseSintetica(ativos = [ativoSintetico("FPSO Exemplo Um")]): BaseOffshore {
  return {
    dataReferencia: "01/01/2027",
    metodologia: [{ chave: "Limitação importante", valor: "Base em construção" }],
    ativos,
    projetos: [{
      chave: "projeto|brasil|projeto exemplo", nome: "Projeto Exemplo",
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
    const confirmacao = await pedir(
      "/api/inteligencia-offshore/importar/confirmar", {
        metodo: "POST", token: admin(),
        corpo: { importacaoId, confirmado: true, ...extras },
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
    expect(dados((await listar()).corpo).resumo.ativosIndividuais).toBe(0);

    const confirmado = await pedir(
      "/api/inteligencia-offshore/importar/confirmar", {
        metodo: "POST", token: admin(),
        corpo: { importacaoId, confirmado: true },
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
    expect(JSON.stringify(detalhe.corpo)).toContain("importado-alterado");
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
    const gemeos = [
      ativoSintetico("Fénix Exemplo"),
      { ...ativoSintetico("Fénix Exemplo"),
        chave: "nome|brasil|fenix exemplo|outra operadora|plataforma fixa",
        operadora: "Outra Operadora", tipo: "Plataforma fixa" },
    ];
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
});
