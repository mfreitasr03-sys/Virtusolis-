-- Cotações: cópia dos campos necessários da origem (RFQ ou Pipeline),
-- para Compras nunca precisar ler RFQ/Pipeline. Texto bruto da RFQ,
-- valor de venda, probabilidade e contatos não entram aqui.
-- Histórico guarda cada mudança com quem, quando e motivo.
-- Backup ainda não leva cotações (pendência da PR 3): sem uso real
-- antes disso.
CREATE TABLE cotacoes (
  id TEXT PRIMARY KEY,
  chave_envio TEXT NOT NULL UNIQUE,
  origem_tipo TEXT NOT NULL CHECK (origem_tipo IN ('rfq', 'oportunidade')),
  origem_id TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'nova' CHECK (status IN (
    'nova', 'solicitada', 'em-cotacao', 'devolvida', 'cotada', 'cancelada'
  )),
  -- Campos do Comercial
  conta TEXT NOT NULL,
  titulo TEXT NOT NULL,
  referencia TEXT NOT NULL DEFAULT '',
  produtos TEXT NOT NULL DEFAULT '',
  itens TEXT NOT NULL DEFAULT '',
  quantidade TEXT NOT NULL DEFAULT '',
  especificacao TEXT NOT NULL DEFAULT '',
  certificacoes TEXT NOT NULL DEFAULT '',
  local_entrega TEXT NOT NULL DEFAULT '',
  prazo_rfq TEXT NOT NULL DEFAULT '',
  data_resposta TEXT NOT NULL DEFAULT '',
  link_anexos TEXT NOT NULL DEFAULT '',
  observacoes_comercial TEXT NOT NULL DEFAULT '',
  -- Campos de Compras
  fabricante TEXT NOT NULL DEFAULT '',
  custo REAL CHECK (custo IS NULL OR custo > 0),
  moeda TEXT NOT NULL DEFAULT '',
  incoterm TEXT NOT NULL DEFAULT '',
  lead_time TEXT NOT NULL DEFAULT '',
  validade_cotacao TEXT NOT NULL DEFAULT '',
  observacoes_compras TEXT NOT NULL DEFAULT '',
  versao INTEGER NOT NULL DEFAULT 1,
  criado_por TEXT NOT NULL,
  criado_em TEXT NOT NULL,
  atualizado_por TEXT NOT NULL,
  atualizado_em TEXT NOT NULL,
  apagado_por TEXT,
  apagado_em TEXT,
  restaurado_por TEXT,
  restaurado_em TEXT
);

CREATE INDEX cotacoes_origem ON cotacoes (origem_tipo, origem_id);
CREATE INDEX cotacoes_data_resposta ON cotacoes (data_resposta);

CREATE TABLE cotacoes_historico (
  id TEXT PRIMARY KEY,
  cotacao_id TEXT NOT NULL,
  acao TEXT NOT NULL,
  de_status TEXT,
  para_status TEXT,
  motivo TEXT NOT NULL DEFAULT '',
  feito_por TEXT NOT NULL,
  feito_em TEXT NOT NULL
);

CREATE INDEX cotacoes_historico_cotacao ON cotacoes_historico (cotacao_id, feito_em);
