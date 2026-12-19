-- Vínculo entre autor de backup restaurado e pessoa atual.
--
-- Num banco zerado, as pessoas são recadastradas com ids novos e os itens
-- restaurados continuam citando o id antigo do autor. O vínculo liga esse
-- id antigo (que existe em autores_backup e não pertence a nenhuma pessoa
-- cadastrada) à pessoa atual, sem trocar o id de ninguém: cada autor
-- antigo liga a uma pessoa só, uma pessoa pode ter vários autores antigos,
-- e só o administrador vincula ou desfaz. Vale para exibir o nome atual
-- nos itens antigos e para o "apagar o próprio" conferido no servidor.
CREATE TABLE vinculos_autor_backup (
  autor_id TEXT PRIMARY KEY,
  pessoa_id TEXT NOT NULL,
  vinculado_por TEXT NOT NULL,
  vinculado_em TEXT NOT NULL
);

CREATE INDEX vinculos_autor_backup_pessoa
  ON vinculos_autor_backup (pessoa_id);
