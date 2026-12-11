import type { Estado } from './estado';
import type { BaseEmissor } from './tipos';

type Valor = string | number;

export interface MudancaDeBase {
  entidade: 'cliente' | 'produto';
  codigo: string;
  /** Valores antes (campos do cadastro: prazo_padrao, descricao, unidade, peso, categoria). */
  antes: Record<string, Valor>;
  /** Só o que mudou, com o valor novo. */
  mudou: Record<string, Valor>;
}

const CODIGOS_COMPARTILHADOS = new Set(['', '0']);

/** O que mudou entre duas leituras da base, por código (código vazio ou 0 é de vários e fica fora). */
export function mudancasDaBase(velha: BaseEmissor, nova: BaseEmissor): MudancaDeBase[] {
  const mudancas: MudancaDeBase[] = [];

  const antigosClientes = new Map(velha.clientes.map((c) => [c.codigo, c]));
  for (const cliente of nova.clientes) {
    const antigo = antigosClientes.get(cliente.codigo);
    if (!antigo || CODIGOS_COMPARTILHADOS.has(cliente.codigo) || antigo.prazo === cliente.prazo) continue;
    mudancas.push({
      entidade: 'cliente',
      codigo: cliente.codigo,
      antes: { prazo_padrao: antigo.prazo },
      mudou: { prazo_padrao: cliente.prazo },
    });
  }

  const antigosProdutos = new Map(velha.produtos.map((p) => [p.codigo, p]));
  for (const produto of nova.produtos) {
    const antigo = antigosProdutos.get(produto.codigo);
    if (!antigo || CODIGOS_COMPARTILHADOS.has(produto.codigo)) continue;
    const antes: Record<string, Valor> = {};
    const mudou: Record<string, Valor> = {};
    for (const campo of ['descricao', 'unidade', 'peso', 'categoria'] as const) {
      if (antigo[campo] === produto[campo]) continue;
      antes[campo] = antigo[campo];
      mudou[campo] = produto[campo];
    }
    if (Object.keys(mudou).length) {
      // o peso depende da unidade: a regra precisa dos dois valores antigos
      antes.unidade = antigo.unidade;
      antes.peso = antigo.peso;
      mudancas.push({ entidade: 'produto', codigo: produto.codigo, antes, mudou });
    }
  }
  return mudancas;
}

/** O pedido em digitação usa esse cliente ou produto? (só então vale avisar a pessoa) */
export function usaNoPedido(estado: Estado, mudanca: MudancaDeBase): boolean {
  if (mudanca.entidade === 'produto') {
    return estado.entregas.some((e) => e.produtos.some((p) => p.codigo === mudanca.codigo));
  }
  const nome = estado.base.clientes.find((c) => c.codigo === mudanca.codigo)?.nome;
  return Boolean(nome) && estado.entregas.some((e) => e.cliente === nome);
}
