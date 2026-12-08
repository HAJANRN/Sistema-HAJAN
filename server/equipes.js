/**
 * Equipes que entram no sistema e o que cada uma pode chamar na API. Administração e TI usam
 * tudo; logística e vendas trabalham com pedidos, cargas e anomalias (vendas também com a tela
 * de Vendas). O que não está listado aqui fica só para Administração e TI.
 */
export const EQUIPES = ['administracao', 'ti', 'logistica', 'vendas'];
export const ehEquipe = (papel) => EQUIPES.includes(papel);
export const gereSistema = (papel) => papel === 'administracao' || papel === 'ti';

const LEITURA = new Set(['GET', 'HEAD', 'OPTIONS']);

/** Áreas do dia a dia, abertas para logística e vendas. */
const AREAS_COMUNS = ['/emissor', '/montagem-pcs', '/orders', '/attachments', '/notas', '/anomalias', '/status'];

/** Importações e ajustes do servidor: nem a leitura passa para as equipes de operação. */
const SO_GESTAO = ['/emissor/importar', '/cadastros/importar', '/usuarios', '/rescan', '/attachments/flush', '/senha', '/servidor'];

const dentro = (caminho, base) => caminho === base || caminho.startsWith(`${base}/`);

export function podeAcessarApi(papel, metodo, caminho) {
  if (!ehEquipe(papel)) return false;
  if (gereSistema(papel)) return true;
  const leitura = LEITURA.has(String(metodo).toUpperCase());
  if (SO_GESTAO.some((base) => dentro(caminho, base))) return false;
  if (dentro(caminho, '/vendas-jbs')) return papel === 'vendas';
  // Cadastros: todos consultam; o cadastro rápido da venda cria cliente ou produto.
  if (dentro(caminho, '/cadastros')) return leitura || (metodo === 'POST' && /^\/cadastros\/[^/]+$/.test(caminho));
  if (caminho === '/settings') return leitura;
  return AREAS_COMUNS.some((base) => dentro(caminho, base));
}
