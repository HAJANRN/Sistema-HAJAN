import { ehEsc } from './calculo.ts';
import type { Estado } from './estado.ts';

/** O que impede gerar o pedido que está no formulário (ou montado no lote). */
export function problemasDoPedido(estado: Estado): string[] {
  const problemas: string[] = [];
  if (!/^\d{1,10}$/.test(estado.dados.numero.trim())) problemas.push('número do pedido inválido');
  if (!estado.dados.dataEmbarque || !estado.dados.dataEntrega) problemas.push('informe embarque e entrega');
  estado.entregas.forEach((entrega, indice) => {
    if (!entrega.cliente.trim()) problemas.push(`entrega ${indice + 1}: escolha o cliente`);
    const esc = ehEsc(entrega.cliente) || ehEsc(entrega.destino);
    if (esc && !(Number(entrega.pesoManual) > 0)) {
      problemas.push(`entrega ${indice + 1}: informe o peso manual`);
    }
    if (!esc) {
      if (entrega.produtos.every((p) => !p.codigo)) problemas.push(`entrega ${indice + 1}: escolha um produto`);
      if (entrega.produtos.some((p) => !(p.qtd >= 1))) problemas.push(`entrega ${indice + 1}: quantidade mínima 1`);
    }
  });
  return problemas;
}
