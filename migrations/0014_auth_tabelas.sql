-- Garante as tabelas da autenticacao propria mesmo se a 0013 tiver
-- sido registrada sem criar alguma delas no banco remoto.
CREATE TABLE IF NOT EXISTS sessoes (
  token_hash TEXT PRIMARY KEY,
  pessoa_id TEXT NOT NULL REFERENCES pessoas(id),
  expira_em TEXT NOT NULL,
  criado_em TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS tokens_redefinicao (
  token_hash TEXT PRIMARY KEY,
  pessoa_id TEXT NOT NULL REFERENCES pessoas(id),
  expira_em TEXT NOT NULL,
  usado_em TEXT,
  criado_em TEXT NOT NULL
);
