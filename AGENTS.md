# Regras para agentes de código

## Antes de codar
1. Leia o código que vai mudar e procure quem o usa.
2. Escreva em até 10 linhas: o que muda, o que NÃO pode mudar e como vai provar.
3. Se uma regra de negócio aceitar duas leituras, pare e pergunte com um exemplo concreto de cada leitura. Não escolha em silêncio.

## Ao codar
4. Subtraia antes de adicionar. Reutilize ou apague antes de criar.
5. Nada para o futuro: sem interface, campo, parâmetro, pasta ou export sem uso hoje.
6. Cada regra e cada dado em um lugar só.
7. Não engula erro. Só confirme "salvo" depois de gravar de verdade.
8. Entrada inválida gera aviso claro. Nunca converta por adivinhação.
9. A tela só promete o que existe. Não chame de IA o que é regra fixa.
10. Comentário explica o porquê, nunca o que a linha faz nem o histórico da tarefa.
11. Mude só o que foi pedido. Achou outro problema? Relate, não corrija.

## Testes
12. Bug: primeiro o teste que falha, depois a correção.
13. Teste comportamento, não constante nem detalhe interno. Nome do teste descreve o comportamento, sem código de tarefa.
14. Ao mudar regra, busca ou palavra-chave, compare as respostas da `main` e da branch para as mesmas entradas. Toda diferença precisa ter sido pedida.

## Antes de abrir a PR
15. Rode `npm run check` e `npm run test:e2e`. Build verde não prova que a tela funciona.
16. Use a tela alterada no navegador, desktop e celular, inclusive com: campo vazio, valor inválido, dois cliques, gravação que falha, localStorage bloqueado e data vencida. Teste os casos que se aplicam.
17. Renomeou ou apagou algo? Procure o nome antigo em código, testes, comentários e docs.
18. Releia o diff inteiro como revisor e corte o que não for necessário para o pedido.

## Entrega
19. Uma PR por tarefa, com: o que mudou; o que foi comparado com a `main`; o que foi testado e o resultado; o que NÃO foi testado.
20. Nunca escreva que testou algo que não executou.
21. Abra a PR e pare. Merge só com autorização expressa de Marlon, no commit exato que ele indicar.
22. Dados reais de contatos e segredos nunca entram no repositório.
23. Achado de auditoria que puder se repetir vira teste. Só vira regra aqui se não der para automatizar; nesse caso, junte ou remova outra.
