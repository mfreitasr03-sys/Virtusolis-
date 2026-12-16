/**
 * Portas da arquitetura (docs/ARQUITETURA.md §5). Etapa 1 usa adaptadores
 * locais/determinísticos; provedor de IA e banco entram atrás destas
 * interfaces, com gate.
 */
export interface LlmProvider {
  complete(prompt: string): Promise<string>;
}

/** Mock determinístico da Etapa 1: nenhuma chamada externa. */
export class MockLlmProvider implements LlmProvider {
  async complete(): Promise<string> {
    return "Resposta assistiva local (DEMO): IA embarcada entra na Etapa 2.";
  }
}

export interface Clock {
  now(): Date;
}

export const systemClock: Clock = { now: () => new Date() };

export interface AuditEvent {
  id: string;
  actor: string;
  action: string;
  entity: string;
  before?: unknown;
  after?: unknown;
  at: string;
}

export interface AuditLog {
  record(event: AuditEvent): void;
  list(): AuditEvent[];
}

export class InMemoryAuditLog implements AuditLog {
  private events: AuditEvent[] = [];
  record(event: AuditEvent): void {
    this.events.push(event);
  }
  list(): AuditEvent[] {
    return [...this.events];
  }
}
