/**
 * Entrega um anexo do e-mail ao mesmo código que as rotas dos scripts do Google já usam, sem passar
 * pela rede: preços, abatimentos (ap, titulos, ra) e o relatório de faturamento.
 */
import { prepararCadastros } from './cadastros.js';
import { prepararAbatimentos } from './abatimentos.js';
import { receberAbatimento } from './abatimentosGmailRoutes.js';
import { prepararConferencia, receberRelatorio } from './conferenciaFaturamento.js';
import { gravar } from './emissorBanco.js';
import { prepararEstoque } from './estoqueBanco.js';
import { receberPrecos } from './estoqueRoutes.js';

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
  } else {
    throw Object.assign(new Error(`tipo de anexo desconhecido: ${tipo}`), { status: 400 });
  }
  return { resultado: detalhe?.ignorada ? 'ignorado' : 'ok', detalhe };
}
