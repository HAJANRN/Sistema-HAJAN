/** Romaneio do pedido PÇS: inteiro ou só as páginas do cliente de uma entrega. */
import { Router } from 'express';
import { gravar } from '../emissor/emissorBanco.js';
import { paginasDaEntrega, recortar } from './romaneio.js';
import { lerRomaneio, listarRomaneios } from './romaneiosGmail.js';

const chave = (nome) => String(nome ?? '').replace(/\s*\(\d+\)\s*$/, '').trim().toUpperCase();

/** Entregas do pedido com o código do cliente, achado pelo nome no cadastro quando o nome não o traz. */
function entregasDoPedido(db, numero) {
  const pedido = db.prepare("SELECT id FROM orders WHERE type = 'PCS' AND number = ? ORDER BY updated_at DESC LIMIT 1").get(numero);
  if (!pedido) return [];
  const codigos = new Map(db.prepare('SELECT codigo, nome_formatado FROM emissor_clientes').all().map((c) => [chave(c.nome_formatado), String(c.codigo)]));
  return db
    .prepare('SELECT seq, name, city FROM deliveries WHERE order_id = ? ORDER BY seq')
    .all(pedido.id)
    .map((e) => ({ seq: e.seq, nome: e.name, cidade: e.city, codigo: /\((\d+)\)\s*$/.exec(e.name)?.[1] ?? codigos.get(chave(e.name)) ?? null }));
}

/** { número do pedido: [entregas que têm página no romaneio] } */
export function entregasComRomaneio(db) {
  return Object.fromEntries(
    listarRomaneios(db).map((r) => [r.numero, entregasDoPedido(db, r.numero).filter((e) => paginasDaEntrega(r.clientes, e).length).map((e) => e.seq)]),
  );
}

export function paginasDoPedido(db, numero, seq) {
  const romaneio = lerRomaneio(db, numero);
  const entrega = entregasDoPedido(db, numero).find((e) => e.seq === Number(seq));
  return romaneio && entrega ? paginasDaEntrega(romaneio.clientes, entrega) : [];
}

const enviar = (res, nome, pdf) =>
  res.type('application/pdf').set('Content-Disposition', `inline; filename="${nome}.pdf"`).send(pdf);

export const router = Router();

router.get('/', (_req, res) => res.json(entregasComRomaneio(gravar())));

router.get('/:numero', (req, res) => {
  const romaneio = lerRomaneio(gravar(), req.params.numero);
  if (!romaneio) return res.status(404).json({ error: 'Romaneio não encontrado.' });
  return enviar(res, `Romaneio ${Number(req.params.numero)}`, romaneio.arquivo);
});

router.get('/:numero/:seq', async (req, res, next) => {
  try {
    const db = gravar();
    const paginas = paginasDoPedido(db, Number(req.params.numero), req.params.seq);
    if (!paginas.length) return res.status(404).json({ error: 'Essa entrega não está no romaneio.' });
    const pdf = await recortar(lerRomaneio(db, req.params.numero).arquivo, paginas);
    return enviar(res, `Romaneio ${Number(req.params.numero)} - entrega ${Number(req.params.seq)}`, pdf);
  } catch (erro) {
    return next(erro);
  }
});
