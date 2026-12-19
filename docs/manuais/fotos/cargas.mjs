const abrir = async (page) => {
  await page.getByRole('button', { name: /Abrir pedido/ }).first().click();
};

export default [
  {
    nome: 'cargas-lista',
    equipe: 'logistica',
    preparar: (page) => page.setViewportSize({ width: 1366, height: 1500 }),
    pronto: '.date-strip + * , button:has-text("Abrir pedido")',
    marcar: ['[aria-label="Visão das cargas"]', '.date-strip', 'input[placeholder^="Pedido, placa"]', 'button:has-text("Abrir pedido")'],
    recorte: 'main.content',
  },
  {
    nome: 'cargas-pedido',
    equipe: 'logistica',
    preparar: async (page) => {
      // janela alta: sem rolagem, o cabeçalho fixo não cobre a foto
      await page.setViewportSize({ width: 1366, height: 1400 });
      await abrir(page);
    },
    pronto: 'button:has-text("Já agendado")',
    marcar: ['text=Placas', 'button:text-is("Em rota")', 'button:text-is("No cliente")', 'button:text-is("Entregue")', 'button:text-is("Recusado")', 'button:has-text("Já agendado")', 'text=+ Observação', 'text=Marcar todas entregues'],
    recorte: 'main.content',
  },
];
