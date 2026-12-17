/**
 * Transforma cada fonte (instruções da JBS, carteira, relatório de faturamento, notas do Drive) em
 * observações `{ pedidoJbs, instFilial, fonte }` para `reconciliar` (server/trocasDeCarro.js).
 */
import { REPRESENTANTE_HAJAN } from './emissorJbsMontagem.js';

const digitos = (valor) => String(valor ?? '').replace(/\D/g, '');
const temTabela = (db, nome) => Boolean(db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?").get(nome));
const isoDeBr = (br) => {
  const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(String(br ?? ''));
  return m ? `${m[3]}-${m[2]}-${m[1]}` : '';
};

/**
 * Cada pedido JBS vale pela instrução recebida por último: a antiga continua guardada por semanas e
 * contradiria a nova. `recebidas`: Map chave "instrucao|instFilial" → { recebidoEm } (recebidasPorInstrucao).
 */
export function observadosDasInstrucoes(instrucoes, recebidas = new Map()) {
  const melhor = new Map();
  for (const instrucao of instrucoes) {
    const instFilial = digitos(instrucao.instFilial);
    if (!instFilial) continue;
    const quando = String(recebidas.get(instrucao.chave)?.recebidoEm ?? '');
    for (const pedido of instrucao.pedidosJbs ?? []) {
      const atual = melhor.get(String(pedido));
      if (!atual || quando >= atual.quando) melhor.set(String(pedido), { pedidoJbs: String(pedido), instFilial, fonte: 'instrucao', quando });
    }
  }
  return [...melhor.values()].map(({ quando, ...observado }) => observado);
}

export function observadosDaCarteira(pedidos) {
  return pedidos
    .filter((p) => p.representante_codigo === REPRESENTANTE_HAJAN)
    .flatMap((p) =>
      (p.cargas ?? [])
        .filter((c) => digitos(c.inst_filial))
        .map((c) => ({ pedidoJbs: String(p.numero), instFilial: digitos(c.inst_filial), fonte: 'carteira' })),
    );
}

export function observadosDoRelatorio(pedidos) {
  return pedidos
    .filter((p) => p.filiais?.size === 1)
    .map((p) => ({ pedidoJbs: String(p.pedido), instFilial: [...p.filiais][0], fonte: 'relatorio' }));
}

/** Nota do Drive do cliente da entrega (pelo CNPJ do cadastro), desde a data do pedido: precisa ser de uma Inst. Filial só. */
export function observadosDasNotas(db, clones) {
  if (!temTabela(db, 'notas_drive') || !temTabela(db, 'emissor_clientes')) return [];
  const cnpjs = new Map(db.prepare('SELECT nome_formatado AS nome, cnpj FROM emissor_clientes').all().map((c) => [c.nome, digitos(c.cnpj)]));
  const buscar = db.prepare(
    `SELECT DISTINCT inst_filial FROM notas_drive
      WHERE replace(replace(replace(documento, '.', ''), '/', ''), '-', '') = ?
        AND emissao >= ? AND COALESCE(situacao, '') <> 'cancelada'
        AND inst_filial IS NOT NULL AND inst_filial <> ''`,
  );
  // o mesmo cliente em duas entregas em andamento: a nota não diz de qual delas é
  const vezes = new Map();
  for (const clone of clones) for (const e of clone.entregas ?? []) vezes.set(e.cliente, (vezes.get(e.cliente) ?? 0) + 1);
  const observados = [];
  for (const clone of clones) {
    const desde = isoDeBr(clone.data_pedido);
    for (const entrega of clone.entregas ?? []) {
      const cnpj = cnpjs.get(entrega.cliente);
      if (!entrega.pedido_jbs || !cnpj || !desde || vezes.get(entrega.cliente) > 1) continue;
      const filiais = [...new Set(buscar.all(cnpj, desde).map((l) => digitos(l.inst_filial)))];
      if (filiais.length === 1) observados.push({ pedidoJbs: String(entrega.pedido_jbs), instFilial: filiais[0], fonte: 'nota' });
    }
  }
  return observados;
}
