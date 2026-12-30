-- Token único de cada tentativa de editar/apagar/restaurar cotação.
-- O UPDATE grava o token e o histórico, no mesmo batch, só entra se a
-- linha estiver com esse token: é a prova de que foi aquela mudança que
-- pegou. Sem isso, um conflito do mesmo ator no mesmo milissegundo
-- casava com a condição do histórico (versão/data/autor/status da
-- mudança vencedora) e duplicava o registro. O SQLite/D1 não aceita
-- UPDATE dentro de CTE, então o token faz o papel do RETURNING.
-- Fora do backup: arquivo restaurado nasce com '' e a próxima mudança
-- grava um token novo.
ALTER TABLE cotacoes ADD COLUMN mutacao_id TEXT NOT NULL DEFAULT '';
