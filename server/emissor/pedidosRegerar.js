/**
 * Mexe em arquivos e cargas quando o cadastro muda um pedido em andamento (ver
 * cadastroNosPedidos.js). Fica separado porque carrega o armazenamento inteiro.
 */
import path from 'node:path';
import { CLONES_DIR } from '../config.js';
import { sincronizarCargas } from '../cargas/cargaDoPedido.js';
import { backupDoBanco } from './emissorImportar.js';
import { nomeArquivoClone } from './emissorIdentidade.js';
import { emitidoDe, gravarAtomico, pastasDoPdf, pdfDoClone, retirarClone, retirarPdfs } from './gestaoEmitidos.js';
import fs from 'node:fs';

export function agentesReais(db) {
  return {
    backup: () => backupDoBanco(db),
    sincronizar: (clone) => sincronizarCargas(db, clone),
    regerar: async (clone) => {
      const registro = emitidoDe(db, String(clone.numero), clone.categoria);
      const pdf = await pdfDoClone(db, clone);
      let gravou = false;
      for (const pasta of pastasDoPdf()) {
        try {
          gravarAtomico(path.join(pasta, pdf.arquivo), pdf.buffer);
          gravou = true;
        } catch (erro) {
          console.error(`PDF do pedido ${clone.numero} em ${pasta}:`, erro.message);
        }
      }
      if (!gravou) throw new Error('não consegui gravar o PDF novo em nenhuma pasta');
      // o PDF antigo só sai depois que o novo existe
      if (registro) retirarPdfs(registro, pdf.arquivo);
      fs.mkdirSync(CLONES_DIR, { recursive: true });
      gravarAtomico(path.join(CLONES_DIR, nomeArquivoClone(clone.numero, clone.categoria)), JSON.stringify(clone, null, 2));
      if (registro && registro.categoria !== clone.categoria) {
        const avisos = retirarClone(clone.numero, registro.categoria);
        for (const aviso of avisos) console.warn(aviso);
      }
    },
  };
}
