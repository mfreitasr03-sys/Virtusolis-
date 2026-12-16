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

Verificação: `npm test`, `npm run typecheck`, `npm run lint`,
`npm run build`.

## Regras duras

- Proposta exclusiva Frictape não se caça: chega inbound, vive no Pipeline.
- Modalidade de compra e estratégia de margem por conta, com fallback
  “Modalidade a confirmar”; margem nunca vaza para a minuta à fábrica.
- Virtusolis não atende onshore; Wolf Safety é cross-sell, não abre conta.
- Nada inventado: sem métrica, preço, prazo ou vencedor sem fonte.
