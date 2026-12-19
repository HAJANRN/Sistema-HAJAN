export default [
  {
    nome: 'registro', equipe: 'administracao', rota: 'registro', altura: 800, recorte: 'main.content',
    pronto: 'text=Entrou no sistema >> nth=0',
    marcar: ['input[placeholder^="Buscar por usuário"]', 'select:visible', 'button:has-text("Pausar")'],
  },
];
