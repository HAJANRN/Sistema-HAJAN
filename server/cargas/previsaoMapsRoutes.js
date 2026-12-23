import express from 'express';
import { notasDoPedido } from '../faturamento/driveNotas.js';
import { gravar } from '../emissor/emissorBanco.js';
import { calcularPedido, carregarPedido, reiniciarPrevisaoMaps, situacaoPrevisaoMaps } from './previsaoMaps.js';

export const router = express.Router();

const TETO_PADRAO = 200;
const soDigitos = (texto) => String(texto ?? '').replace(/\D/g, '');

/** Notas do Drive do pedido: pelas NFs do faturamento (número-série) e pela Inst. Filial. */
function notasDoPedidoNoBanco(db, pedido) {
  const linha = db.prepare('SELECT data FROM billing WHERE order_id = ?').get(pedido.id);
  if (!linha) return [];
  const dados = JSON.parse(linha.data);
  const casamentos = (dados.invoices ?? []).map((nf) => `${nf.number}-${nf.series ?? ''}`.replace(/-$/, ''));
  const instFiliais = [soDigitos(dados.instructionCode)].filter((codigo) => codigo.length >= 4);
  return notasDoPedido({ casamentos, instFiliais }, db);
}

/** Dependências reais do serviço: banco, chave do Google (só do ambiente), rede e relógio. */
export function depsReais() {
  const db = gravar();
  return {
    db,
    chave: String(process.env.FRIBOI_GOOGLE_MAPS_KEY ?? '').trim(),
    buscar: fetch,
    agora: () => new Date(),
    notasDoPedido: (pedido) => notasDoPedidoNoBanco(db, pedido),
    teto: Number(process.env.FRIBOI_GOOGLE_MAPS_TETO_DIA) || TETO_PADRAO,
  };
}

router.get('/situacao', (req, res) => {
  const deps = depsReais();
  res.json(situacaoPrevisaoMaps(deps.db, deps));
});

router.post('/:orderId/recalcular', async (req, res) => {
  const deps = depsReais();
  const pedido = carregarPedido(deps.db, String(req.params.orderId));
  if (!pedido) return res.status(404).json({ error: 'pedido não encontrado' });
  reiniciarPrevisaoMaps();
  deps.db.prepare('DELETE FROM previsao_maps WHERE order_id = ?').run(pedido.id);
  const resultado = await calcularPedido(pedido, { ...deps, ignorarTeto: true });
  res.json({ resultado, ...situacaoPrevisaoMaps(deps.db, deps) });
});
