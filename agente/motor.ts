/**
 * Serviço do agente do Caçador, separado do Worker: motor de navegador
 * com sessão assistida, fila, timeout e parada segura.
 *
 * Modelo: comando chega, o agente abre o portal e PARA na tela de
 * login; o usuário digita senha, 2FA e CAPTCHA direto no portal e
 * confirma "pode buscar"; só então o agente navega. Senha nunca é
 * coletada, salva ou registrada aqui.
 *
 * Hoje só a página simulada local roda (teste sem portal real). A
 * página real de um portal entra como implementação de PaginaPortal
 * depois dos gates: e-mail corporativo, termos revisados, hospedagem
 * e custo confirmados. Ver agente/README.md.
 */
import {
  buscarPetronect, buscarPortalSimulado,
  type CandidatoBruto, type CriteriosCacador, type EstadoTarefaCacador,
} from "../src/domain/cacador";

export interface PaginaPortal {
  /** Abre o portal e para na tela de login, aguardando o usuário. */
  abrirEAguardarLogin(): Promise<void>;
  /** Busca com os critérios aprovados; tela inesperada lança erro. */
  buscar(criterios: CriteriosCacador): Promise<CandidatoBruto[]>;
  fechar(): Promise<void>;
}

/** Página simulada local: prova o fluxo sem tocar portal real. */
export class PaginaSimulada implements PaginaPortal {
  async abrirEAguardarLogin(): Promise<void> { /* login simulado é do usuário */ }
  async buscar(criterios: CriteriosCacador): Promise<CandidatoBruto[]> {
    return buscarPortalSimulado(criterios);
  }
  async fechar(): Promise<void> { /* nada aberto de verdade */ }
}

/** Petronect desligado: esqueleto que recusa até os gates abrirem. */
export class PaginaPetronect implements PaginaPortal {
  async abrirEAguardarLogin(): Promise<void> { buscarPetronect(); }
  async buscar(): Promise<CandidatoBruto[]> { return buscarPetronect(); }
  async fechar(): Promise<void> { /* nunca abriu */ }
}

export interface TarefaAgente {
  id: string;
  criterios: CriteriosCacador;
  estado: EstadoTarefaCacador;
  candidatos: CandidatoBruto[];
  erro: string;
}

const TIMEOUT_MS = 120_000;

function comTimeout<T>(promessa: Promise<T>, ms: number): Promise<T> {
  return Promise.race([
    promessa,
    new Promise<never>((_, rejeitar) =>
      setTimeout(() => rejeitar(new Error("tempo esgotado")), ms)),
  ]);
}

/**
 * Fila simples de uma tarefa por vez: sessão de portal é do usuário e
 * não se mistura com a de outra pessoa.
 */
export class MotorCacador {
  private fila: TarefaAgente[] = [];
  private paginas = new Map<string, PaginaPortal>();

  constructor(private criarPagina: (portal: string) => PaginaPortal = (portal) => {
    if (portal === "simulado") return new PaginaSimulada();
    if (portal === "petronect") return new PaginaPetronect();
    throw new Error(`portal desconhecido: ${portal}`);
  }) {}

  async comandar(id: string, criterios: CriteriosCacador): Promise<TarefaAgente> {
    if (this.fila.some((t) => t.id === id)) throw new Error("tarefa já existe na fila do agente");
    if (this.fila.some((t) => t.estado === "aguardando_login" || t.estado === "buscando")) {
      throw new Error("já há uma busca ativa: sessão de portal é uma por vez");
    }
    const tarefa: TarefaAgente = {
      id, criterios, estado: "aguardando_login", candidatos: [], erro: "",
    };
    const pagina = this.criarPagina(criterios.portal);
    try {
      await comTimeout(pagina.abrirEAguardarLogin(), TIMEOUT_MS);
    } catch (problema) {
      tarefa.estado = "erro";
      tarefa.erro = problema instanceof Error ? problema.message : "falha ao abrir o portal";
      this.fila.push(tarefa);
      return tarefa;
    }
    this.fila.push(tarefa);
    this.paginas.set(id, pagina);
    return tarefa;
  }

  /** Só busca depois que o usuário logou e confirmou. */
  async confirmarLogin(id: string): Promise<TarefaAgente> {
    const tarefa = this.fila.find((t) => t.id === id);
    const pagina = this.paginas.get(id);
    if (!tarefa || !pagina) throw new Error("tarefa não encontrada na fila do agente");
    if (tarefa.estado !== "aguardando_login") return tarefa;
    tarefa.estado = "buscando";
    try {
      tarefa.candidatos = await comTimeout(pagina.buscar(tarefa.criterios), TIMEOUT_MS);
      tarefa.estado = "aguardando_revisao";
    } catch (problema) {
      // Tela alterada, sessão expirada ou timeout: para, não improvisa.
      tarefa.estado = "erro";
      tarefa.erro = problema instanceof Error ? problema.message : "falha na busca";
    } finally {
      this.paginas.delete(id);
      try { await pagina.fechar(); } catch { /* fechar não apaga o resultado */ }
    }
    return tarefa;
  }

  async cancelar(id: string): Promise<TarefaAgente> {
    const tarefa = this.fila.find((t) => t.id === id);
    if (!tarefa) throw new Error("tarefa não encontrada na fila do agente");
    if (tarefa.estado === "aguardando_login") {
      tarefa.estado = "cancelada";
      const pagina = this.paginas.get(id);
      this.paginas.delete(id);
      try { await pagina?.fechar(); } catch { /* idem */ }
    }
    return tarefa;
  }

  listar(): TarefaAgente[] {
    return [...this.fila];
  }
}
