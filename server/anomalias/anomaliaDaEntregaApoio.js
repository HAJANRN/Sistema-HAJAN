/** Peças pequenas da anomalia de NF que nasce de uma entrega: arquivos da ficha, aviso do sino e resumo da resposta. */
import { avisoDaAnomalia } from '../notificacoes/avisoAnomalias.js';

/** Anexos da entrega de onde a anomalia nasceu, lidos na hora (anexo novo ou apagado aparece/some). */
export function arquivosDaAnomalia(anomalia, obterPedido) {
  const pedidoId = anomalia?.pedido_id ?? '';
  const entregaSeq = anomalia?.entrega_seq ?? null;
  const vazio = { pedidoId, entregaSeq, arquivos: [] };
  if (!pedidoId || entregaSeq === null) return vazio;
  const entrega = obterPedido(pedidoId)?.deliveries?.find((e) => e.seq === entregaSeq);
  // sem o caminho do S: (a ficha só abre o arquivo pelo id)
  const arquivos = (entrega?.attachments ?? []).map(({ path: _caminho, ...resto }) => resto);
  return { pedidoId, entregaSeq, arquivos };
}

/** Um aviso do sino por anomalia criada; erro no aviso nunca interrompe nem desfaz a anomalia. */
export function avisarCriadas(criadas, criarAviso) {
  for (const anomalia of criadas) {
    try {
      const aviso = avisoDaAnomalia(anomalia, 'aviso');
      if (aviso) criarAviso(aviso);
    } catch (erro) {
      console.error('aviso de anomalia:', erro);
    }
  }
}

const curta = ({ id, nf, tipo }) => ({ id, nf, tipo });

/** O que a resposta de "Salvar anomalia" leva sobre as anomalias de NF. */
export const resumoDaAnomaliaNf = ({ criadas, reaproveitadas, motivos }) => ({
  criadas: criadas.map(curta),
  reaproveitadas: reaproveitadas.map(curta),
  motivos,
});
