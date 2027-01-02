# Virtusolis AI Hub

Estrutura comercial da Virtusolis em software: Dashboard, BD Radar,
RFQ Intelligence manual, Technical Translator, Pipeline, guia rápido do
portfólio (Technical Knowledge), Workspace e Dicas da tela — para
Frictape, Roxtec, Dropsafe e Wolf Safety em contas offshore/navais.

## Estado real

Etapa 1 pronta e no GitHub (repositório público por decisão de Marlon):
humano caça RFQ e alimenta o sistema; análise é determinística/assistiva.
A leitura de RFQ com IA usa o Workers AI da própria Cloudflare, sem
chave nem Secret: sem o binding `AI`, o botão fica desativado e o
preenchimento manual funciona igual. A casca visual segue o protótipo:
sidebar no desktop e barra inferior com “Mais” no celular. O item
Caçador de RFQs é agente assistido em teste no portal simulado:
comando, confirmação de login (simulada, nenhum portal abre ainda),
busca, candidatos com evidência e aprovação humana antes de virar RFQ.
O motor de navegador é código separado em `agente/`, testado local e
ainda não hospedado. Portal real (Petronect) é
conector desligado até e-mail corporativo, termos revisados, hospedagem
e custo confirmados; busca automática sem usuário e monitoramento não
existem. Arquitetura e o que é planejado:
[`docs/ARQUITETURA.md`](docs/ARQUITETURA.md).

Dados reais de contatos nomeados nunca entram neste repositório nem nos
arquivos de publicação: a base do Radar (contas, contatos e ofertas)
mora no banco (D1) e chega às telas pela API, conforme o papel de quem
está conectado. A seed sintética `src/data/seed.example.json` é só para
teste local. Contatos aparecem só com nome, cargo e papel no ciclo de
compra, e só para quem pode ver contatos; ninguém é abordado pelo
sistema.

## Como rodar

```bash
npm install
npm run seed:import   # opcional, só com a fonte real local
npm run dev           # http://localhost:3000
```

O sistema inteiro é gerado como site estático, sem dado da base nos
arquivos. A geração para publicação (`npm run build:publicacao`, pasta
`out-publicacao/`) falha se qualquer nome de contato — da base de
exemplo ou da base real local, quando ela existe no ambiente — aparecer
em qualquer arquivo publicado. A configuração da Cloudflare (`wrangler.jsonc`)
aponta só para a pasta de publicação e roda a geração segura antes de
qualquer envio. O endereço `workers.dev` está ligado na configuração
para a publicação protegida pelo Cloudflare Access em todo o tráfego
(All traffic), com as prévias desligadas (`preview_urls: false`), e o
`database_id` é o do D1 `virtusolis` já criado (o id não é segredo).
`npm run start` serve essa prévia de publicação localmente. Nada foi
publicado ainda: publicar só depois de conferir a proteção ativa.

Identidade, papéis, banco, backup e base do Radar (etapas 1 a 5 dos dados compartilhados):
um Worker pequeno atende `/api/*`, valida o token do Cloudflare Access e
guarda pessoas, papéis, RFQs, Pipeline, Workspace e a base do Radar no
D1 (`migrations/`). A base é carregada só pelo administrador (a diretora
não), a partir da planilha oficial convertida no navegador com
`read-excel-file` (carregada só na tela de importação; cerca de 57 KB
minificada) e a mesma conversão do `seed:import`: ao servidor vão só os
campos permitidos, contato sem LinkedIn, e-mail ou telefone. A
conferência mostra novos, alterados, reativados, removidos e iguais com
a estimativa de linhas gravadas; remover mais de 20% das contas ativas
exige confirmação extra, com removidas, total e percentual em destaque,
e contato citando conta que não existe na planilha é recusado nomeando o
contato e a conta citada (órfão de verdade, sem conta, continua listado
como pendência). A confirmação grava só as linhas que
mudaram, tudo ou nada. O identificador vem do nome, porque a planilha
não tem id: conta ou contato renomeado aparece como removido + novo.
Quem sai da planilha fica inativo e some do Radar, do Dashboard e das
sugestões, sem apagar RFQs, oportunidades e cards que citam a conta; se
voltar, é reativado sem duplicar. Contato órfão só se liga a uma conta
numa próxima importação. Quem não pode ver contatos ou margem recebe a
resposta da API sem esses campos, cortados no servidor. A estratégia de
margem por modalidade continua em código público: cortar no servidor
esconde o que vem da base, não a regra, e isso não é sigilo. Sem base
carregada, o administrador vê como carregar e os outros papéis veem
"base ainda não carregada"; nenhuma base de exemplo vai na publicação.
O backup não leva a base: ela se recupera reimportando a planilha. RFQs,
oportunidades, mensagens e cards são da equipe ativa inteira, com
autoria da pessoa conectada (sem seletor de autor DEMO), conflito de
edição avisado onde há edição e apagar sem área de apagados nem
recuperação em RFQ, Pipeline e Cotações. No conflito de RFQ e Pipeline, salvar e reaplicar ficam
desabilitados durante um salvamento em andamento e resposta atrasada
nunca desfaz um estado mais novo. Card automático é montado no servidor a partir de tipo e lista
fechada de campos: campo extra é recusado e contato/margem não são
gravados nele, então todos leem o mesmo card, sem filtro de leitura por
papel. Dicas da tela são textos fixos e genéricos, visíveis a todos, e o
servidor aceita só os identificadores conhecidos do código. A minuta do
Translator passa pela trava de margem também no servidor; ela detecta
palavras, não garante sigilo, e mensagem digitada à mão fica fora dessa
garantia. RFQ exclusiva é recusada no servidor para `#cotacoes-rfq`.
Mensagem até 5 mil caracteres, minuta até 20 mil, histórico de 50 em 50.
Backup compartilhado (etapa 4), em tela própria pelo menu, é só do administrador, conferido no
servidor: exporta RFQs com texto completo, Pipeline, Workspace e os
vínculos de autor restaurado do banco,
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
só para exibir. A conferência conta inválido só como inválido (a soma
fecha com o arquivo) e autor citado ausente da lista de autores bloqueia
dizendo nome, id e quantos itens citam. Num banco zerado, o administrador
pode vincular o autor antigo à pessoa recadastrada, sem trocar o id de
ninguém e podendo desfazer: os itens antigos mostram o nome atual e o
"apagar o próprio" volta a valer, conferido no servidor. O backup
exporta e restaura esses vínculos, sem e-mail. Mensagem/card mantém o `seq` original se estiver livre;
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

Leitura de RFQ com IA: o botão "Ler com IA" envia só o texto colado à
Cloudflare (Workers AI, modelo `@cf/meta/llama-3.3-70b-instruct-fp8-fast`),
com aviso na tela antes do clique, quantas leituras restam para a pessoa
e se a cota da equipe acabou hoje; nada de margem, contatos ou dados da
base vai no pedido. A IA só sugere título, referência, prazo como texto
e lacunas — nada grava sozinho, produtos e exclusividade continuam
calculados pelas regras do servidor, e prazo fora do formato de data
fica como texto editável até a pessoa validar. Resposta cortada ou JSON
inválido vira o aviso "A IA não conseguiu ler este texto; preencha à
mão", sem sugestão parcial, e conta nos limites porque gastou cota.
Limites em um lugar só (`src/domain/leituraIa.ts`): texto até 12 mil
caracteres (acima, recusa pedindo encurtar, nunca corta), saída máxima
de 800 tokens, 5 leituras por pessoa por dia e teto de 9.000 neurons da
equipe por dia (abaixo dos 10.000 gratuitos da conta; é teto local
deste sistema, não controla outro uso na conta nem a janela UTC da
Cloudflare, e sem Workers Paid passar da cota vira recusa, não
cobrança), conferidos no
servidor com reserva pelo pior caso antes da chamada e ajuste pelo
consumo real da resposta quando ele vem. Texto colado e resposta da IA
não são gravados em log nem no banco, só a contagem do dia e as recusas
por cota. Não há chave nem Secret: "configurada" significa que o
binding `AI` existe no `wrangler.jsonc`. No wrangler 4, o binding AI
sempre acessa a Cloudflare real, mesmo com `--local`; o próprio
wrangler avisa "may incur usage charges even in local dev". Por isso,
todo uso local (`npm run start` e servidor e2e) entra por
`tests/e2e/worker-e2e.ts`, que injeta um AI simulado no lugar do
binding real: nenhum uso local chama o Workers AI real nem gasta cota.
Rodar `wrangler dev` direto na entrada publicada é proibido neste
projeto. O Workers AI real ainda não foi testado nesta troca.

Verificação: `npm run check` e `npm run test:e2e` (o teste de navegador
roda sobre os arquivos de publicação servidos pelo wrangler).

## Regras duras

- Proposta exclusiva Frictape não se caça: chega inbound, vive no Pipeline.
- Modalidade de compra e estratégia de margem por conta, com fallback
  “Modalidade a confirmar”; margem nunca vaza para a minuta à fábrica.
- Virtusolis não atende onshore; Wolf Safety é cross-sell, não abre conta.
- Nada inventado: sem métrica, preço, prazo ou vencedor sem fonte.


Gestão 90 dias (`/gestao-90-dias`) é restrita ao administrador e à
diretora: scorecard ponderado com meta de 80%, plano 30/60/90,
baseline, handoff Comercial-Compras e rotina semanal, sem substituir
CRM, ERP ou sistema tributário. A tarefa pessoal Frictape só aparece
na conta do administrador e não entra no backup; o documento da
Gestão 90 dias entra no backup (versões 2 e 3 continuam legíveis).

Cotações (`/cotacoes`): o pedido nasce no botão Pedir cotação de uma RFQ
ou de uma oportunidade do Pipeline (exclusiva Frictape só pelo Pipeline)
e copia só os campos necessários da origem — texto bruto da RFQ, margem,
valor de venda, probabilidade e contatos não entram, e Compras nunca lê
RFQ/Pipeline por aqui. Comercial, diretora e administrador pedem e
editam os campos do Comercial (nova, solicitada ou devolvida);
procurement e administrador editam os campos de Compras (solicitada ou
em cotação); processos e estagiária não acessam. Status: nova →
solicitada → em cotação → cotada (custo, moeda, incoterm, lead time e
validade obrigatórios), com devolução e cancelamento sempre motivados.
Cada mudança fica no histórico com quem, quando e motivo. A lista é
ordenada pela data em que a resposta é necessária, com destaque para
vencidas e alerta de validade vencida; RFQ e Pipeline mostram o status
da cotação ligada. Anexos são só link externo: o sistema não guarda
arquivos. Cotações e o histórico delas entram no backup versão 4
(restaurar só acrescenta pelo id, sem sobrescrever; histórico órfão no
arquivo bloqueia a restauração; versões 2 e 3 continuam legíveis, sem
cotações). PO, importação, entrega, ERP e e-mail
ficam fora desta etapa; o handoff manual em #cotacoes-rfq continua igual.

Caçador agente (`/cacador`): administrador, diretora e comercial
comandam e aprovam; procurement, processos e estagiária não acessam.
Procurement é negado por padrão no servidor: só Cotações e os canais
#cotacoes-rfq e #comex-importacao do Workspace. Senha nunca é salva. Fila, candidatos e auditoria ficam
fora do backup (aprovado já entra como RFQ). Serviço do agente
e gates: [`agente/README.md`](agente/README.md).
