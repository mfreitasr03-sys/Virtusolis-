-- Contagem da leitura de RFQ com IA: só totais por dia, nunca o texto
-- colado nem a resposta da IA.
--
-- ia_uso_dia: leituras que chegaram à Groq e consumiram tokens (mesmo
-- com resposta fora do formato), tokens reais devolvidos em usage e
-- casos de 413 com texto abaixo do limite, para ajustar o limite.
-- ia_equipe_dia: total de tokens reais da equipe no dia (teto diário).
-- ia_reserva: uma leitura em andamento por pessoa; a segunda simultânea
-- é recusada sem furar a cota. Guarda a estimativa para o teto da
-- equipe considerar leituras em andamento de outras pessoas.
CREATE TABLE ia_uso_dia (
  dia TEXT NOT NULL,
  pessoa_id TEXT NOT NULL,
  leituras INTEGER NOT NULL DEFAULT 0,
  tokens INTEGER NOT NULL DEFAULT 0,
  casos_413 INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (dia, pessoa_id)
);

CREATE TABLE ia_equipe_dia (
  dia TEXT PRIMARY KEY,
  tokens INTEGER NOT NULL DEFAULT 0,
  casos_413 INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE ia_reserva (
  pessoa_id TEXT PRIMARY KEY,
  reserva_id TEXT NOT NULL,
  dia TEXT NOT NULL,
  estimativa INTEGER NOT NULL,
  criado_em TEXT NOT NULL
);
