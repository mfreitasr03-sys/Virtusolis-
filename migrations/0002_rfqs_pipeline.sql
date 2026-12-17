-- RFQs e oportunidades compartilhadas (etapa 2 de 5). Autoria e datas vêm
-- do servidor; versao detecta edição simultânea; apagado_em/apagado_por
-- guardam a exclusão recuperável por administrador ou diretora.
-- chave_envio torna repetir um envio (queda de conexão) inofensivo.
CREATE TABLE rfqs (
  id TEXT PRIMARY KEY,
  chave_envio TEXT NOT NULL UNIQUE,
  conta TEXT NOT NULL,
  titulo TEXT NOT NULL,
  referencia TEXT NOT NULL DEFAULT '',
  prazo TEXT NOT NULL DEFAULT '',
  texto TEXT NOT NULL DEFAULT '',
  exclusiva INTEGER NOT NULL DEFAULT 0 CHECK (exclusiva IN (0, 1)),
  produtos TEXT NOT NULL DEFAULT '[]',
  versao INTEGER NOT NULL DEFAULT 1,
  criado_por TEXT NOT NULL,
  criado_em TEXT NOT NULL,
  atualizado_por TEXT NOT NULL,
  atualizado_em TEXT NOT NULL,
  apagado_por TEXT,
  apagado_em TEXT
);

CREATE TABLE oportunidades (
  id TEXT PRIMARY KEY,
  chave_envio TEXT NOT NULL UNIQUE,
  conta TEXT NOT NULL,
  titulo TEXT NOT NULL,
  estagio TEXT NOT NULL CHECK (estagio IN (
    'qualificacao', 'proposta', 'negociacao', 'fechamento', 'ganha', 'perdida'
  )),
  valor_brl REAL CHECK (valor_brl IS NULL OR valor_brl >= 0),
  probabilidade REAL CHECK (
    probabilidade IS NULL OR (probabilidade >= 0 AND probabilidade <= 1)
  ),
  exclusiva_frictape INTEGER NOT NULL DEFAULT 0 CHECK (exclusiva_frictape IN (0, 1)),
  proxima_acao TEXT NOT NULL DEFAULT '',
  follow_up TEXT NOT NULL DEFAULT '',
  versao INTEGER NOT NULL DEFAULT 1,
  criado_por TEXT NOT NULL,
  criado_em TEXT NOT NULL,
  atualizado_por TEXT NOT NULL,
  atualizado_em TEXT NOT NULL,
  apagado_por TEXT,
  apagado_em TEXT
);
