/** Cliente do cadastro que uma loja da carga leva no pedido, quando dá para saber sem chutar. */

import { chaveLojaDoNome } from './lojasDoCadastro.ts';

interface Loja {
  chave: string;
  nome: string;
  codigo?: string | null;
  cidade?: string | null;
}

interface Cliente {
  codigo: string;
  nome: string;
  cidade?: string | null;
}

/** "COM. QUEIROZ & CIA (Santa Delmira)" → "COM. QUEIROZ & CIA". */
const semApelido = (nome: string) => nome.replace(/\s*\([^()]*\)\s*$/, '');

/**
 * Na ordem: o que já foi escolhido para essa loja numa montagem; o código da entrega; o nome igual;
 * o nome sem o apelido, só na mesma cidade. Nome que serve a dois clientes não sugere nenhum.
 */
export function clienteDaLoja<C extends Cliente>(loja: Loja, clientes: C[], lembrado?: string): C | null {
  const doNome = lembrado ? clientes.find((c) => c.nome === lembrado) : undefined;
  if (doNome) return doNome;
  const doCodigo = loja.codigo ? clientes.find((c) => c.codigo === loja.codigo) : undefined;
  if (doCodigo) return doCodigo;
  const unico = (lista: C[]) => (lista.length === 1 ? lista[0] : null);
  const iguais = clientes.filter((c) => chaveLojaDoNome(c.nome) === loja.chave);
  if (iguais.length) return unico(iguais);
  const base = chaveLojaDoNome(semApelido(loja.nome));
  const cidade = chaveLojaDoNome(loja.cidade ?? '');
  if (base === loja.chave || !cidade) return null;
  return unico(clientes.filter((c) => chaveLojaDoNome(c.nome) === base && chaveLojaDoNome(c.cidade ?? '') === cidade));
}
