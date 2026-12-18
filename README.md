# Virtusolis AI Hub

Estrutura comercial da Virtusolis em software: Dashboard, BD Radar,
RFQ Intelligence manual, Technical Translator, Pipeline, guia rápido do
portfólio (Technical Knowledge), Workspace e Dicas da tela — para
Frictape, Roxtec, Dropsafe e Wolf Safety em contas offshore/navais.

## Estado real

Etapa 1 pronta e no GitHub (repositório público por decisão de Marlon):
humano caça RFQ e alimenta o sistema; análise é determinística/assistiva,
sem IA externa. Caçador de portal (Etapa 3) e IA embarcada (Etapa 2) não
existem ainda. Arquitetura e o que é planejado:
[`docs/ARQUITETURA.md`](docs/ARQUITETURA.md).

Dados reais de contatos nomeados nunca entram neste repositório: a seed
real fica só local/privada (`.gitignore`); aqui vai a seed sintética
`src/data/seed.example.json`, usada quando a real não existe. Contatos
aparecem só com nome, cargo e papel no ciclo de compra; ninguém é
abordado pelo sistema.

## Como rodar

```bash
npm install
npm run seed:import   # opcional, só com a fonte real local
npm run dev           # http://localhost:3000
```

O sistema inteiro é gerado como site estático. A geração local
(`npm run build`, pasta `out-local/`) pode usar a base real local. A
geração para publicação (`npm run build:publicacao`, pasta
`out-publicacao/`) usa sempre a base sintética e falha se a base real
existir no ambiente. A configuração da Cloudflare (`wrangler.jsonc`,
Worker só de arquivos estáticos, endereços públicos desligados) aponta
só para a pasta de publicação e roda a geração segura antes de qualquer
envio. `npm run start` serve essa prévia de publicação localmente;
uso local com a base real é pelo `npm run dev`. Nada foi publicado ainda: conta, login (Cloudflare Access) e
publicação dependem de decisão de Marlon.

Identidade, papéis, banco e backup (etapas 1 a 4 de 5 dos dados compartilhados):
um Worker pequeno atende `/api/*`, valida o token do Cloudflare Access e
guarda pessoas, papéis, RFQs, Pipeline e Workspace no D1 (`migrations/`). RFQs,
oportunidades, mensagens e cards são da equipe ativa inteira, com
autoria da pessoa conectada (sem seletor de autor DEMO), conflito de
edição avisado onde há edição e apagar recuperável por administrador ou
diretora. Card automático é montado no servidor a partir de tipo e lista
fechada de campos: campo extra é recusado e contato/margem não são
gravados nele, então todos leem o mesmo card, sem filtro de leitura por
papel. Dicas da tela são textos fixos e genéricos, visíveis a todos, e o
servidor aceita só os identificadores conhecidos do código. A minuta do
Translator passa pela trava de margem também no servidor; ela detecta
palavras, não garante sigilo, e mensagem digitada à mão fica fora dessa
garantia. RFQ exclusiva é recusada no servidor para `#cotacoes-rfq`.
Mensagem até 5 mil caracteres, minuta até 20 mil, histórico de 50 em 50.
Backup compartilhado (etapa 4) é só do administrador, conferido no
servidor: exporta RFQs com texto completo, Pipeline e Workspace do banco,
incluindo apagados, autoria, datas e versões, lendo em páginas por id e
comparando uma marca (contagem e soma de versões) no início e no fim —
se o banco mudou no meio, refaz até três vezes e depois avisa que o
sistema está em uso, sem gerar arquivo misturado. O arquivo não leva
e-mails, papéis nem a lista de pessoas, só id e nome de quem aparece como
autor, editor ou quem apagou, e contém dados da empresa: guardar em
local seguro. Restaurar só acrescenta o que falta, pelo id, sem
sobrescrever nem apagar; existente diferente é contado na conferência e
não é alterado. As partes ficam numa área temporária (uma linha por
parte) e a confirmação grava tudo num único batch, tudo ou nada; item
restaurado fica marcado com quem restaurou e quando, e a autoria do
arquivo, que pode ter sido alterado à mão, não vale como prova. Autor
ausente não vira pessoa nem acesso: id e nome ficam numa tabela própria,
só para exibir. Mensagem/card mantém o `seq` original se estiver livre;
ocupado, entra no fim do canal e é contado. A conferência mostra a
estimativa de linhas gravadas e, acima de 60 mil, pede confirmação extra
porque pode parar o sistema até 00:00 UTC (limite diário do plano
gratuito). Mensagens e cards antigos deste navegador continuam só
exportáveis; esse arquivo antigo é recusado na restauração compartilhada,
com aviso claro, e os dados antigos não são apagados. Último recurso,
fora do sistema: o D1 Time Travel do plano gratuito guarda 7 dias e
volta o banco inteiro sobrescrevendo o atual; só quem tem acesso à conta
Cloudflare faz, exportando o backup antes se possível, porque tudo
depois do ponto escolhido se perde. Localmente, o teste de
navegador sobe D1 local e token assinado por chave gerada na hora
(`scripts/servidor-e2e.mjs`), sem conta. Nenhum e-mail ou nome da equipe
entra no repositório: o primeiro administrador e a configuração do Access
são secrets preenchidos na Cloudflare. Publicação pelo painel da
Cloudflare ligado ao GitHub, sem terminal: comando de publicação
`npm run deploy` (aplica as migrations no D1 real pelo binding `DB` e só
depois publica; se a migration falhar, não publica) e comando de build
vazio, porque a geração segura roda na publicação. O token de build que
a Cloudflare gera não inclui D1: em My Profile > API Tokens, adicionar
Account > D1 > Edit a esse token antes da primeira publicação.

Verificação: `npm run check` e `npm run test:e2e` (o teste de navegador
roda sobre os arquivos de publicação servidos pelo wrangler).

## Regras duras

- Proposta exclusiva Frictape não se caça: chega inbound, vive no Pipeline.
- Modalidade de compra e estratégia de margem por conta, com fallback
  “Modalidade a confirmar”; margem nunca vaza para a minuta à fábrica.
- Virtusolis não atende onshore; Wolf Safety é cross-sell, não abre conta.
- Nada inventado: sem métrica, preço, prazo ou vencedor sem fonte.
