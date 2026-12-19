export default [
  {
    nome: 'chat', equipe: 'logistica', rota: 'chat', altura: 820, recorte: 'main.content',
    preparar: (page) => page.locator('main.content').getByText('Vera Exemplo').first().click(),
    pronto: 'text=Saiu cedo',
    marcar: ['main.content button:has(svg.lucide-plus) >> nth=0', 'input[placeholder="Buscar conversa"]', 'textarea[placeholder^="Escreva"]', 'main.content button:has(svg.lucide-paperclip), main.content label:has(svg.lucide-paperclip)'],
  },
];
