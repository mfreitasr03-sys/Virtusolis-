-- Limpeza definitiva dos itens de teste/demonstração já apagados.
-- Só entra linha apagada e rotulada no início da conta, do título ou da
-- referência como TESTE/DEMO; item real apagado continua apenas fora das
-- telas e da API, como registro interno de integridade e backup.
DELETE FROM cotacoes_historico
WHERE cotacao_id IN (
  SELECT id FROM cotacoes
  WHERE apagado_em IS NOT NULL
    AND (
      UPPER(TRIM(conta)) LIKE 'TESTE%'
      OR UPPER(TRIM(conta)) LIKE 'DEMO%'
      OR UPPER(TRIM(titulo)) LIKE 'TESTE%'
      OR UPPER(TRIM(titulo)) LIKE 'DEMO%'
      OR UPPER(TRIM(referencia)) LIKE 'TESTE%'
      OR UPPER(TRIM(referencia)) LIKE 'DEMO%'
    )
);

DELETE FROM cotacoes
WHERE apagado_em IS NOT NULL
  AND (
    UPPER(TRIM(conta)) LIKE 'TESTE%'
    OR UPPER(TRIM(conta)) LIKE 'DEMO%'
    OR UPPER(TRIM(titulo)) LIKE 'TESTE%'
    OR UPPER(TRIM(titulo)) LIKE 'DEMO%'
    OR UPPER(TRIM(referencia)) LIKE 'TESTE%'
    OR UPPER(TRIM(referencia)) LIKE 'DEMO%'
  );

DELETE FROM rfqs
WHERE apagado_em IS NOT NULL
  AND (
    UPPER(TRIM(conta)) LIKE 'TESTE%'
    OR UPPER(TRIM(conta)) LIKE 'DEMO%'
    OR UPPER(TRIM(titulo)) LIKE 'TESTE%'
    OR UPPER(TRIM(titulo)) LIKE 'DEMO%'
    OR UPPER(TRIM(referencia)) LIKE 'TESTE%'
    OR UPPER(TRIM(referencia)) LIKE 'DEMO%'
  )
  AND NOT EXISTS (
    SELECT 1 FROM cotacoes
    WHERE origem_tipo = 'rfq' AND origem_id = rfqs.id AND apagado_em IS NULL
  );

DELETE FROM oportunidades
WHERE apagado_em IS NOT NULL
  AND (
    UPPER(TRIM(conta)) LIKE 'TESTE%'
    OR UPPER(TRIM(conta)) LIKE 'DEMO%'
    OR UPPER(TRIM(titulo)) LIKE 'TESTE%'
    OR UPPER(TRIM(titulo)) LIKE 'DEMO%'
  )
  AND NOT EXISTS (
    SELECT 1 FROM cotacoes
    WHERE origem_tipo = 'oportunidade' AND origem_id = oportunidades.id AND apagado_em IS NULL
  );
