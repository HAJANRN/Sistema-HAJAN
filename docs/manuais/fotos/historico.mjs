export default [
  {
    nome: 'historico', equipe: 'logistica', rota: 'pedidos-emitidos', altura: 900, recorte: 'main.content',
    preparar: (page) => page.locator('tr', { hasText: 'ATACADO EXEMPLO GAMA' }).first().click(),
    pronto: 'button:has-text("Corrigir pedido")',
    marcar: ['input[placeholder^="Número, unidade"]', 'tr:has-text("ATACADO EXEMPLO GAMA") >> nth=0', 'button:has-text("Baixar PDF")', 'button:has-text("Corrigir pedido")'],
  },
];
