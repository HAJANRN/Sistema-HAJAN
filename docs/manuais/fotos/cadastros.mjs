export default [
  {
    nome: 'cadastros', equipe: 'administracao', rota: 'cadastros', altura: 700, recorte: 'main.content',
    pronto: 'text=MERCADO EXEMPLO ALFA',
    marcar: ['button:has-text("Produtos")', 'input[placeholder^="Código ou nome"]', 'button:has-text("Novo") >> nth=-1', 'button:has-text("Editar") >> nth=0', 'button:has-text("Buscar novos no Emissor")'],
  },
  {
    nome: 'cadastros-novo', equipe: 'administracao', rota: 'cadastros', altura: 800,
    preparar: (page) => page.getByRole('button', { name: 'Novo', exact: true }).click(),
    pronto: 'text=Novo: cliente',
    marcar: ['button:has-text("Cadastrar")'],
    recorte: '[role=dialog]',
  },
];
