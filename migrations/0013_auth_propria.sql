-- Autenticação própria: senha só como hash, sessão e redefinição só como
-- hash do token. Cadastro aguardando aprovação não acessa nada.
ALTER TABLE pessoas ADD COLUMN senha_hash TEXT;
ALTER TABLE pessoas ADD COLUMN aguardando_aprovacao INTEGER NOT NULL DEFAULT 0 CHECK (aguardando_aprovacao IN (0, 1));
ALTER TABLE pessoas ADD COLUMN reset_solicitado_em TEXT;
CREATE TABLE sessoes (
  token_hash TEXT PRIMARY KEY,
  pessoa_id TEXT NOT NULL REFERENCES pessoas(id),
  expira_em TEXT NOT NULL,
  criado_em TEXT NOT NULL
);
CREATE TABLE tokens_redefinicao (
  token_hash TEXT PRIMARY KEY,
  pessoa_id TEXT NOT NULL REFERENCES pessoas(id),
  expira_em TEXT NOT NULL,
  usado_em TEXT,
  criado_em TEXT NOT NULL
);
