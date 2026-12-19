export default [
  {
    nome: 'dashboard', equipe: 'logistica', rota: 'logistica-dashboard', altura: 1000, recorte: 'main.content',
    pronto: 'text=Entregas por status',
    marcar: ['button:has-text("Este mês")', 'text=Finalizadas', 'text=Entregas por status', 'text=Pedidos e entregas por tipo'],
  },
];
