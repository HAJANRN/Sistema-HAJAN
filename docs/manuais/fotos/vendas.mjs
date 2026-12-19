export default [
  {
    nome: 'vendas-abas', equipe: 'logistica', rota: 'vendas-jbs', altura: 768, recorte: 'main.content',
    preparar: (page) => page.locator('main.content').getByText('Atualizar arquivos').click(),
    pronto: 'text=CORTE DIANTEIRO EXEMPLO >> nth=0',
    marcar: ['main.content >> text=Estoque >> nth=0', 'main.content >> text=Vendas registradas', 'main.content >> text=Sugestões de carga', 'main.content >> text=PIs da carteira', 'main.content >> text=Atualizar arquivos', 'button:has-text("Nova venda")'],
  },
  {
    nome: 'vendas-nova', equipe: 'logistica', rota: 'vendas-jbs', altura: 1000, recorte: 'main.content',
    preparar: async (page) => {
      await page.getByRole('button', { name: 'Nova venda' }).click();
      const campo = (rotulo) => page.getByLabel(rotulo).first();
      await campo('Empresa').fill('EXE');
      await campo('Número do pedido mãe').fill('5001');
      await campo('Vendedor').fill('Vendedor Exemplo');
      await campo('Código do cliente').fill('1001');
      await campo('Loja').fill('1');
      await campo('Nº do pedido do cliente').fill('7001');
      const linha = page.locator('main.content table tbody tr').first().locator('input');
      await linha.nth(0).fill('900001');
      await linha.nth(0).press('Tab');
      await linha.nth(2).fill('20');
      await linha.last().fill('100');
      await linha.last().press('Tab');
      // a tabela rola para o lado ao digitar: volta ao começo para o código aparecer
      await linha.nth(0).evaluate((el) => {
        for (let pai = el.parentElement; pai; pai = pai.parentElement) pai.scrollLeft = 0;
      });
    },
    pronto: 'text=MERCADO EXEMPLO ALFA >> nth=0',
    marcar: ['label:has-text("Embarque")', 'label:has-text("Número do pedido mãe")', 'label:has-text("Código do cliente")', 'button:has-text("+ Cliente")', 'main.content table tbody tr input >> nth=0', 'button:has-text("+ Produto")', 'button:has-text("Salvar e baixar")'],
  },
];
