const loja = (page, n) => page.locator('main.content button:has(svg.lucide-plus)').filter({ hasText: /^$/ }).nth(n).click();

export default [
  {
    nome: 'carne', equipe: 'logistica', rota: 'montagem-pcs', altura: 1660, recorte: 'main.content',
    preparar: async (page) => {
      await page.getByText('Lojas e clientes').click();
      await loja(page, 0);
      await loja(page, 1);
      // o exemplo escrito no campo cita um cliente de verdade: na foto ele é trocado
      await page.locator('input[placeholder^="ex.:"]').evaluate((el) => el.setAttribute('placeholder', 'ex.: nome da carga, semana 50'));
    },
    pronto: 'button:has-text("Pôr produtos") >> nth=1',
    marcar: ['button:has-text("Nova montagem")', 'input[placeholder^="ex.:"]', 'text=Pôr lojas na carga', "button:text-is('Pôr produtos') >> nth=0", 'button:has-text("Ordenar por distância")', 'button:has-text("Salvar montagem")', 'button:has-text("Gerar pedido")'],
  },
];
