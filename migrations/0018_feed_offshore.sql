-- Feed Offshore (MVP): cache de metadados das fontes verdes (ANP,
-- Splash247, Offshore Energy, GDELT) — título, fonte, data e link
-- original, sem texto nem imagem de terceiros. Salvos/sinais são por
-- pessoa. Coletas registram auditoria por fonte e o estado da coleta
-- (trava de uma por vez e cooldown da coleta manual).
CREATE TABLE feed_itens (
  id TEXT PRIMARY KEY,
  chave_dedupe TEXT NOT NULL UNIQUE,
  titulo_norm TEXT NOT NULL,
  link_norm TEXT NOT NULL DEFAULT '',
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
CREATE INDEX feed_itens_titulo ON feed_itens (titulo_norm, publicado_em DESC);
CREATE UNIQUE INDEX feed_itens_link ON feed_itens (link_norm) WHERE link_norm <> '';

CREATE TABLE feed_salvos (
  pessoa_id TEXT NOT NULL REFERENCES pessoas(id) ON DELETE CASCADE,
  item_id TEXT NOT NULL REFERENCES feed_itens(id) ON DELETE CASCADE,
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

-- Linha única: coleta em andamento (trava com validade, para coleta
-- interrompida não travar o feed) e última coleta concluída (cooldown).
CREATE TABLE feed_coleta_estado (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  em_andamento_desde TEXT,
  ultima_coleta_em TEXT
);
