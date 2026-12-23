const base = { equipe: 'logistica', rota: 'anomalias', recorte: 'main.content' };
const nova = async (page) => {
  await page.getByRole('button', { name: 'Nova anomalia' }).first().click();
};
const abrir = (nf) => async (page) => {
  await page.setViewportSize({ width: 1366, height: 3200 });
  await page.getByRole('row').filter({ hasText: nf }).getByRole('button').first().click();
  await page.locator('input[name="ce"]').waitFor();
};

export default [
  { ...base, nome: 'anom-lista', altura: 760, recorte: null, pronto: 'table', marcar: ['button:has-text("Nova anomalia")', '.anom-etapas', '.anom-chips'] },
  {
    ...base,
    nome: 'anom-nova',
    preparar: async (page) => {
      await page.setViewportSize({ width: 1366, height: 1600 });
      await nova(page);
      await page.locator('#anomalia-nf-campo').fill('900101');
      await page.locator('.anomalia-sugestoes button').first().click();
      await page.getByRole('button', { name: 'Adicionar produto' }).waitFor();
      await page.setViewportSize({ width: 1366, height: 950 });
      await page.evaluate(() => scrollTo(0, 0));
    },
    pronto: '#anomalia-nf-campo',
    recorte: null,
    marcar: ['#anomalia-nf-campo', '.anomalia-ficha select', '.anomalia-itens', 'button:has-text("Criar anomalia")'],
  },
  {
    ...base,
    nome: 'anom-topo',
    recorte: null,
    preparar: async (page) => {
      await abrir('900102')(page);
      await page.setViewportSize({ width: 1366, height: 600 });
      await page.evaluate(() => scrollTo(0, 0));
    },
    pronto: '.anom-passos',
    marcar: ['.anom-passos', '.anom-falta', 'button:has-text("Marcar ok recebido")'],
  },
  {
    ...base,
    nome: 'anom-ce',
    preparar: abrir('900102'),
    pronto: 'input[name="ce"]',
    recorte: '.anom-bloco-ce',
    marcar: ['input[name="ce"]', 'text=Anexar arquivos', 'button:has-text("Copiar assunto")', 'button:has-text("Copiar texto")', 'a:has-text("Abrir no e-mail")'],
  },
  {
    ...base,
    nome: 'anom-botoes',
    preparar: abrir('900103'),
    pronto: '.anom-passos',
    recorte: '.anomalia-ficha > .emissor-acoes',
    marcar: ['.anomalia-ficha > .emissor-acoes button[type="submit"]', 'button:has-text("Avançar para")', 'button:has-text("Cancelar anomalia")'],
  },
];
