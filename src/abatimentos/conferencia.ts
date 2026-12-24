/** Abatimentos feitos: o que cada um prova e os filtros da aba "Feitos". */
import type { Pedido } from './tipos';

export type Conferencia = 'confirmado' | 'jbs' | 'aguardando' | 'conferir';
export interface FiltroFeitos {
  busca: string;
  de: string;
  ate: string;
}

export function conferenciaDe(p: Pedido): Conferencia {
  if (p.prova) return 'confirmado';
  if (p.situacao === 'entrou') return 'jbs';
  return p.situacao === 'conferir' ? 'conferir' : 'aguardando';
}

const dia = new Intl.DateTimeFormat('pt-BR', { day: '2-digit', month: '2-digit', timeZone: 'America/Fortaleza' });
export const diaCurto = (iso: string) => dia.format(new Date(iso));

/** Só diz "sim" com a resposta lida; feito sem ela não afirma que a JBS respondeu. */
export function aceitou(p: Pedido): string {
  if (p.aceitoEm) return `sim, ${diaCurto(p.aceitoEm)}`;
  if (p.aMao) return 'marcado à mão';
  return p.situacao === 'entrou' ? 'sem registro' : 'não';
}

const simples = (texto: string) => texto.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase();
const diaEmFortaleza = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Fortaleza' });

export function filtrarFeitos(pedidos: Pedido[], { busca, de, ate }: FiltroFeitos): Pedido[] {
  const procura = simples(busca.trim());
  return pedidos
    .filter((p) => {
      if (p.situacao === 'cancelado') return false;
      const dia = diaEmFortaleza.format(new Date(p.criadoEm));
      if ((de && dia < de) || (ate && dia > ate)) return false;
      return !procura || simples(`${p.cliente.nome} ${p.grupoNome} ${p.nf}`).includes(procura);
    })
    .sort((a, b) => b.criadoEm.localeCompare(a.criadoEm));
}

export function resumo(lista: Pedido[]): Record<Conferencia, { quantos: number; total: number }> {
  const soma = { confirmado: { quantos: 0, total: 0 }, jbs: { quantos: 0, total: 0 }, aguardando: { quantos: 0, total: 0 }, conferir: { quantos: 0, total: 0 } };
  for (const p of lista) {
    const grupo = soma[conferenciaDe(p)];
    grupo.quantos += 1;
    grupo.total += p.total;
  }
  return soma;
}
