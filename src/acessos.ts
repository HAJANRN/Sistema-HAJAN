import type { Papel } from './types';

/** Telas do menu. A API confere de novo no servidor (server/equipes.js). */
export type Rota =
  | 'novo-pedido'
  | 'caixaria'
  | 'pedidos-emitidos'
  | 'cargas'
  | 'montagem-pcs'
  | 'vendas-jbs'
  | 'pi-carteira'
  | 'anomalias'
  | 'logistica-dashboard'
  | 'contas-pagar'
  | 'contas-receber'
  | 'financeiro-dashboard'
  | 'cadastros'
  | 'chat'
  | 'usuarios'
  | 'registro';

export const NOME_EQUIPE: Record<Exclude<Papel, 'operacao'>, string> = {
  administracao: 'Administração',
  ti: 'TI',
  logistica: 'Logística',
  vendas: 'Vendas',
};

const LOGISTICA: Rota[] = ['chat', 'cargas', 'anomalias', 'logistica-dashboard', 'novo-pedido', 'caixaria', 'montagem-pcs', 'pedidos-emitidos'];

const TELAS: Record<'logistica' | 'vendas', ReadonlySet<Rota>> = {
  logistica: new Set(LOGISTICA),
  vendas: new Set<Rota>([...LOGISTICA, 'vendas-jbs', 'pi-carteira']),
};

export const gereSistema = (papel: Papel) => papel === 'administracao' || papel === 'ti';

export function podeAbrir(papel: Papel, rota: Rota): boolean {
  if (gereSistema(papel)) return true;
  if (papel === 'logistica' || papel === 'vendas') return TELAS[papel].has(rota);
  return false;
}

/** A tela pedida, se a equipe pode abrir; senão Cargas (todas as equipes abrem). */
export const primeiraTela = (papel: Papel, pedida: Rota): Rota => (podeAbrir(papel, pedida) ? pedida : 'cargas');
