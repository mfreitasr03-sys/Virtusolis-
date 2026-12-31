-- Feed Offshore (MVP): cache de metadados das fontes verdes (ANP,
-- Splash247, Offshore Energy, GDELT) — título, fonte, data e link
-- original, sem texto nem imagem de terceiros. Salvos/sinais são por
-- pessoa. Coletas registram auditoria por fonte.
CREATE TABLE feed_itens (
  id TEXT PRIMARY KEY,
  chave_dedupe TEXT NOT NULL UNIQUE,
  titulo TEXT NOT NULL,
  link TEXT NOT NULL,
  fonte_id TEXT NOT NULL,
  fonte TEXT NOT NULL,
  tipo_fonte TEXT NOT NULL CHECK (tipo_fonte IN ('primaria', 'imprensa', 'descoberta')),
  categoria TEXT NOT NULL,
  relevancia INTEGER NOT NULL DEFAULT 0,
  conta_citada TEXT,
  produto TEXT,
  publicado_em TEXT,
  coletado_em TEXT NOT NULL
);
CREATE INDEX feed_itens_ordem ON feed_itens (relevancia DESC, publicado_em DESC);

CREATE TABLE feed_salvos (
  pessoa_id TEXT NOT NULL,
  item_id TEXT NOT NULL,
  salvo INTEGER NOT NULL DEFAULT 0 CHECK (salvo IN (0, 1)),
  sinal INTEGER NOT NULL DEFAULT 0 CHECK (sinal IN (0, 1)),
  atualizado_em TEXT NOT NULL,
  PRIMARY KEY (pessoa_id, item_id)
);

CREATE TABLE feed_coletas (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  fonte_id TEXT NOT NULL,
  coletado_em TEXT NOT NULL,
  itens_novos INTEGER NOT NULL DEFAULT 0,
  duplicados INTEGER NOT NULL DEFAULT 0,
  erro TEXT
);
