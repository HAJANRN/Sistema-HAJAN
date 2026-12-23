/**
 * Histórico do pedido: texto que a equipe edita na tela da carga, mais linhas que o servidor
 * acrescenta sozinho quando algo muda. Cada linha leva data/hora de Brasília e quem alterou.
 */
import { REFUSAL_LABELS } from '../base/reasons.js';

export const LIMITE_HISTORICO = 20000;
const FUSO_BRASIL_MS = 3 * 60 * 60 * 1000;
const SEM_AUTOR = 'sem login';
const LINHA_CARIMBADA = /^\d{2}\/\d{2}\/\d{4} \d{2}:\d{2} · /;

const STATUS = { pendente: 'pendente', em_rota: 'em rota', no_cliente: 'no cliente', entregue: 'entregue', recusado: 'recusado' };

const doisDigitos = (n) => String(n).padStart(2, '0');

/** "07/12/2026 14:20 · autor" no horário de Brasília. */
export function carimbo(agora = new Date(), autor = '') {
  const d = new Date(agora.getTime() - FUSO_BRASIL_MS);
  const data = `${doisDigitos(d.getUTCDate())}/${doisDigitos(d.getUTCMonth() + 1)}/${d.getUTCFullYear()}`;
  const hora = `${doisDigitos(d.getUTCHours())}:${doisDigitos(d.getUTCMinutes())}`;
  return `${data} ${hora} · ${String(autor ?? '').trim() || SEM_AUTOR}`;
}

export const linhaHistorico = (texto, agora, autor) => `${carimbo(agora, autor)} · ${texto}`;

/** Acrescenta linhas ao fim do histórico, sem passar do limite (corta as mais antigas). */
export function acrescentar(historico, linhas) {
  if (!linhas.length) return historico ?? null;
  const texto = [historico, ...linhas].filter(Boolean).join('\n');
  return texto.length > LIMITE_HISTORICO ? texto.slice(texto.length - LIMITE_HISTORICO) : texto;
}

/** Tira "dd/mm/aaaa hh:mm · autor · " do começo de uma linha já carimbada. */
const semCarimbo = (linha) =>
  (LINHA_CARIMBADA.test(linha) ? linha.replace(/^\d{2}\/\d{2}\/\d{4} \d{2}:\d{2} · [^·]*· /, '') : linha).trim();

/**
 * Texto editado na tela: linhas que já estavam salvas ficam como estão; linha nova ou alterada
 * ganha carimbo com data e autor (mesmo que já tivesse carimbo antigo).
 */
export function carimbarLinhasNovas(anterior, novo, agora, autor) {
  const texto = String(novo ?? '').replace(/\s+$/, '');
  if (!texto.trim()) return null;
  const salvas = new Set(String(anterior ?? '').split(/\r?\n/));
  return texto
    .split(/\r?\n/)
    .map((linha) => {
      if (!linha.trim() || salvas.has(linha)) return linha;
      return linhaHistorico(semCarimbo(linha), agora, autor);
    })
    .join('\n')
    .slice(0, LIMITE_HISTORICO);
}

const mostrar = (valor) => {
  if (valor === null || valor === undefined || valor === '') return '—';
  const texto = String(valor).replace(/\s+/g, ' ').trim();
  return texto.length > 200 ? `${texto.slice(0, 200)}…` : texto;
};
const simNao = (valor) => (valor == null ? '—' : valor ? 'sim' : 'não');
const dataBr = (valor) => {
  const m = String(valor ?? '').match(/^(\d{4})-(\d{2})-(\d{2})/);
  return m ? `${m[3]}/${m[2]}/${m[1]}` : mostrar(valor);
};
const motivo = (r) => (r ? (REFUSAL_LABELS[r] ?? r) : '—');

/** Frases do que mudou numa entrega (linhas do banco antes e depois). */
export function mudancasEntrega(antes, depois, seq, cliente) {
  const frases = [];
  const mudou = (c) => (antes[c] ?? null) !== (depois[c] ?? null);
  const add = (texto) => frases.push(`Entrega ${seq} (${cliente}): ${texto}`);
  if (mudou('status')) add(`${STATUS[antes.status] ?? antes.status} → ${STATUS[depois.status] ?? depois.status}`);
  if (mudou('observation')) add(depois.observation ? `observação "${mostrar(depois.observation)}"` : 'observação removida');
  if (mudou('reason')) add(depois.reason ? `anomalia "${motivo(depois.reason)}"` : `anomalia "${motivo(antes.reason)}" removida`);
  if (mudou('note')) add(`motivo descrito: "${mostrar(antes.note)}" → "${mostrar(depois.note)}"`);
  if (mudou('scheduled_at')) add(`agendamento ${dataBr(antes.scheduled_at)} → ${dataBr(depois.scheduled_at)}`);
  if (mudou('resale')) add(`revenda ${simNao(antes.resale)} → ${simNao(depois.resale)}`);
  if (mudou('resale_date')) add(`data da revenda ${dataBr(antes.resale_date)} → ${dataBr(depois.resale_date)}`);
  if (mudou('lombador')) add(`lombador ${simNao(antes.lombador)} → ${simNao(depois.lombador)}`);
  return frases;
}

/** Frases do que mudou nos campos do pedido (antes: linha do banco; patch: o que chegou). */
export function mudancasPedido(antes, patch) {
  const limpo = (v) => String(v ?? '').trim() || null;
  const frases = [];
  if (patch.plates !== undefined && limpo(patch.plates) !== (antes.plates ?? null))
    frases.push(`Placas: "${mostrar(antes.plates)}" → "${mostrar(limpo(patch.plates))}"`);
  if (patch.listNote !== undefined && limpo(patch.listNote) !== (antes.list_note ?? null))
    frases.push(`Anotação: "${mostrar(antes.list_note)}" → "${mostrar(limpo(patch.listNote))}"`);
  if (patch.branchInstruction !== undefined && limpo(patch.branchInstruction) !== (antes.branch_instruction ?? null))
    frases.push(`Instrução da filial: "${mostrar(antes.branch_instruction)}" → "${mostrar(limpo(patch.branchInstruction))}"`);
  if (patch.deliveryDate !== undefined) {
    const atual = antes.delivery_date_override ?? antes.delivery_date ?? null;
    const nova = patch.deliveryDate ?? antes.delivery_date ?? null;
    if (nova !== atual) frases.push(`Data-base da entrega: ${dataBr(atual)} → ${dataBr(nova)}`);
  }
  return frases;
}
