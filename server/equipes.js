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
const AREAS_COMUNS = ['/emissor', '/montagem-pcs', '/orders', '/attachments', '/notas', '/anomalias', '/status', '/minha-senha', '/sessoes', '/notificacoes', '/prorrogacoes', '/chat'];

/** Importações e ajustes do servidor: nem a leitura passa para as equipes de operação. */
const SO_GESTAO = ['/gestao', '/emissor/importar', '/cadastros/importar', '/usuarios', '/rescan', '/attachments/flush', '/senha', '/servidor'];

const dentro = (caminho, base) => caminho === base || caminho.startsWith(`${base}/`);

/** Mesmo caminho que o Express casa: sem diferença de maiúsculas, barras repetidas ou barra final. */
function canonico(caminho) {
  let texto = String(caminho ?? '');
  try {
    texto = decodeURIComponent(texto);
  } catch {
    return null;
  }
  return texto.toLowerCase().replace(/\/{2,}/g, '/').replace(/(.)\/+$/, '$1');
}

export function podeAcessarApi(papel, metodo, caminhoBruto) {
  if (!ehEquipe(papel)) return false;
  if (gereSistema(papel)) return true;
  const caminho = canonico(caminhoBruto);
  if (caminho === null) return false;
  const leitura = LEITURA.has(String(metodo).toUpperCase());
  if (SO_GESTAO.some((base) => dentro(caminho, base))) return false;
  // O estoque e as sugestões de carga ficam na guia Vendas: quem vende consulta e, se o e-mail falhar,
  // envia o arquivo à mão.
  if (['/vendas-jbs', '/estoque', '/pedidos-mtz', '/pi-carteira'].some((base) => dentro(caminho, base))) return papel === 'vendas';
  // Cadastros: todos consultam; criar, alterar e excluir é só de Administração e TI, porque o que
  // muda no Cadastros base vale em todo o sistema (pedidos, cargas e PDFs).
  if (dentro(caminho, '/cadastros')) return leitura;
  if (caminho === '/settings') return leitura;
  return AREAS_COMUNS.some((base) => dentro(caminho, base));
}
