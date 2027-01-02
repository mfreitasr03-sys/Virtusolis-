import { randomUUID } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { beforeEach, describe, expect, it, vi } from "vitest";
import worker from "../worker/index";
import { cookieSessaoTeste } from "./sessao-teste";
import {
  confirmarRestauracao, exportarBackupCompartilhado, prepararRestauracao,
} from "../src/components/backupCompartilhado";

function criarAmbiente() {
  const banco = new DatabaseSync(":memory:");
  for (const arquivo of readdirSync("migrations").sort()) {
    banco.exec(readFileSync(`migrations/${arquivo}`, "utf8"));
  }
  const controle = { falharBatch: false };
  const db = {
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
          return { meta: { changes: Number(r.changes), rows_written: Number(r.changes) } };
        },
        executar() {
          const r = comando.run(...(valores as never[]));
          return { meta: { changes: Number(r.changes), rows_written: Number(r.changes) } };
        },
      };
      return stmt;
    },
    async batch(statements: { executar(): { meta: { changes: number } } }[]) {
      banco.exec("BEGIN");
      try {
        const resultados = [];
        for (const [indice, stmt] of statements.entries()) {
          resultados.push(stmt.executar());
          if (controle.falharBatch && indice === 0) {
            throw new Error("falha simulada no meio da importação");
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
    ACCESS_TEAM_DOMAIN: "equipe-exemplo.cloudflareaccess.com",
    ACCESS_AUD: "0123456789abcdef".repeat(4),
    PRIMEIRO_ADMIN_EMAIL: "admin@exemplo.test",
    TOTP_CHAVE_CIFRAGEM: "chave-de-teste-totp-com-mais-de-32-caracteres",
    ACCESS_CERTS_URL: `http://127.0.0.1:3101/certs?caso=${randomUUID()}`,
  };
  async function pedir(
    caminho: string,
    opcoes: { metodo?: string; email?: string; corpo?: unknown } = {},
  ) {
    const resposta = await worker.fetch(new Request(
      `https://sistema.exemplo.test${caminho}`,
      {
        method: opcoes.metodo ?? "GET",
        headers: {
          ...(opcoes.email
            ? { cookie: cookieSessaoTeste(banco, opcoes.email, "admin@exemplo.test") }
            : {}),
          ...(opcoes.corpo !== undefined
            ? { "content-type": "application/json", origin: "https://sistema.exemplo.test" }
            : {}),
        },
        body: opcoes.corpo !== undefined ? JSON.stringify(opcoes.corpo) : undefined,
      },
    ), env as never);
    return { status: resposta.status, corpo: await resposta.json() as Record<string, never> };
  }
  return { banco, controle, pedir };
}

type Ambiente = ReturnType<typeof criarAmbiente>;
const ADMIN = "admin@exemplo.test";
const planilha = (nome = "FPSO Exemplo") => ({
  ativos: [{
    linha: 2,
    dados: {
      ID: "ativo-1", País: "Brasil", "Unidade / nome comercial": nome,
      "Operador do campo / ativo": "Operadora Exemplo",
      "Confiança do registro": "Texto da planilha",
      "Fonte principal": "Fonte Exemplo",
      "Prioridade comercial sugerida": "Alta",
      "Justificativa da prioridade": "Sugerida na planilha",
      "Próxima ação comercial": "Validar helideck",
    },
  }],
  projetos: [{
    linha: 2,
    dados: {
      ID: "projeto-1", País: "Guiana", "Projeto / unidade": "Projeto Exemplo",
      Operador: "Operadora Exemplo", Status: "Em construção",
    },
  }],
});

describe("inteligência offshore enxuta", () => {
  let ambiente: Ambiente;
  beforeEach(async () => {
    vi.stubGlobal("fetch", vi.fn(async () =>
      new Response(JSON.stringify({ keys: [] }), { status: 200 })));
    ambiente = criarAmbiente();
    await ambiente.pedir("/api/eu", { email: ADMIN });
    for (const [nome, papel] of [
      ["diretora", "diretora"], ["comercial", "comercial"],
      ["procurement", "procurement"], ["processos", "processos"],
      ["estagiaria", "estagiaria"],
    ]) {
      const resposta = await ambiente.pedir("/api/pessoas", {
        metodo: "POST", email: ADMIN,
        corpo: { nome, email: `${nome}@exemplo.test`, papel },
      });
      expect(resposta.status).toBe(201);
    }
  });

  it("nega acesso por perfil e só comercial edita campos manuais", async () => {
    for (const nome of ["procurement", "processos", "estagiaria"]) {
      const resposta = await ambiente.pedir("/api/inteligencia-offshore", {
        email: `${nome}@exemplo.test`,
      });
      expect(resposta.status).toBe(403);
      expect(JSON.stringify(resposta.corpo)).not.toContain("registros");
    }
    const importada = await ambiente.pedir("/api/inteligencia-offshore/confirmar", {
      metodo: "POST", email: ADMIN, corpo: planilha(),
    });
    expect(importada.status).toBe(200);
    const diretora = await ambiente.pedir("/api/inteligencia-offshore", {
      email: "diretora@exemplo.test",
    });
    expect(diretora.status).toBe(200);
    const edicaoDiretora = await ambiente.pedir("/api/inteligencia-offshore/ativo-1", {
      metodo: "PATCH", email: "diretora@exemplo.test",
      corpo: { prioridade: "Baixa", justificativa: "", proximaAcao: "", observacoes: "" },
    });
    expect(edicaoDiretora.status).toBe(403);
    const edicaoComercial = await ambiente.pedir("/api/inteligencia-offshore/ativo-1", {
      metodo: "PATCH", email: "comercial@exemplo.test",
      corpo: {
        prioridade: "Média", justificativa: "Manual", proximaAcao: "Ligar",
        observacoes: "Nota manual",
      },
    });
    expect(edicaoComercial.status).toBe(200);
    const importarComercial = await ambiente.pedir("/api/inteligencia-offshore/previa", {
      metodo: "POST", email: "comercial@exemplo.test", corpo: planilha(),
    });
    expect(importarComercial.status).toBe(403);
  });

  it("prévia conta novos, alterados e ausentes sem gravar nem apagar", async () => {
    await ambiente.pedir("/api/inteligencia-offshore/confirmar", {
      metodo: "POST", email: ADMIN, corpo: planilha(),
    });
    const previa = await ambiente.pedir("/api/inteligencia-offshore/previa", {
      metodo: "POST", email: ADMIN,
      corpo: { ativos: planilha("FPSO Alterado").ativos, projetos: [] },
    });
    expect(previa.status).toBe(200);
    expect((previa.corpo as never as { previa: unknown }).previa).toMatchObject({
      novos: 0, alterados: 1, ausentes: 1, inalterados: 0,
    });
    const lista = await ambiente.pedir("/api/inteligencia-offshore", { email: ADMIN });
    const registros = (lista.corpo as never as { registros: { dados: Record<string, string> }[] }).registros;
    expect(registros).toHaveLength(2);
    expect(JSON.stringify(registros)).toContain("FPSO Exemplo");
  });

  it("ID ausente ou repetido recusa tudo e mostra as linhas", async () => {
    const semId = planilha();
    delete (semId.ativos[0].dados as Record<string, string>).ID;
    const recusada = await ambiente.pedir("/api/inteligencia-offshore/confirmar", {
      metodo: "POST", email: ADMIN, corpo: semId,
    });
    expect(recusada.status).toBe(422);
    expect(String(recusada.corpo.erro)).toContain("Ativos em operação, linha 2");
    const repetida = planilha();
    repetida.projetos[0].dados.ID = "ativo-1";
    const recusada2 = await ambiente.pedir("/api/inteligencia-offshore/confirmar", {
      metodo: "POST", email: ADMIN, corpo: repetida,
    });
    expect(recusada2.status).toBe(422);
    expect(String(recusada2.corpo.erro)).toContain("ID repetido");
    expect(String(recusada2.corpo.erro)).toContain("linha 2");
    const total = ambiente.banco.prepare(
      "SELECT COUNT(*) AS total FROM offshore_registros",
    ).get() as { total: number };
    expect(total.total).toBe(0);
  });

  it("reimportação atualiza a planilha e preserva os campos manuais", async () => {
    await ambiente.pedir("/api/inteligencia-offshore/confirmar", {
      metodo: "POST", email: ADMIN, corpo: planilha(),
    });
    await ambiente.pedir("/api/inteligencia-offshore/ativo-1", {
      metodo: "PATCH", email: "comercial@exemplo.test",
      corpo: {
        prioridade: "Baixa", justificativa: "Manual", proximaAcao: "Esperar",
        observacoes: "Não sobrescrever",
      },
    });
    const reimportada = await ambiente.pedir("/api/inteligencia-offshore/confirmar", {
      metodo: "POST", email: ADMIN, corpo: planilha("FPSO Novo Nome"),
    });
    expect(reimportada.status).toBe(200);
    const linha = ambiente.banco.prepare(
      "SELECT dados, prioridade, justificativa, proxima_acao, observacoes FROM offshore_registros WHERE id = 'ativo-1'",
    ).get() as Record<string, string>;
    expect(linha.dados).toContain("FPSO Novo Nome");
    expect(linha).toMatchObject({
      prioridade: "Baixa", justificativa: "Manual",
      proxima_acao: "Esperar", observacoes: "Não sobrescrever",
    });
  });

  it("falha no meio da importação não deixa dados pela metade", async () => {
    ambiente.controle.falharBatch = true;
    const resposta = await ambiente.pedir("/api/inteligencia-offshore/confirmar", {
      metodo: "POST", email: ADMIN, corpo: planilha(),
    });
    expect(resposta.status).toBe(500);
    const total = ambiente.banco.prepare(
      "SELECT COUNT(*) AS total FROM offshore_registros",
    ).get() as { total: number };
    expect(total.total).toBe(0);
  });

  it("backup exporta e restaura os registros offshore", async () => {
    await ambiente.pedir("/api/inteligencia-offshore/confirmar", {
      metodo: "POST", email: ADMIN, corpo: planilha(),
    });
    const pedirCliente = async (caminho: string, metodo = "GET", corpo?: Record<string, unknown>) => {
      const resposta = await ambiente.pedir(caminho, { metodo, email: ADMIN, corpo });
      return { status: resposta.status, corpo: resposta.corpo };
    };
    const exportado = await exportarBackupCompartilhado(pedirCliente);
    expect(exportado.ok).toBe(true);
    if (!exportado.ok) return;
    expect(exportado.arquivo.versao).toBe(6);
    expect(exportado.arquivo.dados.offshore).toHaveLength(2);
    ambiente.banco.exec("DELETE FROM offshore_registros");
    const preparada = await prepararRestauracao(exportado.arquivo, () => {}, pedirCliente);
    expect("restauracaoId" in preparada).toBe(true);
    if (!("restauracaoId" in preparada)) return;
    expect(preparada.conferencia.totais.offshore.novos).toBe(2);
    const confirmada = await confirmarRestauracao(
      preparada.restauracaoId, false, pedirCliente,
    );
    expect(confirmada.ok).toBe(true);
    const total = ambiente.banco.prepare(
      "SELECT COUNT(*) AS total FROM offshore_registros",
    ).get() as { total: number };
    expect(total.total).toBe(2);
  });
  it("campo manual acima do limite recusa tudo e ID ausente+repetido vêm juntos", async () => {
    const longa = planilha();
    (longa.ativos[0].dados as Record<string, string>)["Justificativa da prioridade"] = "x".repeat(2001);
    const recusada = await ambiente.pedir("/api/inteligencia-offshore/confirmar", {
      metodo: "POST", email: ADMIN, corpo: longa,
    });
    expect(recusada.status).toBe(422);
    const mista = {
      ativos: [
        { linha: 2, dados: { ID: "", País: "Brasil" } },
        { linha: 3, dados: { ID: "dup", País: "Brasil" } },
        { linha: 4, dados: { ID: "dup", País: "Brasil" } },
      ],
      projetos: [],
    };
    const resposta = await ambiente.pedir("/api/inteligencia-offshore/confirmar", {
      metodo: "POST", email: ADMIN, corpo: mista,
    });
    expect(resposta.status).toBe(422);
    expect(JSON.stringify(resposta.corpo)).toContain("linha 2");
    expect(JSON.stringify(resposta.corpo)).toContain("ID repetido");
    const total = ambiente.banco.prepare(
      "SELECT COUNT(*) AS total FROM offshore_registros",
    ).get() as { total: number };
    expect(total.total).toBe(0);
  });
});
