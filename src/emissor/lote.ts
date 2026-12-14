/** Geração de vários pedidos de uma vez a partir das instruções fechadas. */
import { ehEsc } from './calculo.ts';
import { aplicarJbs, estadoInicial, paraPayloadApi, pedidoDe } from './estado.ts';
import type { BaseEmissor, InstrucaoMontadaJbs } from './tipos';
import { problemasDoPedido } from './validacao.ts';

export interface ItemDoLote {
  /** Corpo do POST, ainda sem o número definitivo. */
  payload: ReturnType<typeof paraPayloadApi>;
  clientes: string[];
  pesoKg: number;
  /** Por que não pode ser gerado em lote; vazio quando pode. */
  motivos: string[];
  /** Pode ser gerado, mas pede conferência: vem desmarcado. */
  alerta: string;
  marcado: boolean;
}

/** Monta o pedido como o "Carregar para gerar" faz e diz se ele pode sair sem passar pelo formulário. */
export function montarParaLote(montado: InstrucaoMontadaJbs, base: BaseEmissor): ItemDoLote {
  const estado = aplicarJbs(estadoInicial(base), montado, true, base);
  const motivos: string[] = [];
  const { status } = montado;
  if (status.tipo === 'gerado') motivos.push(`já tem o pedido nº ${status.numeros.join(', ')}`);
  motivos.push(...(status.mudancas ?? []), ...montado.avisos);
  // sem estes dados o formulário usaria um padrão (hoje, 1ª unidade) sem ninguém ver
  if (!montado.unidade) motivos.push('escolha a unidade de carregamento');
  if (!montado.data_embarque || !montado.data_entrega) motivos.push('sem data de embarque ou de entrega');

  if (!montado.entregas.length) {
    motivos.push('nenhuma entrega reconhecida');
  } else {
    // o número é escolhido no resumo
    motivos.push(...problemasDoPedido({ ...estado, dados: { ...estado.dados, numero: '1' } }));
    estado.entregas.forEach((entrega, indice) => {
      const esc = ehEsc(entrega.cliente) || ehEsc(entrega.destino);
      if (!esc && entrega.produtos.some((p) => !(p.preco > 0))) motivos.push(`entrega ${indice + 1}: produto sem preço`);
    });
  }

  const pesoKg = estado.entregas.reduce(
    (total, e) => total + (e.pesoManual ?? e.produtos.reduce((soma, p) => soma + p.qtd * p.peso, 0)),
    0,
  );
  const alerta = status.tipo === 'provavel' ? `pode ser o pedido nº ${status.numeros.join(', ')}` : '';
  return {
    payload: paraPayloadApi(pedidoDe(estado)),
    clientes: montado.entregas.map((e) => e.cliente),
    pesoKg,
    motivos,
    alerta,
    marcado: !motivos.length && !alerta,
  };
}

/**
 * Número de cada linha marcada, em sequência dentro da série. `gerados` são os que já saíram nesta
 * tela (a sugestão de cada instrução pode ser anterior a eles); `digitados` vencem os automáticos.
 * Série sem sugestão nenhuma fica em branco, para digitar.
 */
export function numerarLote(
  linhas: { chave: string; serie: string; sugerido: string }[],
  gerados: string[],
  digitados: Record<string, string> = {},
): Record<string, string> {
  const series = new Map<string, { proximo: number; casas: number }>();
  for (const { serie, sugerido } of linhas) {
    if (!sugerido) continue;
    const atual = series.get(serie);
    const proximo = Math.max(atual?.proximo ?? 0, Number(sugerido));
    series.set(serie, { proximo, casas: Math.max(atual?.casas ?? 0, sugerido.length) });
  }
  // as faixas das séries não se cruzam: um gerado só empurra a série da mesma ordem de grandeza
  for (const serie of series.values()) {
    const vizinhos = gerados.map(Number).filter((n) => Math.abs(n - serie.proximo) < 500 && n >= serie.proximo);
    if (vizinhos.length) serie.proximo = Math.max(...vizinhos) + 1;
  }
  const ocupados = new Set([...gerados, ...Object.values(digitados)].map(Number));
  const numeros: Record<string, string> = {};
  for (const { chave, serie } of linhas) {
    if (digitados[chave] !== undefined) {
      numeros[chave] = digitados[chave];
      continue;
    }
    const contador = series.get(serie);
    if (!contador) {
      numeros[chave] = '';
      continue;
    }
    while (ocupados.has(contador.proximo)) contador.proximo += 1;
    numeros[chave] = String(contador.proximo).padStart(contador.casas, '0');
    ocupados.add(contador.proximo);
  }
  return numeros;
}
