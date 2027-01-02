-- Inteligência Offshore enxuta: uma tabela para ativos e projetos.
-- `dados` guarda os campos da planilha como texto; os quatro campos
-- manuais ficam fora dele para a reimportação nunca sobrescrevê-los.
CREATE TABLE offshore_registros (
  id TEXT PRIMARY KEY,
  tipo TEXT NOT NULL CHECK (tipo IN ('ativo', 'projeto')),
  dados TEXT NOT NULL,
  prioridade TEXT NOT NULL DEFAULT '',
  justificativa TEXT NOT NULL DEFAULT '',
  proxima_acao TEXT NOT NULL DEFAULT '',
  observacoes TEXT NOT NULL DEFAULT '',
  atualizado_em TEXT NOT NULL
);
CREATE INDEX offshore_registros_tipo ON offshore_registros (tipo);
