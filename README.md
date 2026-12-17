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

Identidade, papéis e banco (etapas 1 e 2 de 5 dos dados compartilhados):
um Worker pequeno atende `/api/*`, valida o token do Cloudflare Access e
guarda pessoas, papéis, RFQs e Pipeline no D1 (`migrations/`). RFQs e
oportunidades são da equipe ativa inteira, com autoria, conflito de
edição avisado e apagar recuperável por administrador ou diretora. Até a
etapa (4), o backup cobre só mensagens e cards do Workspace, que ainda
estão no navegador; arquivo antigo com RFQs/Pipeline restaura só esses e
avisa o que foi ignorado. Localmente, o teste de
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
