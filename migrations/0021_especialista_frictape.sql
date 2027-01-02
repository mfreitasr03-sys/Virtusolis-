CREATE TABLE IF NOT EXISTS frictape_documentos (
  id TEXT PRIMARY KEY, fabricante TEXT NOT NULL DEFAULT 'Frictape',
  produto TEXT NOT NULL, titulo TEXT NOT NULL, revisao TEXT NOT NULL,
  data_doc TEXT NOT NULL, classificacao TEXT NOT NULL CHECK (classificacao IN ('publico','restrito')),
  fonte TEXT NOT NULL DEFAULT '', ativo INTEGER NOT NULL DEFAULT 1,
  criado_em TEXT NOT NULL, criado_por TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS frictape_arquivo_partes (
  documento_id TEXT NOT NULL REFERENCES frictape_documentos(id),
  ordem INTEGER NOT NULL, base64 TEXT NOT NULL,
  PRIMARY KEY (documento_id, ordem)
);
CREATE TABLE IF NOT EXISTS frictape_trechos (
  id TEXT PRIMARY KEY,
  documento_id TEXT NOT NULL REFERENCES frictape_documentos(id),
  pagina INTEGER NOT NULL, ordem INTEGER NOT NULL, texto TEXT NOT NULL,
  vetor TEXT NOT NULL DEFAULT '[]'
);
CREATE INDEX IF NOT EXISTS frictape_trechos_documento ON frictape_trechos(documento_id);
CREATE TABLE IF NOT EXISTS frictape_perguntas_sem_resposta (
  id TEXT PRIMARY KEY, produto TEXT, pergunta TEXT NOT NULL, motivo TEXT NOT NULL,
  pessoa_id TEXT NOT NULL, criado_em TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS frictape_uso_dia (
  dia TEXT PRIMARY KEY, neurons REAL NOT NULL DEFAULT 0, perguntas INTEGER NOT NULL DEFAULT 0
);
