-- Caçador agente: fila de tarefas, candidatos com evidência e auditoria.
-- Nenhuma credencial, cookie ou sessão de portal é gravada aqui: login
-- é do usuário na tela do portal e a sessão vive só no serviço do agente.
CREATE TABLE cacador_tarefas (
  id TEXT PRIMARY KEY,
  portal TEXT NOT NULL,
  criterios TEXT NOT NULL,
  estado TEXT NOT NULL CHECK (estado IN ('aguardando_login','buscando','aguardando_revisao','concluida','cancelada','erro')),
  dono_id TEXT NOT NULL,
  resumo TEXT NOT NULL DEFAULT '',
  criado_em TEXT NOT NULL,
  atualizado_em TEXT NOT NULL
);
CREATE TABLE cacador_candidatos (
  id TEXT PRIMARY KEY,
  tarefa_id TEXT NOT NULL,
  portal TEXT NOT NULL,
  numero TEXT NOT NULL DEFAULT '',
  comprador TEXT NOT NULL DEFAULT '',
  titulo TEXT NOT NULL,
  descricao TEXT NOT NULL DEFAULT '',
  prazo TEXT NOT NULL DEFAULT '',
  link TEXT NOT NULL DEFAULT '',
  termo TEXT NOT NULL DEFAULT '',
  evidencia TEXT NOT NULL,
  chave_dedupe TEXT NOT NULL UNIQUE,
  estado TEXT NOT NULL DEFAULT 'novo' CHECK (estado IN ('novo','aprovado','rejeitado')),
  exclusiva_frictape INTEGER NOT NULL DEFAULT 0,
  onshore INTEGER NOT NULL DEFAULT 0,
  revisado_por TEXT,
  revisado_em TEXT,
  motivo_rejeicao TEXT NOT NULL DEFAULT '',
  rfq_id TEXT,
  criado_em TEXT NOT NULL,
  atualizado_em TEXT NOT NULL
);
CREATE TABLE cacador_auditoria (
  id TEXT PRIMARY KEY,
  tarefa_id TEXT,
  candidato_id TEXT,
  ator_id TEXT NOT NULL,
  acao TEXT NOT NULL,
  detalhe TEXT NOT NULL DEFAULT '',
  criado_em TEXT NOT NULL
);
