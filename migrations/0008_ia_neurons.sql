-- Leitura de RFQ com IA passa a usar Workers AI: os contadores do dia
-- deixam de ser tokens e casos de tamanho e passam a ser neurons e
-- recusas por cota. As leituras por pessoa são preservadas; os totais
-- antigos são zerados porque token do provedor anterior não se converte
-- em neuron, então no dia da troca o teto da equipe recomeça do zero.
-- Reservas em voo são limpas: a estimativa antiga era em tokens.
-- Janela de publicação: esta migration roda antes do Worker novo; entre
-- os dois passos a leitura com IA do Worker antigo quebra, e voltar só o
-- Worker não desfaz. Continua sem texto nem resposta.
CREATE TABLE ia_uso_dia_nova (
  dia TEXT NOT NULL,
  pessoa_id TEXT NOT NULL,
  leituras INTEGER NOT NULL DEFAULT 0,
  neurons REAL NOT NULL DEFAULT 0,
  PRIMARY KEY (dia, pessoa_id)
);
INSERT INTO ia_uso_dia_nova (dia, pessoa_id, leituras, neurons)
  SELECT dia, pessoa_id, leituras, 0 FROM ia_uso_dia;
DROP TABLE ia_uso_dia;
ALTER TABLE ia_uso_dia_nova RENAME TO ia_uso_dia;

CREATE TABLE ia_equipe_dia_nova (
  dia TEXT PRIMARY KEY,
  neurons REAL NOT NULL DEFAULT 0,
  recusas_cota INTEGER NOT NULL DEFAULT 0
);
INSERT INTO ia_equipe_dia_nova (dia, neurons, recusas_cota)
  SELECT dia, 0, 0 FROM ia_equipe_dia;
DROP TABLE ia_equipe_dia;
ALTER TABLE ia_equipe_dia_nova RENAME TO ia_equipe_dia;

DELETE FROM ia_reserva;
