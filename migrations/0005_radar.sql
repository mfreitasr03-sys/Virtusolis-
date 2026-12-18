-- Base do Radar no banco (etapa 5 de 5): contas, contatos e ofertas da
-- planilha oficial, carregados só pelo administrador pela tela. A base
-- real nunca entra no repositório nem nos arquivos de publicação.
--
-- dados guarda o item convertido (só campos permitidos: contato sem
-- e-mail, telefone ou LinkedIn). ativo = 0 é conta/contato/oferta que
-- saiu da planilha: some do Radar, do Dashboard e das sugestões, mas
-- RFQs, oportunidades e cards que citam a conta continuam iguais; se
-- voltar na planilha, é reativado sem duplicar. versao só muda quando a
-- linha muda, para a atualização gravar só o que mudou.
CREATE TABLE radar_contas (
  id TEXT PRIMARY KEY,
  nome TEXT NOT NULL,
  prioridade TEXT NOT NULL CHECK (prioridade IN ('A', 'B', 'C')),
  ativo INTEGER NOT NULL DEFAULT 1 CHECK (ativo IN (0, 1)),
  dados TEXT NOT NULL,
  versao INTEGER NOT NULL DEFAULT 1,
  atualizado_em TEXT NOT NULL
);

CREATE TABLE radar_contatos (
  id TEXT PRIMARY KEY,
  conta_id TEXT,
  ativo INTEGER NOT NULL DEFAULT 1 CHECK (ativo IN (0, 1)),
  dados TEXT NOT NULL,
  versao INTEGER NOT NULL DEFAULT 1,
  atualizado_em TEXT NOT NULL
);

CREATE TABLE radar_ofertas (
  conta_id TEXT PRIMARY KEY,
  ativo INTEGER NOT NULL DEFAULT 1 CHECK (ativo IN (0, 1)),
  dados TEXT NOT NULL,
  versao INTEGER NOT NULL DEFAULT 1,
  atualizado_em TEXT NOT NULL
);

CREATE INDEX radar_contas_ativo ON radar_contas (ativo, prioridade, nome);
CREATE INDEX radar_contatos_conta ON radar_contatos (conta_id, ativo);

-- Área temporária da importação, no mesmo desenho da restauração do
-- backup: uma importação por vez (linha única), ligada a quem começou;
-- cancelar, concluir ou começar outra limpa as partes da anterior. Cada
-- parte é uma linha com um bloco JSON abaixo de 2 MB.
CREATE TABLE radar_importacao (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  importacao_id TEXT NOT NULL,
  iniciado_por TEXT NOT NULL,
  estado TEXT NOT NULL CHECK (estado IN ('preparando', 'conferida', 'concluida')),
  total_partes INTEGER NOT NULL,
  marca TEXT,
  conferencia TEXT,
  resultado TEXT,
  atualizado_em TEXT NOT NULL
);

CREATE TABLE radar_partes (
  numero INTEGER PRIMARY KEY,
  bloco TEXT NOT NULL
);
