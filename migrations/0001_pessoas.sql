-- Pessoas e papéis (identidade vem do Cloudflare Access; o e-mail é a
-- chave de login, sem diferenciar maiúsculas, e o id interno é fixo para
-- autoria nas próximas etapas).
CREATE TABLE pessoas (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL COLLATE NOCASE UNIQUE,
  nome TEXT NOT NULL,
  papel TEXT NOT NULL CHECK (papel IN (
    'administrador', 'diretora', 'comercial',
    'procurement', 'processos', 'estagiaria'
  )),
  ativo INTEGER NOT NULL DEFAULT 1 CHECK (ativo IN (0, 1)),
  criado_em TEXT NOT NULL,
  atualizado_em TEXT NOT NULL,
  atualizado_por TEXT
);
