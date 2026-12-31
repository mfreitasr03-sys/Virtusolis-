# Virtusolis AI Hub — Arquitetura

> Documento de arquitetura aprovado para início em 2026-12-16 por Marlon.
> Método de construção: técnica **pstack** (Lauren Tan) como referência de método
> adotada para este projeto a pedido de Marlon — playbooks + princípios,
> entender antes de codar, revisão adversarial, verificação com evidência,
> *verify first, then scale* — combinada à governança de Marlon (branch por
> etapa, testes reais antes de merge, auditoria independente sem limite
> de rodadas e merge só com autorização expressa de Marlon em cada PR).
> Isto **não** afirma que Marlon usa ou instalou pstack nos projetos dele;
> a relação registrada é de convergência independente de método.

## 1. Visão

Estrutura comercial da Virtusolis em software: prospecção qualificada,
análise de RFQ, ponte com a fábrica, pipeline/forecast, conhecimento técnico
com cross-sell, comunicação interna e visão da diretoria — para o portfólio
**Frictape, Roxtec, Dropsafe e Wolf Safety** em contas offshore/navais
(FPSOs, plataformas, embarcações, estaleiros e adjacentes diretos).
**A Virtusolis não atende onshore**; contas fora do núcleo não entram na base.

Princípio operacional da primeira fase: **humano caça RFQ, sistema organiza,
analisa e ajuda a vender**. Automação de portal é a última camada, não a
primeira.

## 2. Escopo por etapa

### Etapa 1 — Estrutura comercial sem Caçador (agora)

- **Dashboard primeiro**: cards e gráficos SVG/CSS de contas, RFQs, Pipeline, prazos e leituras de IA, clicáveis para a tela correspondente sem filtro pré-aplicado, com corte de contatos/margem por papel no servidor, RFQ real em destaque e atalhos, sem repetir a lista de módulos do menu nem o bloco de Backup.
- **BD Radar entra**: consulta da base real (busca/filtros por prioridade,
  maior aderência, portal), detalhe da conta com oferta, cross-sell, portal,
  contatos comprador/especificador e modalidade de compra. Radar nesta etapa
  é inteligência sobre a base conhecida — **não** é monitoramento automático
  de portais nem alerta em tempo real.
- **RFQ Intelligence manual**: humano cola/traz a RFQ; sistema estrutura,
  cruza com o portfólio, sugere oferta/cross-sell, checklist normativo e
  próximas ações. Análise determinística/assistiva nesta etapa.
- **Technical Translator**: minuta formal em inglês para a fábrica e minuta
  em português para o cliente, editável, sem inventar preço, prazo,
  disponibilidade ou especificação.
- **Pipeline Intelligence**: oportunidades editáveis em colunas por estágio, sem arrastar, forecast
  bruto e ponderado, follow-up. Propostas exclusivas Frictape vivem aqui.
- **Guia rápido do portfólio (Technical Knowledge)**: respostas assistivas
  determinísticas e cross-sell, com aviso fixo de dependência de manual
  oficial.
- **Workspace**: canais à esquerda e conversa à direita no desktop; canais `#geral-virtusolis`, `#cotacoes-rfq`,
  `#comex-importacao`, `#bd-operadoras`, com compartilhamento de cards dos
  módulos.
- **Dicas da tela**: sugestões contextuais determinísticas e
  compartilhamento por tela; sem IA nesta etapa e sem ação externa. O nome
  “AI Copilot” só volta quando a IA da Etapa 2 existir.
- **Fora da Etapa 1**: Caçador buscando RFQs em portais, login em portal,
  monitoramento automático, envio real (e-mail/mensagem), abordagem de
  pessoas, deploy/publicação, gasto, contas novas.

### Etapa 2 — IA embarcada

- **Leitura de RFQ com IA**: rota `POST /api/rfq/ia/ler` no Worker chama
  o Workers AI pelo binding `AI` (`wrangler.jsonc`, sem chave nem
  Secret; "configurada" é o binding existir), modelo
  `@cf/meta/llama-3.3-70b-instruct-fp8-fast`, JSON por `response_format`
  com schema, saída máxima de 800 tokens, só com o texto colado pela
  pessoa. A tela avisa antes do clique que o texto vai para a
  Cloudflare, quantas leituras restam para a pessoa e se a cota da
  equipe acabou hoje. Nada de margem, contatos ou dados da base no
  pedido. A IA sugere título, referência, prazo como texto e lacunas;
  nada grava sozinho, a pessoa revisa e salva como hoje. A resposta da
  leitura não leva produtos nem exclusividade: a prévia da RFQ os
  calcula no servidor com a conta. Se o texto colado mudar depois da
  leitura, as sugestões somem. Texto colado é dado, nunca instrução:
  resposta passa por lista fechada de campos, tamanhos e formatos no
  servidor e campo extra é descartado. Prazo fora do formato de data
  continua texto editável até a pessoa validar. Resposta cortada ou
  JSON inválido vira "A IA não conseguiu ler este texto; preencha à
  mão", nunca sugestão parcial, e conta nos limites porque gastou cota.
- Limites em um lugar só (`src/domain/leituraIa.ts`): 12 mil caracteres
  (acima, recusa pedindo encurtar, nunca corta), 5 leituras por pessoa
  por dia e teto local de 9.000 neurons da equipe por dia, abaixo dos
  10.000 gratuitos diários da conta no Workers AI. O contador é por dia
  de São Paulo e não controla outro uso na conta nem a janela UTC da
  Cloudflare; sem Workers Paid, passar da cota gratuita vira recusa da
  Cloudflare, não cobrança. Antes da chamada, reserva
  pelo pior caso (entrada estimada do texto mais instruções, mais os
  800 tokens de saída, pelas taxas do modelo: 26.668 neurons por milhão
  de tokens de entrada e 204.805 por milhão de saída, conferidas na
  tabela oficial em 2026-12-19; no texto máximo, 503 neurons). Depois,
  ajuste pelo consumo real quando a resposta traz `usage.neurons` ou
  tokens de entrada/saída; sem consumo utilizável, fica a reserva.
  Contadores em `migrations/0007_ia_uso.sql` +
  `migrations/0008_ia_neurons.sql` (leituras preservadas, totais antigos
  zerados porque token do provedor anterior não se converte em neuron),
  só totais do dia, sem texto nem resposta, com contador diário de
  recusas por cota. Uma leitura por pessoa por vez (reserva no banco);
  a segunda simultânea é recusada com 409 sem furar a cota; cota
  esgotada é 429. Todos os papéis que criam RFQ usam, inclusive
  processos e estagiária.
- Sem binding `AI`, o botão aparece desativado com explicação e o resto
  funciona igual. Erro ou limite do Workers AI viram aviso claro sem
  perder o texto colado; demora acima do prazo conta a reserva, porque
  a chamada pode terminar depois e gastar cota. No wrangler 4, o
  binding AI sempre acessa a Cloudflare real, mesmo com `--local`; o
  próprio wrangler avisa "may incur usage charges even in local dev".
  Por isso, todo uso local (`npm run start` e servidor e2e) entra por
  `tests/e2e/worker-e2e.ts`, que injeta um AI simulado no lugar do
  binding real: nenhum uso local chama o Workers AI real nem gasta
  cota. Rodar `wrangler dev` direto na entrada publicada é proibido
  neste projeto. O Workers AI real ainda não foi testado nesta troca, e o
  plano Workers Paid não é ativado. Não há porta `LlmProvider` nem
  segundo provedor: um uso só, sem estrutura para o futuro.
- Technical Knowledge com recuperação sobre manuais/documentos aprovados
  e Dicas da tela com IA continuam planejados, não existem.
- Toda saída de IA continua **assistiva**: humano aprova antes de qualquer
  uso externo.

### Etapa 3 — Caçador somente leitura, piloto (por último, com calma)

- Agente de navegador **somente leitura** em um portal piloto, com
  autorização expressa, credencial em cofre, humano aprovando login/MFA,
  sem contornar CAPTCHA/anti-bot, logs/evidências e kill switch.
- Um agente isolado por cliente/conta; submissão de cotação/proposta nunca é
  automática.
- Só escala depois de provar leitura correta no piloto (*verify first,
  then scale*).

## 3. Regras comerciais duras (não negociáveis no código)

1. **Exclusiva Frictape não se caça.** Proposta single-source/exclusiva chega
   inbound e vive só no Pipeline/propostas. Nunca aparece em resultado,
   filtro, KPI ou contador de caça. Contexto Frictape **não exclusivo**
   (ex.: via EPCista/CAPEX) permanece visível.
2. **Modalidade de compra e estratégia de margem por conta**, com fallback
   explícito **“Modalidade a confirmar”** quando não houver evidência:
   - PRIO — RFQ competitiva (AVL): competitividade seletiva, sem desconto
     linear em todo o pacote.
   - Equinor — compra via EPCista/CAPEX: spec-in na engenharia da operadora
     e suprimentos de quem efetivamente compra.
   - Petrobras — licitação LPU/guarda-chuva e Petronect: margem por volume,
     recorrência, certificação e conformidade.
   - MODEC/Frictape — single source/exclusividade: defesa de margem,
     disponibilidade e lead time.
   Estratégia de margem **nunca** vaza para a minuta enviada à fábrica.
3. **Oferta por conta**: maior aderência abre a conta (Frictape 60, sendo 12
   condicionais a helideck confirmado ativo a ativo; Roxtec 7; Dropsafe 3);
   **Wolf Safety é cross-sell** de segurança em área classificada, não abre
   conta. Aptidão do contato não garante aplicação na conta.
4. **Contatos**: exibição só com nome, cargo e papel no ciclo de compra.
   Sem e-mail, telefone ou LinkedIn na UI. **Ninguém é abordado** pelo
   sistema; lista não é autorização de contato.
5. **Nada inventado**: sem métrica, cliente, preço, prazo, certificação,
   valor de pipeline ou vencedor sem fonte verificada. DEMO é rotulado DEMO.
6. **Exemplo real de referência**: RFQ Petrobras/Petronect **7004707427**,
   iluminação industrial para área classificada (Wolf Safety), publicada em
   11/12/2026, prazo 04/01/2027, localizada em fonte pública em 16/12/2026.
   Não se afirma participação da Virtusolis, valor, quantidade ou vencedor.

## 4. Stack recomendada e trade-offs

| Camada | Escolha | Por quê | Trade-off |
|---|---|---|---|
| App | **Next.js + TypeScript** (App Router), site inteiro estático (`output: "export"`) | Arquivos prontos servidos pela Cloudflare (plano gratuito, decisão de Marlon 2026-12-17); mobile-first | Sem página montada no servidor: o que depende de data ou endereço é calculado no navegador |
| UI | CSS próprio com tokens da identidade | Controle total, sem dependência de design system | Componentes construídos à mão |
| Dados do Radar | Base no D1 (etapa 5), carregada da planilha oficial só pelo administrador | Nenhum dado da base nos arquivos publicados; resposta da API cortada por papel no servidor | Importação manual da planilha a cada atualização |
| Dados compartilhados | **Cloudflare D1** (plano gratuito, decisão de Marlon 2026-12-17) atrás do Worker de API | 6 pessoas, mesmo endereço, sem servidor próprio | Migração em etapas: (1) identidade/papéis/banco, (2) RFQs e Pipeline, (3) Workspace, (4) backup, (5) base do Radar |
| IA (leitura de RFQ) | Workers AI pelo binding `AI`, sem chave nem porta de provedor | Mesma conta Cloudflare, plano gratuito, sem conta nova | Cota diária de neurons; modelo real só testável depois de publicar |
| Testes | Vitest (regras/domínio) + typecheck + build | Rápido, roda local e em CI futura | E2E de navegador entra quando houver fluxo crítico |
| Qualidade | ESLint + TypeScript estrito | Pega erro antes da tela | Configuração inicial |

Regra de ouro: **nenhuma dependência externa nova sem necessidade provada**
e nenhum serviço pago/conta nova sem gate explícito de Marlon.

## 5. Camadas (diagrama textual)

```
┌──────────────────────────────────────────────────────────────┐
│ UI mobile-first (Next.js App Router)                         │
│ Dashboard · BD Radar · RFQ Intelligence · Translator ·       │
│ Pipeline · Guia do portfólio · Workspace · Dicas da tela     │
├──────────────────────────────────────────────────────────────┤
│ Módulos (casos de uso) — PLANEJADO (src/modules só tem README)│
│ contas · rfqs · pipeline · workspace · conhecimento          │
├──────────────────────────────────────────────────────────────┤
│ Domínio puro (regras duras, sem framework)                   │
│ modalidade/margem · exclusiva Frictape · forecast · KPIs ·   │
│ classificação assistiva de RFQ · aptidão de contato          │
├──────────────────────────────────────────────────────────────┤
│ Portas: LlmProvider/Clock/AuditLog                           │
│ (PLANEJADOS — ports.ts foi apagado, não existem hoje)         │
├──────────────────────────────────────────────────────────────┤
│ Adaptadores                                                  │
│ Worker de API + D1 (agora) · planilha oficial (fonte)      │
│ análise determinística (agora) · provedor LLM (Etapa 2)      │
└──────────────────────────────────────────────────────────────┘
```

O domínio não conhece Next.js, banco nem provedor de IA. É ele que os
testes atacam primeiro (*verify first*).

## 6. Modelo de dados

Entidades da Etapa 1 (nomes em inglês no código, rótulos em português na UI):

- **Account** (conta): id, nome, prioridade (A/B/C), segmento, potencial,
  helideck (anulável), aderência ao núcleo (`nucleo`/`adjacente`) e portal.
- **Contact** (contato): id, conta (pode ser nula = órfão a resolver), nome,
  cargo e papel no ciclo de compra. **Sem** e-mail, telefone ou LinkedIn
  no modelo de exibição.
- **Offer** (oferta por conta): conta, maior aderência, oferta de abertura,
  cross-sell, contato comprador, contato especificador e próxima ação.
- **Portal** (portal de RFQ/compras da conta): nome, identificado ou não,
  confiança (Alta/Média/Baixa/—) e observação anulável. Ausência de
  evidência é registrada, nunca chutada.
- **Rfq** (RFQ manual ou exemplo real): id, conta, título, origem
  (`manual`/`fonte pública`), processo, portal, produto do portfólio,
  modalidade, prazo, status, natureza (`real`/`demo`), fonte e data da
  fonte. Valor/quantidade/vencedor só com fonte.
- **Opportunity** (pipeline): id, conta, título, estágio, valor opcional,
  probabilidade, forecast ponderado calculado, próxima ação, data de
  follow-up, `exclusiveFrictape` (single-source vive aqui).
- **WorkspaceMessage**: canal, autor conectado, texto ou card montado no
  servidor, horário e versão; compartilhado no D1 (etapa 3,
  `migrations/0003_workspace.sql`), histórico de 50 em 50 por cursor
  estável.
- **AuditEvent (planejado)**: quem/o quê/quando/antes/depois para escrita
  relevante — log de auditoria ainda não implementado.

Normalização conhecida da planilha: nomes de empresa nos contatos podem
divergir do nome da conta (ex.: “MODEC Brasil” → conta “MODEC”; “Saipem
Brasil” → “Saipem”; “DOF Brasil” → “DOF”; “Trident Energy Brasil” →
“Trident Energy”). A conversão compartilhada
(`src/domain/planilhaRadar.ts`, a mesma da tela e do `seed:import`)
aplica mapa de aliases explícito e **não descarta** contato sem conta
correspondente: ele fica órfão, listado como pendência, e só se liga a
uma conta numa próxima importação, sem edição pela tela. O identificador
de conta e contato vem do nome, porque a planilha não tem id: renomear
aparece na conferência como removido + novo.

## 7. Módulos e fluxos principais

1. **Dashboard** → leitura agregada do banco (contas/prioridades, RFQs/prazos, Pipeline por estágio/produto, forecast e IA), cortada por papel no servidor; gráficos SVG/CSS sem biblioteca nova, RFQ real 7004707427 e atalhos.
   Backup compartilhado (etapa 4, só administrador, em tela própria pelo menu) exporta RFQs com
   texto completo, Pipeline, Workspace e vínculos de autor restaurado
   do banco em arquivo JSON
   (versão 2 do formato, data local no nome), incluindo apagados,
   autoria, datas e versões, sem e-mails, papéis ou lista de pessoas —
   só id e nome de quem aparece como autor, editor ou quem apagou.
   Restaurar só acrescenta pelo id, com conferência antes de gravar.
   Mensagens e cards antigos deste navegador continuam só exportáveis
   (arquivo versão 1, recusado na restauração compartilhada) e não são
   apagados. O backup não leva a base do Radar: ela se recupera
   reimportando a planilha oficial.
2. **BD Radar** → busca/filtro → detalhe da conta → oferta, modalidade,
   margem, portal e contatos, lidos do banco pela API com corte por
   papel no servidor (quem não pode ver contatos ou margem recebe a
   resposta sem esses campos). Só o administrador carrega e atualiza a
   base, da planilha oficial convertida no navegador
   (`read-excel-file`, carregada só na tela de importação, cerca de
   57 KB minificada; ao servidor vão só os campos permitidos). A
   conferência mostra novos, alterados, reativados, removidos e iguais
   com estimativa de linhas gravadas; remover mais de 20% das contas
   ativas exige confirmação extra com total e percentual em destaque, e
   contato citando conta inexistente na planilha é recusado nomeando
   contato e conta (órfão sem conta continua pendência listada). A
   confirmação grava só as linhas
   que mudaram, tudo ou nada. Quem sai da planilha fica inativo e some
   do Radar, do Dashboard e das sugestões, sem apagar RFQs,
   oportunidades e cards que citam a conta; se voltar, é reativado sem
   duplicar. Atalho Radar → Workspace leva só o identificador da conta:
   o servidor monta o card com o dado atual do banco, sem contatos e sem
   estratégia de margem, e recusa conta inativa ou inexistente. Sem base
   carregada, o administrador vê como carregar e os outros papéis veem
   "base ainda não carregada"; nenhuma base de exemplo vai na
   publicação.
3. **RFQ Intelligence** → humano cola a RFQ → estrutura + classificação
   assistiva por portfólio → análise com checklist e próximas ações.
   RFQs **compartilhadas no D1** (etapa 2): equipe ativa vê as mesmas,
   com quem criou/alterou e quando; editar todos os campos; produtos e
   exclusividade calculados no servidor pelas mesmas funções de
   `src/domain`; texto até 100 mil caracteres, lista sem o texto
   completo; conflito de edição avisa com a versão atual e oferece
   reaplicar as mudanças, com salvar e reaplicar desabilitados durante
   salvamento em andamento e resposta atrasada sem desfazer estado mais
   novo; apagar confirma e administrador/diretora
   recupera; API fora avisa e não grava no navegador.
   Atalhos RFQ → Pipeline (conta e título pré-preenchidos, exclusiva
   bloqueada chega marcada) e RFQ → Translator (conta, título, referência
   e prazo pré-preenchidos; produto único selecionado, vários/nenhum sem
   escolha do sistema) **existem hoje**.
4. **Technical Translator** → dados da RFQ/conta → minuta EN para fábrica +
   minuta PT para cliente → copiar/compartilhar em `#comex-importacao`.
   Sem preço/prazo/disponibilidade inventados; sem estratégia de margem.
5. **Pipeline** → estágios e forecast → follow-up estratégico → exclusiva
   Frictape só aqui. Oportunidades **compartilhadas no D1** (etapa 2),
   nas mesmas regras de autoria, permissão, conflito, apagar/recuperar e
   atualização ao abrir, voltar e no botão Atualizar; valor e
   probabilidade validados também no servidor. Quem não vê margem não vê
   a estratégia de margem nas telas de RFQ/Pipeline conforme a permissão
   do servidor (as regras estão em código público: é apresentação por
   papel, não sigilo).
6. **Guia rápido do portfólio** → perguntas assistivas + cross-sell, com
   aviso fixo de dependência de manual oficial.
7. **Workspace/Dicas da tela** → mensagens e cards dos quatro canais
   compartilhados no D1 (etapa 3), autor é a pessoa conectada, sem
   seletor DEMO; compartilhar de Radar, RFQ, Translator e Dicas grava no
   banco e só confirma após a resposta do servidor. Sem filtro de
   leitura por papel: card automático nasce sem contato e sem margem —
   cada origem envia tipo e lista fechada de campos, o servidor recusa
   campo desconhecido e monta título e texto com as funções de
   `src/domain`; todos leem o mesmo card. Dicas são textos fixos e
   genéricos, visíveis a todos, sem filtrar nem bloquear; o servidor
   aceita só identificadores de dicas conhecidos do código, nunca texto
   livre. A minuta do Translator passa por `hasMarginLeak` também no
   servidor e é recusada se acusar: a trava detecta palavras, não
   garante sigilo, e mensagem digitada à mão fica fora da garantia.
   RFQ exclusiva é recusada no servidor para `#cotacoes-rfq`. Mensagem
   não é editável; limite de 5 mil caracteres (minuta, 20 mil), aviso
   sem cortar; histórico de 50 em 50 com ordem estável mesmo com
   chegada ou exclusão entre páginas. Apagar e recuperar valem igual
   para mensagem e card, com área de apagados só para administrador e
   diretora. Atualiza ao abrir, ao voltar e no botão Atualizar, sem
   apagar o digitado; API fora avisa e não grava no navegador. Dados
   antigos do navegador não são migrados nem apagados. Nenhuma ação
   externa automática.

## 8. Agentes do sistema

Agente aqui é papel com limite claro, não autonomia solta. Todos começam
determinísticos/assistivos; IA de linguagem entra na Etapa 2 atrás da porta.

| Agente | Faz | Não faz | Aprovação humana |
|---|---|---|---|
| Análise de RFQ | Estrutura RFQ manual, cruza portfólio, checklist | Submeter proposta, afirmar preço/prazo | Antes de qualquer uso externo |
| Conhecimento técnico | Responde com base aprovada, sugere cross-sell | Inventar especificação/certificação | Quando faltar manual oficial, declara a lacuna |
| Tradutor/minuta | Redige EN/PT a partir de dados dados | Inventar condição comercial; vazar margem | Revisão antes de enviar (envio é humano) |
| Dicas da tela | Sugere próximo passo e compartilhamento interno, sem IA hoje | Abordar pessoas, enviar mensagem externa | Compartilhar é ação do usuário |
| Auditor | Revisão adversarial de saída e de mudança de código | Aprovar o próprio trabalho | Auditoria independente, sem limite de rodadas; merge só com autorização expressa de Marlon |
| Caçador (Etapa 3) | Lê portal piloto, somente leitura, com evidência | Login sem humano, CAPTCHA/MFA, submissão | Login, desafio e qualquer escrita |

Controles transversais: **evidência anexada** (fonte/data), **limite de
escopo** por tarefa e parada imediata por ordem de Marlon (“parar por
aqui” vale literalmente). **Log de auditoria** e **kill switch** por
agente/módulo são **planejados**, não existem hoje.

## 9. Skills / playbooks (pstack) a criar e usar

Regras de código para agentes: ver [AGENTS.md](../AGENTS.md).

Playbooks são **planejados**: `docs/playbooks/` hoje só tem um README, sem
playbook versionado. Quando criados, cada um terá entradas, passos fixos,
princípios, saída e critério de pronto.
Princípios que guiam todas: entender antes de codar; evidência antes de
afirmação; revisão adversarial por quem não fez; *verify first, then scale*;
parar no gate.

| Playbook | Entrada | Saída | Pronto quando |
|---|---|---|---|
| Entender antes de codar | Pedido + contexto + dados | Escopo fechado, ambiguidades listadas | Marlon aprova o escopo |
| Análise de RFQ | Texto/processo da RFQ + conta | Estrutura, portfólio, checklist, riscos | Sem campo inventado; fonte citada |
| Estratégia de margem por modalidade | Conta + modalidade + oferta | Estratégia e limites de desconto | Coerente com a modalidade; fora da minuta à fábrica |
| Minuta para fábrica | RFQ estruturada + dados aprovados | Minuta EN + minuta PT editáveis | Sem preço/prazo inventado; revisão humana |
| Qualificação de conta | Conta + contatos + portal | Prioridade, porta de entrada, próxima ação | Papel de compra e lacunas explícitos |
| Revisão adversarial | Diff/saída + escopo | Achados por severidade com evidência | Sem achado crítico/alto aberto |
| Verificação com evidência | Build/testes/tela | Comandos e resultados reais | Verde reproduzível, desktop e mobile |

## 10. Segurança, LGPD e segredos

- Base de contatos é dado pessoal profissional: uso interno de lista,
  **sem abordagem** e sem exposição de e-mail/telefone/LinkedIn na UI.
- A conversão da planilha **descarta** campos sensíveis (e-mail, telefone,
  LinkedIn) no navegador; ao servidor vão só os campos permitidos, e a
  resposta da API corta contatos e margem de quem não pode ver. A
  estratégia de margem por modalidade continua em código público:
  cortar no servidor esconde o que vem da base, não a regra, e isso não
  é sigilo.
- Segredos nunca no código nem no repositório; provedor de IA/banco só com
  cofre e gate. Sem credencial de portal na Etapa 1/2.
- Quando houver banco: autenticação, autorização por papel, RLS, backup e
  log de auditoria antes de qualquer dado real de operação.
- Saída de IA é rascunho assistivo; decisão comercial é humana.

## 11. Testes e qualidade

Regras de código para agentes: ver [AGENTS.md](../AGENTS.md).

- **Domínio primeiro**: testes das regras duras (invariantes da seed —
  somas e vínculos, sem totais fixos —, prioridades, portais,
  compradores diretos, abertura por produto, exclusiva
  Frictape fora da caça, forecast ponderado, modalidade/fallback,
  sanitização da seed).
- **Verificação completa por etapa**: `npm test`, `npm run typecheck`,
  `npm run lint`, `npm run build` e conferência visual desktop/mobile.
- Check que falhou: diagnóstico com log antes de qualquer reexecução.
- Sem ampliar API pública nem exportar wrapper só para teste sem autorização.

## 12. Governança e gates

- Branch por etapa e PR para tudo.
- **Auditorias e merge (decisão de Marlon, 2026-12-16):** auditoria
  independente **sem limite de rodadas**, corrigindo achados entre elas;
  **merge só com autorização expressa de Marlon em cada PR**. Não existe
  autorização automática de merge após auditorias aprovadas.
- Gates que continuam: Caçador buscando RFQ fora; deploy pago,
  provisionamento, gasto e contas novas fora; login em portal fora;
  abordagem de pessoas fora; dados reais de contatos fora do repo público.
- Cada etapa termina com relatório de evidências e decisão pendente única
  para Marlon, quando houver.

## 13. Riscos

- **Portal muda / sessão expira / MFA** (Etapa 3): mitigado por somente
  leitura, piloto único, humano no login e kill switch.
- **Termos do portal**: autorização do usuário não equivale à do portal;
  validar antes do piloto.
- **Dado de lista envelhece**: cargo/empresa mudam; confiança e data da
  fonte acompanham o contato; validar antes de qualquer contato futuro.
- **IA alucina condição comercial**: saída assistiva, campos proibidos,
  revisão humana e evidência obrigatória.
- **Escopo incha**: etapa fechada por vez; Caçador e IA não entram por
  atalho.

## 14. Repositório e privacidade dos dados

- Repositório de destino criado por Marlon em 2026-12-16:
  **`mfreitasr03-sys/Virtusolis-`** (nome com hífen no final), branch `main`.
- **Decisão de Marlon: o repositório fica PÚBLICO**, sem problema para ele.
- Consequência obrigatória: o **código** já está no repositório público
  (Etapa 1 e saneamentos, por branch e PR), mas **dados reais de contatos
  nomeados nunca entram no repositório nem nos arquivos de
  publicação**. A base real mora no banco, carregada da planilha pelo
  administrador; no repo entra apenas a seed sintética de teste
  (`src/data/seed.example.json`), e o `.gitignore` exclui a seed real
  gerada e planilhas.
- A Etapa 1 já está no GitHub; mudanças entram por branch e PR para a
  `main`, com merge só mediante autorização expressa de Marlon em cada PR.
  Dados reais continuam fora do repositório.

### Publicação preparada (Cloudflare, ainda não publicado)

- Decisão de Marlon (2026-12-17): o sistema vai rodar na **Cloudflare,
  plano gratuito, com login (Cloudflare Access)**. O plano gratuito permite
  pouco CPU por acesso, então o sistema inteiro é gerado como **site
  estático** (`output: "export"`), sem página montada no servidor e sem
  OpenNext/vinext. Dashboard e Radar calculam no navegador o que depende
  de data ou de endereço, substituindo a decisão anterior de manter os
  dois no servidor.
- `wrangler.jsonc` aponta apenas para a pasta de publicação
  (`out-publicacao/`), com `workers_dev: true` para a publicação
  protegida pelo Cloudflare Access em todo o tráfego (All traffic) e
  `preview_urls: false`. O `database_id` é o do D1 `virtusolis` já
  criado na Cloudflare; o id não é segredo. `/radar/` redireciona para
  `/radar` mantendo a query; endereço inexistente mostra a página de
  erro.
- **Pastas separadas**: geração local (`out-local/`) e geração para
  publicação (`out-publicacao/`) nunca usam a mesma pasta; as duas ficam
  no `.gitignore`. A configuração da Cloudflare roda a geração segura
  (`npm run build:publicacao`) antes de qualquer envio: ela apaga a
  pasta antiga, gera o site sem dado da base e **falha se qualquer nome
  de contato — da base de exemplo ou da base real local, quando ela
  existe no ambiente — aparecer em qualquer arquivo publicado**.
- Nesta etapa: **nada publicado ainda**; publicar só depois de conferir
  a proteção do Access ativa em All traffic. A leitura de RFQ com IA é
  uma rota do Worker pequeno, com a chave só como Secret.

### Identidade, papéis e banco (etapa 1 de 5, ainda não publicado)

- Decisão de Marlon (2026-12-17): o sistema será usado por **6 pessoas**,
  os dados passam a ser compartilhados no **Cloudflare D1** (gratuito) e
  não há dado real para migrar. Ordem, uma PR por vez: (1) identidade,
  papéis e banco; (2) RFQs e Pipeline; (3) Workspace; (4) backup;
  (5) base do Radar pelo banco.
- Um **Worker pequeno atende só `/api/*`** no mesmo endereço
  (`run_worker_first`); as telas continuam arquivos prontos. A identidade
  vem do **Cloudflare Access**: o Worker valida assinatura (só RS256),
  emissor, destino e validade do token, com troca periódica das chaves
  públicas; e-mail enviado pelo navegador nunca é identidade e não há
  atalho de identidade no código (teste local gera chave, assina o token
  e aponta a configuração local para ela).
- O D1 guarda **pessoas e papéis** (`migrations/0001_pessoas.sql`): id
  interno fixo para autoria futura, e-mail de login único sem diferenciar
  maiúsculas (administrador corrige sem trocar o id), papel, ativo e
  quem alterou/quando. Papéis: administrador (tudo, inclusive pessoas e
  papéis, só ele), diretora (margem e contatos, apaga/restaura tudo),
  comercial (margem e contatos, apaga só o seu), procurement (negado
  por padrão: só Cotações e os canais #cotacoes-rfq e
  #comex-importacao do Workspace, sem margem nem contatos), processos
  (sem contatos nem margem) e estagiária (sem
  contatos, margem nem apagar). Permissão é verificada no servidor.
- Quem entra no login sem cadastro, ou desativado, vê só o aviso;
  desativar corta na próxima ação. Nunca ficar sem administrador ativo é
  regra da própria gravação no banco. O primeiro administrador só nasce
  da configuração (`PRIMEIRO_ADMIN_EMAIL`) se não houver administrador
  ativo; `ACCESS_TEAM_DOMAIN`, `ACCESS_AUD` e esse e-mail são **secrets
  na Cloudflare**, nunca no repositório. Cadastro nunca define senha de
  pessoa já existente: a primeira senha só pelo link de uso único gerado
  pelo administrador (mesmo token de redefinição); a única exceção é o
  primeiro administrador, que exige `PRIMEIRO_ADMIN_SEGREDO` de
  configuração. Exceções temporárias de cadastro fora de @virtusolis vêm
  de `EMAILS_CADASTRO_EXCECAO`, também secret. Login, cadastro e
  esqueci-senha têm limite de tentativas por janela (chave só como hash).
  Verificação em duas etapas por TOTP é obrigatória para todos os
  papéis: cadastro por QR code no primeiro login após definir a senha,
  sessão só depois do código, segredo cifrado no banco com
  `TOTP_CHAVE_CIFRAGEM` (secret), códigos de recuperação de uso único
  só como hash, administrador pode zerar o segundo fator encerrando as
  sessões, tentativas de código limitadas e login do Access não
  contorna a etapa.
  Faltando secret do Access, a API nega tudo
  com aviso claro. As prévias continuam desligadas
  (`preview_urls: false`). `ACCESS_TEAM_DOMAIN` é só o host terminado em
  `.cloudflareaccess.com`, sem `https://`, barra final ou espaços;
  `ACCESS_AUD` é a AUD tag exata da aplicação que protege o Worker:
  exatamente 64 caracteres, só `0-9` e `a-f`; fora desse padrão é
  `variavel-invalida`, nomeando `ACCESS_AUD`. Regra de Marlon (2026-12-19):
  `ACCESS_TEAM_DOMAIN` e `ACCESS_AUD` podem ser gravados pelo agente,
  porque sozinhos não dão acesso; `PRIMEIRO_ADMIN_EMAIL` só Marlon
  digita. A leitura com IA não usa Secret: é o binding `AI`. Quando a identidade é recusada,
  `/api/eu` devolve motivo de lista fixa, a variável inválida quando
  for o caso e três sim/não (cabeçalho do Access chegou, `ctx.access`
  existe e `ctx.access.aud` confere), nunca token, e-mail, AUD, domínio
  ou parte deles. Só em `destino-diferente`, o diagnóstico acrescenta os
  8 primeiros caracteres hexadecimais do SHA-256 de cada `aud` do
  comprovante, na ordem, e do `ACCESS_AUD`, com o tamanho do Secret e a
  lista de tamanhos dos `aud` do comprovante na mesma ordem; nenhum valor
  bruto ou parte dele aparece. Motivo de emissor/destino é pista de diagnóstico, não
  prova de origem do token, porque essas conferências antecedem a da
  assinatura. Proposta registrada e **não ativada**: se o diagnóstico
  mostrar cabeçalho ausente com `ctx.access` presente, Marlon decide se
  uma PR futura usa `ctx.access.getIdentity()` como fonte do e-mail,
  conferindo antes `ctx.access.aud` contra `ACCESS_AUD`; até lá a
  validação atual continua recusando tudo que recusa hoje.
- **Backup compartilhado (etapa 4, `migrations/0004_backup.sql`)**: só
  administrador, conferido no servidor. Exportação sem cópia no banco:
  lê em páginas por id, não grava nada e compara a marca (contagem e
  soma de `versao` de cada tabela) no início e no fim; mudou, refaz até
  três tentativas e depois avisa que o sistema está em uso, sem gerar
  arquivo. O arquivo não leva e-mails, papéis, lista de pessoas nem
  `chave_envio`; contém dados da empresa e a tela manda guardar em local
  seguro. Restauração econômica: área temporária com uma linha por parte
  (bloco JSON abaixo de 2 MB), uma restauração por vez ligada a quem
  começou (cancelar, concluir ou começar outra limpa a anterior) e
  confirmação com `INSERT ... SELECT` sobre `json_each` num único
  `batch`, tudo ou nada, respeitando os limites do plano gratuito (50
  consultas por pedido, 100 parâmetros por consulta, 2 MB por linha,
  30 s por consulta, 10 ms de CPU por pedido e 100 mil linhas gravadas
  por dia contando índices). A conferência mostra novos, iguais,
  diferentes e inválidos por tipo, em categorias exclusivas (inválido só
  como inválido, soma fechando com o arquivo), autor citado ausente da
  lista de autores bloqueando com nome, id e quantidade de itens, e a
  estimativa de linhas gravadas;
  acima de 60 mil, avisa que pode parar o sistema até 00:00 UTC e pede
  confirmação extra. Só acrescenta pelo id: existente diferente é
  contado e mostrado, nunca alterado. Formato, tamanho, estágio, data
  ou id inválido e campo desconhecido bloqueiam tudo; diferença de
  regra de negócio (exclusividade, produtos, trava de margem) não
  bloqueia, mantém o valor do arquivo e é contada, porque um backup
  antigo precisa continuar restaurável. Autor ausente não cria pessoa
  nem atribui ao administrador: id e nome originais ficam em
  `autores_backup`, só para exibir, sem aparecer em Pessoas, sem acesso
  e sem papel. O administrador pode vincular esse autor antigo à pessoa
  atual recadastrada (`migrations/0006_vinculos_autor.sql`, tabela de
  vínculo com quem vinculou e quando, sem trocar o id de ninguém; só
  para id em `autores_backup` que não pertence a pessoa cadastrada, cada
  autor antigo para uma pessoa só, uma pessoa com vários, desfazível só
  pelo administrador): itens antigos mostram o nome atual e o "apagar o
  próprio" vale para eles, conferido no servidor. O backup exporta e
  restaura os vínculos, sem e-mail; vínculo cuja pessoa atual não existe
  neste banco é contado como diferente e não é aplicado. Mensagem/card usa o `seq` original se livre; ocupado ou
  repetido, entra no fim do canal e é contado, com teto de `seq`
  aceito para um valor gigante não travar o AUTOINCREMENT; a ordenação
  do histórico não muda. Item restaurado ganha chave reservada
  (`backup-restaurado:`, que o envio normal não pode usar) e marca de
  quem restaurou e quando, visível na tela; o arquivo pode ter sido
  alterado à mão, então a autoria dele não vale como prova. A
  confirmação compara a marca de novo e repetir após perder a resposta
  não duplica: informa que já foi concluída. Arquivo antigo do
  navegador (versão 1) é recusado com aviso claro e a exportação antiga
  continua. **D1 Time Travel é último recurso, fora do sistema**: no
  plano gratuito guarda 7 dias e volta o banco inteiro sobrescrevendo o
  atual; só quem tem acesso à conta Cloudflare faz, exportando o backup
  antes se possível, porque tudo depois do ponto escolhido se perde.
  Não é executado pelo sistema.
- **Base do Radar no banco (etapa 5)**: contas, contatos e ofertas em
  `migrations/0005_radar.sql`, carregados só pelo administrador da
  planilha oficial convertida no navegador, com conferência e gravação
  só das linhas que mudaram; inativo some das telas e das sugestões sem
  apagar o que cita a conta, e volta reativado sem duplicar. RFQs,
  Pipeline e Workspace já estão
  no banco (etapas 2 e 3, `migrations/0002_rfqs_pipeline.sql` e
  `migrations/0003_workspace.sql`), com chave de envio contra
  duplicidade em queda de conexão, versão contra edição simultânea onde
  há edição e exclusão recuperável. Se a API estiver fora do ar, RFQ,
  Pipeline e Workspace avisam e não gravam no navegador como
  alternativa.
- **Publicação sem terminal** (painel da Cloudflare ligado ao GitHub):
  comando único `npm run deploy`, que aplica as migrations no D1 real
  pelo binding `DB` (`wrangler d1 migrations apply DB --remote`) e só
  depois publica (`wrangler deploy`, que roda a geração segura); se a
  migration falhar, nada é publicado. No painel, o comando de build fica
  vazio. Conferido na documentação oficial (2026-12-17): o token de
  build que a Cloudflare gera para o Workers Builds **não inclui D1**
  (Account Settings read, Workers Scripts/KV/R2 edit, Workers Routes
  edit, User Details/Memberships read), então Marlon adiciona
  **Account > D1 > Edit** a esse token em My Profile > API Tokens antes
  da primeira publicação; sem isso a migration falha e a publicação não
  acontece.

## 15. Decisões pendentes de Marlon (não travam o scaffold)

1. Banco/autenticação: decidido em 2026-12-17 (Cloudflare D1 + Access); falta criar conta, banco, login e secrets.
2. Leitura de RFQ com IA: Workers AI no plano gratuito decidido por Marlon em 2026-12-19, sem conta nem chave de outro provedor; falta publicar a troca e testar o Workers AI real depois do merge autorizado.
3. Papéis/permissões: definidos em 2026-12-17 para 6 pessoas (ver identidade, papéis e banco).
4. Contato órfão Bravante Offshore: criar conta, anexar a outra ou remover?
5. Portal piloto da Etapa 3, quando chegar a hora.
6. Domínio e login (Cloudflare Access): hospedagem decidida por Marlon em
   2026-12-17 (Cloudflare, plano gratuito, Worker de arquivos estáticos);
   conta, login e publicação ainda não feitos.
7. Nome definitivo do repositório (hoje `Virtusolis-`, com hífen no final).

## 16. Existe hoje vs planejado

- **Existe hoje**: casca visual do protótipo (sidebar no desktop, barra
  inferior com “Mais” no celular e Caçador agente em portal simulado e orientação do
  fluxo manual), Dashboard, BD Radar, RFQ Intelligence manual, Technical
  Translator, Pipeline, guia rápido do portfólio, Workspace e Dicas da
  tela; RFQs, Pipeline e Workspace compartilhados no D1 (etapas 2 e 3)
  backup compartilhado da etapa (4) só para o administrador, com
  exportação antiga do navegador mantida, e base do Radar no banco
  (etapa 5) carregada da planilha só pelo administrador; RFQ Petrobras
  7004707427 de fonte pública. Sistema inteiro gerado como site estático
  e configuração da Cloudflare pronta (Worker de arquivos estáticos +
  API `/api/*` de identidade, papéis, pessoas, RFQs, Pipeline e
  Workspace e backup no D1,
  endereços públicos desligados); nada publicado ainda.
- **DEMO/assistivo**: análise determinística de RFQ e do guia. Pipeline
  nasce vazio, sem valor de exemplo tratado como real.
- **Planejado, não existe**: IA além da leitura de RFQ, `LlmProvider`, `Clock`,
  `AuditLog`/log de auditoria, casos de uso em `src/modules`, playbooks
  versionados,
  Caçador de portal, envio real,
  abordagem de pessoas, deploy e cobrança.


### Gestão dos 90 dias (meta individual)

- Tela `/gestao-90-dias` e API `/api/gestao-90` são restritas a
  **administrador e diretora** no servidor; comercial, procurement
  (também negado na rota geral),
  processos e estagiária não veem o item no menu e recebem 403 sem
  nenhum dado. É a meta individual do Coordenador Comercial, não um
  módulo da equipe.
- Documento único versionado em `gestao_90`
  (`migrations/0009_gestao_90_dias.sql`): scorecard com pesos
  20/20/15/15/10/10/5/5 e meta mínima de 80% (score só fecha com
  nota em todos os critérios, calculado no servidor), plano 30/60/90
  com responsável, prazo, status e evidência, baseline de prazo de
  proposta e conversão com fonte única, handoff Comercial-Compras com
  SLA e devolução motivada, rotina semanal e qualidade do CRM.
- CRM, ERP e sistema tributário continuam oficiais e donos dos dados
  deles: não há integração nem cadastro duplicado nesta etapa.
- A tarefa pessoal Frictape fica em `gestao_90_tarefa_pessoal`, por
  pessoa, e só o administrador dono a lê ou grava. A diretora vê a
  nota e a evidência do critério Frictape no scorecard, não a tarefa
  nem o certificado pessoal.
- Backup: o arquivo inclui o documento da Gestão 90 dias
  (restaurar só acrescenta se ainda não existir; existente diferente
  é contado e não sobrescrito). Arquivos versão 2 e 3 continuam
  restauráveis (a versão 2, sem Gestão 90 dias nem Cotações; a 3, sem
  Cotações).
  A tarefa pessoal Frictape fica fora do backup, por ser individual.

### Cotações

- Tela `/cotacoes` e API `/api/cotacoes` (`migrations/0011_cotacoes.sql`,
  tabelas `cotacoes` e `cotacoes_historico`). O pedido nasce do botão
  Pedir cotação numa RFQ ou oportunidade do Pipeline — exclusiva
  Frictape só pelo Pipeline — e copia no servidor só conta, título,
  referência, produto(s) e prazo da RFQ; texto bruto, valor,
  probabilidade, próxima ação, margem e contatos não são copiados nem
  existem na tabela, então a API de Compras nunca os devolve.
- Lados conferidos no servidor (`PERMISSOES.cotacoes`): comercial e
  diretora pedem/editam os campos do Comercial com a cotação nova,
  solicitada ou devolvida; procurement edita os campos de Compras com
  ela solicitada ou em cotação; administrador faz os dois lados;
  processos e estagiária recebem 403 sem dados. Transições em
  `src/domain/cotacoes.ts`: nova → solicitada → em-cotacao → cotada
  (custo, moeda, incoterm, lead time e validade obrigatórios),
  solicitada/em-cotacao → devolvida e qualquer aberta → cancelada,
  sempre com motivo. Campo fora da lista fechada é recusado.
- Autoria, versão com conflito, chave de envio e apagar recuperável
  seguem o padrão de RFQ/Pipeline. Histórico guarda criação, edições,
  transições, apagar e restaurar com quem, quando e motivo. Lista
  ordenada pela data de resposta (sem data por último), com vencida e
  validade vencida destacadas na tela; RFQ/Pipeline mostram o status da
  cotação ligada só para o lado Comercial.
- **Backup versão 4**: cotações e histórico entram no arquivo
  (`cotacoes` e `cotacoesHistorico`), com a marca incluindo as duas
  tabelas e os autores citados nelas. Restaurar só acrescenta pelo id,
  sem sobrescrever (existente diferente é contado e mantido); a cotação
  restaurada ganha a chave reservada `backup-restaurado:cotacoes:<id>`
  e a marca de quem restaurou. Histórico só entra se a cotação existe
  no banco ou entra pelo mesmo arquivo; histórico órfão conta como
  inválido e bloqueia a restauração inteira. A origem é referência
  (tipo e id validados, sem exigir que exista neste banco, porque a
  cotação copia os campos). Arquivo versão 2 ou 3 trazendo cotações é
  recusado. Criar, editar, apagar e recuperar gravam cotação e
  histórico no mesmo batch do D1 (transação: tudo ou nada; conflito de
  versão ou envio repetido não gera histórico). Editar, apagar e
  recuperar gravam um token único da tentativa (`mutacao_id`,
  `migrations/0012_cotacoes_mutacao.sql`, fora do backup) e o histórico
  só entra se a linha estiver com esse token: conflito do mesmo ator
  no mesmo milissegundo não duplica o registro. Recuperar também exige
  a versão lida no UPDATE; apagada de novo em outra versão responde
  409 sem restaurar por cima. Fora desta etapa: PO
  cliente/fábrica, importação, entrega, ERP, e-mail e anexos no
  sistema (só link externo). Handoff manual da Gestão 90 e o canal
  #cotacoes-rfq não mudam.

### Caçador de RFQs agente (portal simulado)

- Tela `/cacador` e API `/api/cacador`: administrador, diretora e
  comercial comandam, confirmam login, aprovam e rejeitam com motivo;
  procurement, processos e estagiária recebem 403 sem
  dados e não veem o item no menu. Permissão conferida no servidor.
- Fluxo: comando cria tarefa `aguardando_login`; usuário loga no
  portal (senha, 2FA e CAPTCHA fora do sistema, nunca salvos); ao
  confirmar, o agente busca dentro do limite e grava candidatos com
  evidência em `cacador_candidatos` (`migrations/0010_cacador_agente.sql`),
  deduplicados por portal+número. Frictape exclusiva e onshore são
  filtrados e nunca viram candidato. Aprovar cria uma única RFQ, sem
  contato nem margem automáticos; nada entra direto no Pipeline e
  CRM/ERP/tributário não são alterados.
- Motor de navegador é serviço separado do Worker (`agente/motor.ts`):
  fila, sessão assistida, timeout, cancelamento e parada segura.
  Hoje é código testado localmente contra a página simulada, ainda não
  hospedado nem ligado ao sistema publicado; a busca simulada da tela
  roda no Worker com o mesmo conector do domínio. Petronect é
  adaptador desligado que recusa sem credencial.
- Gates para portal real: e-mail corporativo e troca do primeiro
  administrador, portal piloto com termos revisados, hospedagem do
  motor e custo confirmados na fonte, critérios aprovados e piloto
  com usuário presente. Busca agendada sem usuário exige decisão
  separada.
- Backup avaliado: fila, candidatos e auditoria do Caçador ficam fora
  do arquivo de backup; candidato aprovado já entra como RFQ e
  pendente se recupera refazendo a busca; aprovar recusa referência
  que já existe como RFQ, para restore não gerar segunda RFQ do mesmo
  achado. Auditoria operacional vive
  em `cacador_auditoria`, sem senha, token ou cookie.
