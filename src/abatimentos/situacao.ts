import { sugerir } from './regras.ts';
import type { Grupo, Painel, Titulo } from './tipos.ts';

export interface ParaPedir {
  grupo: Grupo;
  total: number;
  titulo: Titulo;
}

export interface AindaNao {
  grupo: Grupo;
  valor: number;
  motivo: string;
}

function motivoDe(grupo: Grupo): string {
  if (!grupo.disponivel) return 'Falta assinar o documento da devolução.';
  if (!grupo.titulos.length) return 'Não tem boleto a vencer.';
  if (!grupo.titulos.some((t) => t.livre)) return 'O boleto já tem um pedido aguardando.';
  return 'O crédito é maior que os boletos a vencer.';
}

/** O que já dá para pedir e o que ainda não dá. Grupo com tudo pedido ou zerado fica fora das duas listas. */
export function organizar(grupos: Grupo[]): { paraPedir: ParaPedir[]; aindaNao: AindaNao[] } {
  const paraPedir: ParaPedir[] = [];
  const aindaNao: AindaNao[] = [];
  for (const grupo of grupos) {
    if (!grupo.disponivel && !grupo.semAssinatura) continue;
    const sugestao = sugerir(grupo);
    const titulo = grupo.titulos.find((t) => t.titulo === sugestao.titulo);
    if (titulo) {
      const total = grupo.aps.filter((a) => sugestao.aps.includes(a.titulo)).reduce((soma, a) => soma + a.saldo, 0);
      paraPedir.push({ grupo, total, titulo });
    } else aindaNao.push({ grupo, valor: grupo.disponivel || grupo.semAssinatura, motivo: motivoDe(grupo) });
  }
  paraPedir.sort((a, b) => b.total - a.total);
  aindaNao.sort((a, b) => b.valor - a.valor);
  return { paraPedir, aindaNao };
}

/** Acima disso (um fim de semana prolongado) os saldos já podem ter mudado. */
const DIAS_PARA_FICAR_VELHA = 3;
const meiaNoite = (data: Date) => new Date(data.getFullYear(), data.getMonth(), data.getDate()).getTime();

export function estadoPlanilhas(importadas: Painel['importadas'], agora: Date): { nivel: 'ok' | 'velha' | 'falta'; texto: string } {
  const { ap, titulos, ra } = importadas;
  if (!ap || !titulos) return { nivel: 'falta', texto: 'Faltam planilhas para calcular os descontos.' };
  const maisAntiga = new Date([ap, titulos, ra ?? ap].sort()[0]);
  const dias = Math.round((meiaNoite(agora) - meiaNoite(maisAntiga)) / 86_400_000);
  const data = maisAntiga.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' });
  if (dias > DIAS_PARA_FICAR_VELHA) return { nivel: 'velha', texto: `As planilhas são de ${data}. Os valores podem estar desatualizados.` };
  const quando = dias <= 0 ? 'hoje' : dias === 1 ? 'ontem' : `em ${data}`;
  return { nivel: 'ok', texto: `Planilhas atualizadas ${quando}.` };
}
