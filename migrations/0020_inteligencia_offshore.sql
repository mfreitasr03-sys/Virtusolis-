-- Inteligência Offshore (V1): inventário de ativos e projetos offshore
-- importado de planilha conferida pelo administrador. Nada aqui é
-- prospecção automática: a base guarda o que a fonte diz, o que falta
-- verificar e o que a equipe classificou manualmente, com histórico.
-- Importação e mesclagem nunca apagam fisicamente: inativação suave e
-- mesclado_em_id mantêm o registro rastreável fora das listas.

CREATE TABLE offshore_importacoes (
  id TEXT PRIMARY KEY,
  arquivo_nome TEXT NOT NULL DEFAULT '',
  data_referencia TEXT,
  estado TEXT NOT NULL DEFAULT 'preparando'
    CHECK (estado IN ('preparando', 'confirmando', 'concluida', 'revertida', 'cancelada')),
  iniciado_por TEXT,
  iniciado_em TEXT NOT NULL,
  concluido_em TEXT,
  revertido_por TEXT,
  revertido_em TEXT,
  totais_json TEXT,
  snapshot_antes_json TEXT,
  snapshot_depois_json TEXT
);

-- Partes da planilha convertida aguardando conferência (uma importação
-- em preparo por vez, como no backup e na base do Radar).
CREATE TABLE offshore_importacao_partes (
  importacao_id TEXT NOT NULL,
  numero INTEGER NOT NULL,
  bloco TEXT NOT NULL,
  PRIMARY KEY (importacao_id, numero)
);

CREATE TABLE offshore_ativos (
  id TEXT PRIMARY KEY,
  chave TEXT NOT NULL UNIQUE,
  tipo_registro TEXT NOT NULL DEFAULT 'ativo'
    CHECK (tipo_registro IN ('ativo', 'agregado')),
  nome TEXT NOT NULL,
  nome_norm TEXT NOT NULL,
  pais TEXT NOT NULL DEFAULT '',
  campo TEXT NOT NULL DEFAULT '',
  operadora TEXT NOT NULL DEFAULT '',
  operadora_norm TEXT NOT NULL DEFAULT '',
  om TEXT NOT NULL DEFAULT '',
  proprietario TEXT NOT NULL DEFAULT '',
  tipo TEXT NOT NULL DEFAULT '',
  tipo_norm TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT '',
  status_grupo TEXT NOT NULL DEFAULT '',
  bacia TEXT NOT NULL DEFAULT '',
  ano_inicio INTEGER,
  anos_operacao INTEGER,
  sigla TEXT NOT NULL DEFAULT '',
  capacidade_nominal TEXT NOT NULL DEFAULT '',
  capacidade_petroleo TEXT NOT NULL DEFAULT '',
  capacidade_gas TEXT NOT NULL DEFAULT '',
  lamina_agua TEXT NOT NULL DEFAULT '',
  latitude TEXT NOT NULL DEFAULT '',
  longitude TEXT NOT NULL DEFAULT '',
  escoamento TEXT NOT NULL DEFAULT '',
  construtor_epc TEXT NOT NULL DEFAULT '',
  comprador_canal TEXT NOT NULL DEFAULT '',
  comprador_tecnico TEXT NOT NULL DEFAULT '',
  comprador_contratual TEXT NOT NULL DEFAULT '',
  responsavel_integridade TEXT NOT NULL DEFAULT '',
  frictape_instalada TEXT NOT NULL DEFAULT '',
  frictape_produto TEXT NOT NULL DEFAULT '',
  frictape_ano TEXT NOT NULL DEFAULT '',
  helideck TEXT NOT NULL DEFAULT '',
  helideck_rede TEXT NOT NULL DEFAULT '',
  vida_estimada_ate TEXT NOT NULL DEFAULT '',
  descomissionamento TEXT NOT NULL DEFAULT '',
  fonte_nome TEXT NOT NULL DEFAULT '',
  fonte_url TEXT NOT NULL DEFAULT '',
  confianca_registro TEXT NOT NULL DEFAULT '',
  ultima_validacao TEXT NOT NULL DEFAULT '',
  prioridade_sugerida TEXT NOT NULL DEFAULT '',
  justificativa_sugerida TEXT NOT NULL DEFAULT '',
  proxima_acao_sugerida TEXT NOT NULL DEFAULT '',
  prioridade_manual TEXT NOT NULL DEFAULT 'Não avaliada'
    CHECK (prioridade_manual IN ('Alta', 'Média', 'Baixa', 'Não avaliada')),
  justificativa_manual TEXT NOT NULL DEFAULT '',
  proxima_acao TEXT NOT NULL DEFAULT '',
  observacoes TEXT NOT NULL DEFAULT '',
  campos_manuais_json TEXT NOT NULL DEFAULT '[]',
  dados_originais_json TEXT NOT NULL DEFAULT '{}',
  ativo INTEGER NOT NULL DEFAULT 1 CHECK (ativo IN (0, 1)),
  mesclado_em_id TEXT,
  ultima_importacao_id TEXT,
  criado_em TEXT NOT NULL,
  atualizado_em TEXT NOT NULL
);
CREATE INDEX offshore_ativos_lista ON offshore_ativos (ativo, mesclado_em_id, pais, nome_norm);
CREATE INDEX offshore_ativos_operadora ON offshore_ativos (operadora_norm);
CREATE INDEX offshore_ativos_tipo ON offshore_ativos (tipo_norm);
CREATE INDEX offshore_ativos_status ON offshore_ativos (status_grupo);
CREATE INDEX offshore_ativos_prioridade ON offshore_ativos (prioridade_manual);
CREATE INDEX offshore_ativos_sigla ON offshore_ativos (sigla);

CREATE TABLE offshore_projetos (
  id TEXT PRIMARY KEY,
  chave TEXT NOT NULL UNIQUE,
  nome TEXT NOT NULL,
  nome_norm TEXT NOT NULL,
  pais TEXT NOT NULL DEFAULT '',
  tipo TEXT NOT NULL DEFAULT '',
  tipo_norm TEXT NOT NULL DEFAULT '',
  campo TEXT NOT NULL DEFAULT '',
  operadora TEXT NOT NULL DEFAULT '',
  operadora_norm TEXT NOT NULL DEFAULT '',
  epc TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT '',
  status_grupo TEXT NOT NULL DEFAULT '',
  primeiro_oleo TEXT NOT NULL DEFAULT '',
  acao_sugerida TEXT NOT NULL DEFAULT '',
  fonte_nome TEXT NOT NULL DEFAULT '',
  fonte_url TEXT NOT NULL DEFAULT '',
  prioridade_manual TEXT NOT NULL DEFAULT 'Não avaliada'
    CHECK (prioridade_manual IN ('Alta', 'Média', 'Baixa', 'Não avaliada')),
  justificativa_manual TEXT NOT NULL DEFAULT '',
  proxima_acao TEXT NOT NULL DEFAULT '',
  observacoes TEXT NOT NULL DEFAULT '',
  campos_manuais_json TEXT NOT NULL DEFAULT '[]',
  dados_originais_json TEXT NOT NULL DEFAULT '{}',
  ativo INTEGER NOT NULL DEFAULT 1 CHECK (ativo IN (0, 1)),
  mesclado_em_id TEXT,
  ultima_importacao_id TEXT,
  criado_em TEXT NOT NULL,
  atualizado_em TEXT NOT NULL
);
CREATE INDEX offshore_projetos_lista ON offshore_projetos (ativo, mesclado_em_id, pais, nome_norm);
CREATE INDEX offshore_projetos_operadora ON offshore_projetos (operadora_norm);

CREATE TABLE offshore_cobertura (
  id TEXT PRIMARY KEY,
  pais TEXT NOT NULL UNIQUE,
  situacao TEXT NOT NULL DEFAULT '',
  base_inicial TEXT NOT NULL DEFAULT '',
  lacuna TEXT NOT NULL DEFAULT '',
  prioridade_investigacao TEXT NOT NULL DEFAULT '',
  dados_originais_json TEXT NOT NULL DEFAULT '{}',
  ativo INTEGER NOT NULL DEFAULT 1 CHECK (ativo IN (0, 1)),
  ultima_importacao_id TEXT,
  criado_em TEXT NOT NULL,
  atualizado_em TEXT NOT NULL
);

CREATE TABLE offshore_fontes (
  id TEXT PRIMARY KEY,
  nome TEXT NOT NULL,
  url TEXT NOT NULL DEFAULT '',
  tipo TEXT NOT NULL DEFAULT 'desconhecida'
    CHECK (tipo IN ('oficial', 'operadora', 'setorial', 'desconhecida')),
  ultima_validacao TEXT NOT NULL DEFAULT '',
  ativo INTEGER NOT NULL DEFAULT 1 CHECK (ativo IN (0, 1)),
  criado_em TEXT NOT NULL,
  atualizado_em TEXT NOT NULL,
  UNIQUE (nome, url)
);

CREATE TABLE offshore_campo_confianca (
  id TEXT PRIMARY KEY,
  entidade_tipo TEXT NOT NULL CHECK (entidade_tipo IN ('ativo', 'projeto')),
  entidade_id TEXT NOT NULL,
  campo TEXT NOT NULL,
  nivel TEXT NOT NULL
    CHECK (nivel IN ('Confirmado', 'Parcialmente confirmado', 'Não verificado')),
  fonte_id TEXT,
  fonte_nome TEXT NOT NULL DEFAULT '',
  fonte_url TEXT NOT NULL DEFAULT '',
  data_validacao TEXT NOT NULL DEFAULT '',
  observacao TEXT NOT NULL DEFAULT '',
  criado_em TEXT NOT NULL,
  atualizado_em TEXT NOT NULL,
  UNIQUE (entidade_tipo, entidade_id, campo)
);
CREATE INDEX offshore_confianca_entidade
  ON offshore_campo_confianca (entidade_tipo, entidade_id, nivel);

CREATE TABLE offshore_duplicados (
  id TEXT PRIMARY KEY,
  entidade_tipo TEXT NOT NULL CHECK (entidade_tipo IN ('ativo', 'projeto')),
  principal_id TEXT NOT NULL,
  secundario_id TEXT NOT NULL,
  motivo TEXT NOT NULL DEFAULT '',
  estado TEXT NOT NULL DEFAULT 'pendente'
    CHECK (estado IN ('pendente', 'mesclado', 'rejeitado')),
  snapshot_principal_json TEXT NOT NULL DEFAULT '{}',
  snapshot_secundario_json TEXT NOT NULL DEFAULT '{}',
  decisao_json TEXT,
  justificativa TEXT NOT NULL DEFAULT '',
  decidido_por TEXT,
  decidido_em TEXT,
  criado_em TEXT NOT NULL,
  atualizado_em TEXT NOT NULL,
  UNIQUE (entidade_tipo, principal_id, secundario_id)
);
CREATE INDEX offshore_duplicados_estado ON offshore_duplicados (estado, entidade_tipo);

CREATE TABLE offshore_historico (
  id TEXT PRIMARY KEY,
  entidade_tipo TEXT NOT NULL,
  entidade_id TEXT NOT NULL,
  acao TEXT NOT NULL,
  campo TEXT NOT NULL DEFAULT '',
  antes TEXT,
  depois TEXT,
  autor_id TEXT,
  autor_nome TEXT NOT NULL DEFAULT '',
  importacao_id TEXT,
  criado_em TEXT NOT NULL
);
CREATE INDEX offshore_historico_entidade
  ON offshore_historico (entidade_tipo, entidade_id, criado_em);
CREATE INDEX offshore_historico_importacao ON offshore_historico (importacao_id);
