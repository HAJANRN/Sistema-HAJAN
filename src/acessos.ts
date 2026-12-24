import type { Papel } from './types';

/** Telas do menu (e o chat, que é flutuante). A API confere de novo no servidor (server/usuarios/equipes.js). */
export type Rota =
  | 'novo-pedido'
  | 'caixaria'
  | 'pedidos-emitidos'
  | 'cargas'
  | 'montagem-pcs'
  | 'vendas-jbs'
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

/** Logística e Vendas abrem as mesmas telas. */
const OPERACAO: ReadonlySet<Rota> = new Set<Rota>(['chat', 'cargas', 'anomalias', 'logistica-dashboard', 'novo-pedido', 'caixaria', 'montagem-pcs', 'vendas-jbs', 'pedidos-emitidos']);

export const gereSistema = (papel: Papel) => papel === 'administracao' || papel === 'ti';

/** "Corrigir pedido" no Histórico. */
export const podeCorrigirPedido = gereSistema;

export function podeAbrir(papel: Papel, rota: Rota): boolean {
  if (gereSistema(papel)) return true;
  if (papel === 'logistica' || papel === 'vendas') return OPERACAO.has(rota);
  return false;
}

/** A tela pedida, se a equipe pode abrir; senão Cargas (todas as equipes abrem). */
export const primeiraTela = (papel: Papel, pedida: Rota): Rota => (podeAbrir(papel, pedida) ? pedida : 'cargas');
