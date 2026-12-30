-- Gestão dos 90 dias: documento único versionado, acessível só a
-- administrador e diretora pela API. A tarefa pessoal Frictape fica
-- em tabela separada, por pessoa, e só o dono administrador a lê.
CREATE TABLE gestao_90 (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  dados TEXT NOT NULL,
  versao INTEGER NOT NULL DEFAULT 1,
  atualizado_por TEXT NOT NULL,
  atualizado_em TEXT NOT NULL
);
CREATE TABLE gestao_90_tarefa_pessoal (
  pessoa_id TEXT PRIMARY KEY,
  dados TEXT NOT NULL,
  versao INTEGER NOT NULL DEFAULT 1,
  atualizado_em TEXT NOT NULL
);

ALTER TABLE backup_restauracao ADD COLUMN versao_arquivo INTEGER NOT NULL DEFAULT 2;
