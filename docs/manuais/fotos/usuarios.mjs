export default [
  {
    nome: 'usuarios', equipe: 'administracao', rota: 'usuarios', altura: 700, recorte: 'main.content',
    preparar: async (page) => {
      await page.getByRole('button', { name: 'Novo usuário' }).click();
      // o quadro de uso do disco mostra o computador de quem fotografa: fora da foto
      await page.getByText('Uso do disco').evaluate((el) => (el.closest('section') ?? el.parentElement.parentElement).remove());
    },
    pronto: 'text=ana.adm',
    marcar: ['label:has-text("Nome")', 'label:has-text("Usuário")', 'label:has-text("Senha")', 'label:has-text("Equipe")', 'button:has-text("Criar conta")', "main.content button:has-text('Senha') >> nth=0", 'button:has-text("Encerrar sessões") >> nth=0', 'button:has-text("Desativar") >> nth=0'],
  },
];
