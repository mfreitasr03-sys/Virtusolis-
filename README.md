# Virtusolis AI Hub

Estrutura comercial da Virtusolis em software — Dashboard, BD Radar,
RFQ Intelligence, Technical Translator, Pipeline Intelligence,
Technical Knowledge, Workspace e AI Copilot, para o portfólio Frictape,
Roxtec, Dropsafe e Wolf Safety em contas offshore/navais.

**Etapa 1 (atual): sem Caçador.** Humano caça RFQ e alimenta o sistema;
IA embarcada (Etapa 2) e Caçador somente leitura em portal piloto
(Etapa 3) vêm depois, gradualmente. Arquitetura completa em
[`docs/ARQUITETURA.md`](docs/ARQUITETURA.md).

Método de construção: técnica pstack (Lauren Tan) como referência de
método adotada para este projeto — playbooks + princípios, entender antes
de codar, revisão adversarial, verificação com evidência,
*verify first, then scale* — com a governança de Marlon (testes reais,
auditoria independente, gates explícitos).

## Estado da Etapa 1 (local)

Dashboard, BD Radar, RFQ Intelligence manual, Technical Translator,
Pipeline, Technical Knowledge, Workspace e Copilot funcionais localmente,
com persistência no navegador. Construção local primeiro; GitHub só quando
o projeto estiver pronto (push único em branch, PR, duas auditorias
independentes e merge pela autorização já concedida por Marlon).

## Como rodar (local)

```bash
npm install
npm run seed:import   # opcional, só com a fonte real local; sem ela o app usa a seed sintética
npm run dev           # http://localhost:3000 — Dashboard
```

Verificação:

```bash
npm test
npm run typecheck
npm run lint
npm run build
```

## Dados: real vs sintético vs DEMO

- **Real (só local/ambiente privado):** base de 70 empresas, 106 contatos,
  70 ofertas e portais da lista oficial; KPIs do Dashboard; RFQ real
  Petrobras/Petronect 7004707427 (fonte pública, prazo 04/01/2027).
- **Repositório público:** o repositório de destino
  (`mfreitasr03-sys/Virtusolis-`) fica público por decisão de Marlon.
  **Dados reais de contatos nomeados nunca entram no repositório** — a
  seed real gerada é excluída pelo `.gitignore`; no repo vai apenas a seed
  sintética/anonimizada `src/data/seed.example.json`, usada automaticamente
  quando a seed real não existe.
- **DEMO/assistivo:** classificação determinística de RFQ e personas do
  Workspace. O Pipeline nasce vazio: nenhum valor de exemplo é tratado
  como real.
- **Inexistente até gate:** Caçador de portal, login em portal, envio real,
  abordagem de pessoas, deploy, cobrança.

Contatos são exibidos só com nome, cargo e papel no ciclo de compra.
Ninguém é abordado pelo sistema.

## Estrutura

```
app/                  UI (Next.js App Router) — Dashboard primeiro
src/domain/           regras duras puras (modalidade/margem, exclusiva
                      Frictape, forecast, KPIs, classificação de RFQ)
src/data/             porta Repository + seed local / sintética
src/modules/          casos de uso por módulo (fatias seguintes)
src/components/       componentes de UI compartilhados
scripts/              importador da seed com sanitização e validação
tests/                testes de regra e da seed real local
docs/ARQUITETURA.md   arquitetura, agentes, skills/playbooks e gates
docs/playbooks/       playbooks pstack versionados
```

## Regras duras

- Proposta exclusiva Frictape não se caça: chega inbound e vive só no
  Pipeline/propostas.
- Modalidade de compra e estratégia de margem por conta, com fallback
  “Modalidade a confirmar” sem evidência; margem nunca vaza para a minuta
  enviada à fábrica.
- Virtusolis não atende onshore; Wolf Safety é cross-sell, não abre conta.
- Nada inventado: sem métrica, preço, prazo ou vencedor sem fonte.
