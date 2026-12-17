-- Workspace compartilhado (etapa 3 de 5): mensagens e cards dos quatro
-- canais na mesma tabela, para o histórico paginar junto em ordem estável
-- (seq). Autoria e datas vêm do servidor; chave_envio torna repetir um
-- envio inofensivo; apagado_em/apagado_por guardam a exclusão recuperável
-- por administrador ou diretora. Mensagem não é editável.
CREATE TABLE workspace_itens (
  seq INTEGER PRIMARY KEY AUTOINCREMENT,
  id TEXT NOT NULL UNIQUE,
  chave_envio TEXT NOT NULL UNIQUE,
  canal TEXT NOT NULL CHECK (canal IN (
    '#geral-virtusolis', '#cotacoes-rfq', '#comex-importacao', '#bd-operadoras'
  )),
  tipo TEXT NOT NULL CHECK (tipo IN ('mensagem', 'card')),
  origem TEXT CHECK (origem IS NULL OR origem IN ('radar', 'rfq', 'translator', 'dicas')),
  titulo TEXT NOT NULL DEFAULT '',
  texto TEXT NOT NULL,
  versao INTEGER NOT NULL DEFAULT 1,
  criado_por TEXT NOT NULL,
  criado_em TEXT NOT NULL,
  atualizado_por TEXT NOT NULL,
  atualizado_em TEXT NOT NULL,
  apagado_por TEXT,
  apagado_em TEXT
);

CREATE INDEX workspace_itens_canal_seq ON workspace_itens (canal, seq DESC);
