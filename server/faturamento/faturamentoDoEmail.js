/**
 * O relatório de faturamento que chega por e-mail também vale nos pedidos, sem depender de alguém
 * salvar o arquivo na pasta do S:.
 */
import { parseFaturamentoFile } from '../parsers/faturamento.js';
import { applyBilling, billingTargets, refreshAutoFields } from '../base/store.js';

/** Devolve o resumo da aplicação, ou null quando a planilha não é o relatório. */
export function aplicarFaturamentoDoEmail(buffer, nome) {
  const lido = parseFaturamentoFile(buffer, billingTargets());
  if (!lido.ok) return null;
  // origem própria: não se mistura com o arquivo de mesmo nome que esteja na pasta
  const resumo = applyBilling(`e-mail ${nome}`, lido);
  refreshAutoFields();
  return resumo;
}
