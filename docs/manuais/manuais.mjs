// Quais capítulos entram em cada manual. Capítulos repetidos são escritos uma vez só.
const COMUNS = ['entrar', 'chat', 'revisor', 'caixaria', 'carne-com-osso', 'vendas', 'historico', 'cargas', 'dashboard'];

export const MANUAIS = {
  logistica: { titulo: 'Manual Logística e Vendas', arquivo: 'manual-logistica-e-vendas', capitulos: COMUNS },
  adm: { titulo: 'Manual Administração', arquivo: 'manual-administracao', capitulos: [...COMUNS, 'cadastros', 'usuarios', 'registro'] },
};
