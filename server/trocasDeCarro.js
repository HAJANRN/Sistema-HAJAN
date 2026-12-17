/**
 * Clientes que trocam de carro na caixaria. A carteira e as instruções da JBS mostram onde cada pedido
 * JBS está agora (estado provisório); o relatório de faturamento e as notas do Drive confirmam (e travam).
 * `planejarTrocas` só decide; quem grava é `reconciliar` (mais abaixo).
 */
import { categoriaDoClone } from './emissorIdentidade.js';
import { categoriaPermitidaCaixaria } from './emissorJbsMontagem.js';

const FONTES_CONFIRMADAS = new Set(['relatorio', 'nota']);
const digitos = (valor) => String(valor ?? '').replace(/\D/g, '');
const sigla = (clone) => String(clone.unidade ?? '').split('-')[0].trim().toUpperCase();

export function prepararTrocas(db) {
  db.exec(`CREATE TABLE IF NOT EXISTS entregas_vistas (
    pedido_jbs TEXT PRIMARY KEY, inst_filial TEXT NOT NULL, visto_em TEXT NOT NULL)`);
  db.exec(`CREATE TABLE IF NOT EXISTS entregas_confirmadas (
    pedido_jbs TEXT PRIMARY KEY, inst_filial TEXT NOT NULL, fonte TEXT NOT NULL, quando TEXT NOT NULL)`);
}

/** Só se move entrega de caixaria com número de pedido JBS, e só de pedido que é todo de caixaria. */
const entregaMovel = (clone, entrega) =>
  categoriaPermitidaCaixaria(categoriaDoClone(clone)) &&
  Boolean(entrega.pedido_jbs) &&
  (entrega.produtos ?? []).every((p) => !p.categoria || categoriaPermitidaCaixaria(p.categoria));

const aCaminho = (clone) => ({ numero: String(clone.numero), categoria: categoriaDoClone(clone) });

/**
 * @param clones pedidos de caixaria em andamento
 * @param observados [{ pedidoJbs, instFilial, fonte: 'carteira'|'instrucao'|'relatorio'|'nota' }]
 * @param estado { vistas: Map<pedidoJbs, instFilial>, confirmadas: Map<pedidoJbs, instFilial> }
 * @returns { trocas, travadas, avisos, aprender, confirmar }
 */
export function planejarTrocas(clones, observados, estado) {
  const plano = { trocas: [], travadas: [], avisos: [], aprender: [], confirmar: [] };
  const onde = new Map();
  for (const clone of clones) {
    for (const entrega of clone.entregas ?? []) {
      if (!entregaMovel(clone, entrega)) continue;
      const chave = String(entrega.pedido_jbs);
      onde.set(chave, [...(onde.get(chave) ?? []), { clone, entrega }]);
    }
  }
  const porPedido = new Map();
  for (const o of observados) {
    const filial = digitos(o.instFilial);
    if (!o.pedidoJbs || !filial) continue;
    porPedido.set(String(o.pedidoJbs), [...(porPedido.get(String(o.pedidoJbs)) ?? []), { ...o, instFilial: filial }]);
  }
  for (const [pedidoJbs, lista] of porPedido) {
    const filiais = new Set(lista.map((o) => o.instFilial));
    if (filiais.size > 1) {
      plano.avisos.push(`O pedido JBS ${pedidoJbs} aparece em mais de uma Inst. Filial (${[...filiais].join(', ')}); nada foi movido.`);
      continue;
    }
    const observado = lista[0];
    const confirmada = FONTES_CONFIRMADAS.has(observado.fonte);
    const doEstado = confirmada ? undefined : estado.vistas.get(pedidoJbs);
    const travado = estado.confirmadas.get(pedidoJbs);
    if (!confirmada) plano.aprender.push(observado);
    if (confirmada && travado !== observado.instFilial) plano.confirmar.push(observado);
    const locais = onde.get(pedidoJbs) ?? [];
    if (locais.length !== 1) continue;
    const { clone, entrega } = locais[0];
    if (digitos(entrega.inst_filial) === observado.instFilial) continue;
    if (!confirmada && doEstado === undefined) continue; // primeira vez: só aprende
    if (!confirmada && doEstado === observado.instFilial) continue; // nada mudou desde a última leitura
    const troca = { pedidoJbs, instFilial: observado.instFilial, fonte: observado.fonte, de: aCaminho(clone), para: null };
    if (!confirmada && travado) {
      plano.travadas.push(troca);
      continue;
    }
    if ((clone.entregas ?? []).length <= 1) {
      plano.avisos.push(`O pedido JBS ${pedidoJbs} ficaria fora do pedido ${clone.numero}, que ficaria sem entregas; nada foi movido.`);
      continue;
    }
    const destino = clones.find(
      (c) =>
        c !== clone &&
        sigla(c) === sigla(clone) &&
        (c.entregas ?? []).some((e) => entregaMovel(c, e) && digitos(e.inst_filial) === observado.instFilial),
    );
    plano.trocas.push({ ...troca, para: destino ? aCaminho(destino) : null });
  }
  return plano;
}
