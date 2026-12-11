/**
 * Versão da base do pedido (clientes, produtos e unidades). Muda a cada alteração de cadastro ou
 * importação; as telas de pedido abertas consultam e, se mudou, releem a base sozinhas. Fica em
 * memória: ao reiniciar o servidor a versão muda e as telas releem uma vez, o que é inofensivo.
 */
let sequencia = 0;
let versao = `${Date.now()}-0`;

export const versaoDaBase = () => versao;

export function marcarBaseAlterada() {
  sequencia += 1;
  versao = `${Date.now()}-${sequencia}`;
}
