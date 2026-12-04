import type { LojaPcs } from '../api';

const semAcento = (texto: string) => texto.normalize('NFD').replace(/[̀-ͯ]/g, '');

/** Nome sem "#(...)#" e sem "(código)" no fim, como o servidor guarda o nome da loja. */
const nomeLimpo = (nome: string) =>
  String(nome ?? '')
    .replace(/#\(.*?\)#/g, ' ')
    .replace(/\(\s*\d+\s*\)\s*$/, ' ')
    .replace(/\s+/g, ' ')
    .trim();

/** Mesma chave de loja do servidor (`chaveLoja` em montagemPcs.js). */
export const chaveLojaDoNome = (nome: string) =>
  semAcento(nomeLimpo(nome).toUpperCase())
    .replace(/[^A-Z0-9 ]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

const ESCRITORIO = /^(ESC\b|SEM DESTINO)/i;
const busca = (texto: string) => semAcento(String(texto ?? '').toLowerCase());

/**
 * Clientes do cadastro que ainda não receberam PÇS (não estão no histórico de lojas): todos, ou os
 * achados pelo nome, código ou cidade. Cada um vira uma loja nova para pôr na carga, já com o
 * cliente escolhido.
 */
export function lojasDoCadastro(
  clientes: { codigo: string; nome: string; cidade?: string; uf?: string }[],
  lojas: LojaPcs[],
  termo: string,
  limite = Infinity,
): { loja: LojaPcs; cliente: string }[] {
  const procurado = busca(termo).trim();
  const chaves = new Set(lojas.map((l) => l.chave));
  const codigos = new Set(lojas.map((l) => l.codigo).filter(Boolean));
  const achados: { loja: LojaPcs; cliente: string }[] = [];
  for (const cliente of clientes) {
    if (achados.length >= limite) break;
    const codigo = String(cliente.codigo ?? '').trim();
    if (ESCRITORIO.test(cliente.nome) || !codigo || /^0+$/.test(codigo)) continue;
    const chave = chaveLojaDoNome(cliente.nome);
    if (!chave || chaves.has(chave) || codigos.has(codigo)) continue;
    if (procurado && !busca(`${cliente.nome} ${codigo} ${cliente.cidade ?? ''}`).includes(procurado)) continue;
    achados.push({
      cliente: cliente.nome,
      loja: {
        chave,
        nome: nomeLimpo(cliente.nome),
        cidade: cliente.cidade || null,
        uf: cliente.uf || null,
        codigo,
        vezes: 0,
        ultimo_embarque: null,
        rotas: {},
        escritorio: false,
        posicao_media: null,
        peso_medio_kg: null,
        notas_com_peso: 0,
      },
    });
  }
  return achados;
}

/** Lojas do histórico achadas pelo nome, cidade ou código do cliente (sem acento). */
export function filtrarLojas<T extends { nome: string; cidade: string | null; chave: string; codigo: string | null }>(
  lojas: T[],
  termo: string,
  codigoDa: (loja: T) => string | null,
): T[] {
  const procurado = busca(termo).trim();
  if (!procurado) return lojas;
  return lojas.filter((l) => busca(`${l.nome} ${l.cidade ?? ''} ${codigoDa(l) ?? ''}`).includes(procurado));
}
