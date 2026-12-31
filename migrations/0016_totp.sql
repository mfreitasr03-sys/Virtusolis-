-- Verificacao em duas etapas obrigatoria: segredo TOTP cifrado no banco,
-- desafios de uso unico e codigos de recuperacao so como hash.
ALTER TABLE pessoas ADD COLUMN totp_segredo_cifrado TEXT;
ALTER TABLE pessoas ADD COLUMN totp_ativado_em TEXT;
CREATE TABLE desafios_totp (
  token_hash TEXT PRIMARY KEY,
  pessoa_id TEXT NOT NULL REFERENCES pessoas(id),
  tipo TEXT NOT NULL CHECK (tipo IN ('cadastro', 'login')),
  segredo_cifrado TEXT,
  expira_em TEXT NOT NULL,
  criado_em TEXT NOT NULL
);
CREATE TABLE codigos_recuperacao (
  codigo_hash TEXT PRIMARY KEY,
  pessoa_id TEXT NOT NULL REFERENCES pessoas(id),
  usado_em TEXT,
  criado_em TEXT NOT NULL
);
