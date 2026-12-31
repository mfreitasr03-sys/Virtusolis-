-- Limite de tentativas das rotas de autenticacao. A chave e hash de
-- rota + endereco + e-mail; nenhum dos dois fica gravado em claro.
CREATE TABLE IF NOT EXISTS tentativas_auth (
  chave_hash TEXT PRIMARY KEY,
  janela_inicio TEXT NOT NULL,
  contagem INTEGER NOT NULL
);
