-- Correções do TOTP: último passo aceito barra replay, desafio tem
-- reivindicação de uso único e sessão antiga não prova TOTP, então
-- todas as sessões e desafios anteriores são encerrados (entrar de novo).
ALTER TABLE pessoas ADD COLUMN totp_ultimo_passo INTEGER;
ALTER TABLE desafios_totp ADD COLUMN usado_em TEXT;
DELETE FROM sessoes;
DELETE FROM desafios_totp;
