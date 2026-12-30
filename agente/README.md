# Serviço do agente do Caçador

Motor de navegador separado do Worker da Cloudflare, porque sessão
assistida longa não cabe num Worker. O sistema Virtusolis comanda,
mostra a fila, guarda candidatos com evidência e auditoria no D1; este
serviço abre o portal, aguarda o login do usuário e busca.

## Estado atual

- Código do serviço testado localmente contra a página simulada; ainda não está hospedado nem ligado ao sistema publicado. A busca simulada da tela roda no Worker com o mesmo conector do domínio.
- Petronect é esqueleto desligado: recusa sem credencial, sem termos
  revisados e sem e-mail corporativo. Não promete busca real.
- Nenhuma senha, cookie ou sessão é salva no sistema, no banco ou em log.

## Gates antes de portal real

1. E-mail corporativo ativo e troca do primeiro administrador.
2. Portal piloto escolhido e termos de uso revisados: se automação for
   proibida, o fluxo fica assistido com usuário presente ou não é feito.
3. Hospedagem do motor escolhida e custo confirmado na fonte oficial
   (Cloudflare Browser Rendering, serviço externo ou VM própria).
   Preço não é afirmado aqui; confirmar antes de contratar.
4. Critérios de busca e limite por execução aprovados.
5. Piloto real com usuário presente e limite baixo de resultados.

Busca agendada sem usuário presente não faz parte do piloto e exige
decisão separada.
