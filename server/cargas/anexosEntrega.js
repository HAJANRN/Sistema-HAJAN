/**
 * Entrega um anexo do e-mail ao mesmo código que as rotas dos scripts do Google já usam, sem passar
 * pela rede: preços, abatimentos (ap, titulos, ra) e o relatório de faturamento.
 */
import { prepararCadastros } from '../cadastros/cadastros.js';
import { prepararAbatimentos } from '../abatimentos/abatimentos.js';
import { receberAbatimento } from '../abatimentos/abatimentosGmailRoutes.js';
import { prepararConferencia, receberRelatorio } from '../faturamento/conferenciaFaturamento.js';
import { gravar } from '../emissor/emissorBanco.js';
import { aplicarFaturamentoDoEmail } from '../faturamento/faturamentoDoEmail.js';
import { prepararEstoque } from '../vendas/estoqueBanco.js';
import { guardarInstrucoesDoAnexo } from '../email/instrucoesDoEmail.js';
import { billingTargets } from '../base/store.js';
import { receberPrecos } from '../vendas/estoqueRoutes.js';

/** Números e rotas dos pedidos conhecidos (separa carga de PÇS); sem o banco principal, segue sem eles. */
function alvosDoFaturamento() {
  try {
    return billingTargets();
  } catch {
    return {};
  }
}

const TIPOS_DE_ABATIMENTO = ['ap', 'titulos', 'ra'];

/**
 * Devolve { resultado: 'ok' | 'ignorado', detalhe }. 'ignorado' é um arquivo que o sistema já tinha (ou um
 * e-mail mais antigo que o guardado). Arquivo inválido lança erro com `status` 400.
 */
export function entregarAnexo(tipo, buffer, { dataEmail, nome }, db = gravar()) {
  const data = dataEmail.toISOString();
  let detalhe;
  if (tipo === 'precos') {
    detalhe = receberPrecos(() => prepararEstoque(db), buffer);
  } else if (TIPOS_DE_ABATIMENTO.includes(tipo)) {
    detalhe = receberAbatimento(prepararAbatimentos(prepararCadastros(db)), tipo, buffer, data);
  } else if (tipo === 'faturamento') {
    detalhe = receberRelatorio(prepararConferencia(db), buffer, data, nome);
    // as cargas sem pedido nascem do mesmo relatório, mesmo que ele nunca passe pela pasta do S:
    const instrucoes = guardarInstrucoesDoAnexo(db, buffer, alvosDoFaturamento());
    if (instrucoes.motivo) console.error('instruções do relatório (e-mail):', instrucoes.motivo);
    if (!detalhe?.ignorada) {
      try {
        aplicarFaturamentoDoEmail(buffer, nome);
      } catch (erro) {
        // a conferência já entrou: a falha nos cartões fica no registro e o próximo relatório corrige
        console.error('faturamento do e-mail nos pedidos:', erro.message);
      }
    }
  } else {
    throw Object.assign(new Error(`tipo de anexo desconhecido: ${tipo}`), { status: 400 });
  }
  return { resultado: detalhe?.ignorada ? 'ignorado' : 'ok', detalhe };
}
