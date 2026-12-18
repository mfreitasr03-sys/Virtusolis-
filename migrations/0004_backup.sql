-- Backup dos dados compartilhados (etapa 4 de 5).
--
-- autores_backup guarda id e nome de quem aparece como autor, editor ou
-- quem apagou num arquivo restaurado, quando não existe pessoa com esse
-- id. Não é pessoa: não aparece em Pessoas, não dá acesso e não tem papel;
-- serve só para exibir a autoria. O arquivo de backup pode ter sido
-- alterado à mão, então nome e autoria dele não valem como prova.
CREATE TABLE autores_backup (
  id TEXT PRIMARY KEY,
  nome TEXT NOT NULL
);

-- Item restaurado fica marcado com quem restaurou e quando.
ALTER TABLE rfqs ADD COLUMN restaurado_por TEXT;
ALTER TABLE rfqs ADD COLUMN restaurado_em TEXT;
ALTER TABLE oportunidades ADD COLUMN restaurado_por TEXT;
ALTER TABLE oportunidades ADD COLUMN restaurado_em TEXT;
ALTER TABLE workspace_itens ADD COLUMN restaurado_por TEXT;
ALTER TABLE workspace_itens ADD COLUMN restaurado_em TEXT;

-- Área temporária da restauração: uma restauração por vez (linha única),
-- ligada a quem começou. Cancelar, concluir ou começar outra limpa as
-- partes da anterior. Cada parte é uma linha com um bloco JSON abaixo de
-- 2 MB, para a confirmação gravar com INSERT ... SELECT sobre json_each
-- em um único batch, sem uma linha temporária por item.
CREATE TABLE backup_restauracao (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  restauracao_id TEXT NOT NULL,
  iniciado_por TEXT NOT NULL,
  estado TEXT NOT NULL CHECK (estado IN ('preparando', 'conferida', 'concluida')),
  total_partes INTEGER NOT NULL,
  marca TEXT,
  conferencia TEXT,
  resultado TEXT,
  atualizado_em TEXT NOT NULL
);

CREATE TABLE backup_partes (
  numero INTEGER PRIMARY KEY,
  bloco TEXT NOT NULL,
  resumo TEXT NOT NULL
);
