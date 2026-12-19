export default [
  {
    nome: 'revisor', equipe: 'logistica', rota: 'novo-pedido', altura: 1580, recorte: 'main.content',
    // o sistema já traz o nome de uma pessoa neste campo: na foto ele é trocado
    preparar: (page) => page.locator('main.content input').filter({ hasText: '' }).and(page.getByLabel('A/C')).fill('Nome do contato'),
    pronto: 'button:has-text("Gerar pedido e PDF")',
    marcar: ['button:has-text("Buscar clone")', 'text=Dados gerais', 'text=Entrega 1', 'button:has-text("+ Produto")', 'button:has-text("+ Entrega")', 'text=Limite por cliente', 'button:has-text("Gerar pedido e PDF")'],
  },
];
