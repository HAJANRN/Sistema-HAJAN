/** Instruções recebidas pelo Drive, já montadas (uma por Inst. Filial, a mais recente), para refazer os carros. */
import { recebidasPorInstrucao, pdfRecebido } from '../email/driveInstrucoes.js';
import { montarDoPdf } from '../emissor/emissorJbs.js';
import { instrucoesGuardadas } from '../cargas/transporteInstrucao.js';

const montados = new Map();

/** @param filiais Inst. Filiais que algum pedido em andamento usa (só essas são montadas). */
export function montadosGuardados(db, filiais) {
  const recebidas = recebidasPorInstrucao(db);
  const maisNova = new Map();
  for (const instrucao of instrucoesGuardadas(db)) {
    const filial = String(instrucao.instFilial ?? '').replace(/\D/g, '');
    if (!filial || !filiais.has(filial)) continue;
    const recebida = recebidas.get(instrucao.chave);
    if (!recebida) continue;
    const atual = maisNova.get(filial);
    if (!atual || String(recebida.recebidoEm) >= String(atual.recebida.recebidoEm)) maisNova.set(filial, { instrucao, recebida });
  }
  const lista = [];
  for (const [filial, { instrucao, recebida }] of maisNova) {
    const chave = `${recebida.driveId}|${instrucao.chave}`;
    if (!montados.has(chave)) {
      try {
        const pdf = pdfRecebido(recebida.driveId, db);
        const [numero, instFilial] = String(instrucao.chave).split('|');
        montados.set(chave, pdf ? montarDoPdf(pdf, { instrucao: numero, instFilial }) : null);
      } catch (erro) {
        console.error(`instrução ${instrucao.chave} não montada:`, erro.message);
        montados.set(chave, null);
      }
    }
    const montado = montados.get(chave);
    if (montado) lista.push({ ...montado, instFilial: filial, pedidosDaInstrucao: instrucao.pedidosJbs ?? [] });
  }
  return lista;
}
