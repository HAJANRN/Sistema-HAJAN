/**
 * Rotas só de Administração e TI (equipes.js barra as demais equipes em /gestao).
 *
 * - GET/PATCH     /api/gestao/cadastro/:tipo/:codigo     cliente ou produto usado no pedido
 * - POST          /api/gestao/alinhar-cadastros          pedido igual ao Cadastros base ({ simular })
 * - PATCH/DELETE  /api/gestao/emitidos/:numero           renumera ({ numero }) ou exclui
 * - PATCH/DELETE  /api/gestao/cargas/:id                 renumera ({ numero }) ou exclui
 */
import express from 'express';
import { alinharPedidoComCadastro } from '../cadastros/alinharComCadastro.js';
import { lerCadastroDoPedido, salvarCadastroDoPedido } from '../cadastros/cadastroPedido.js';
import { gravar } from './emissorBanco.js';
import { excluirCarga, renomearEntrega, renumerarPelaCarga } from '../cargas/gestaoCargas.js';
import { excluirEmitido, renumerarEmitido } from './gestaoEmitidos.js';
import { marcarAlterado } from '../base/store.js';

export const router = express.Router();

const responder = (fn) => async (req, res) => {
  try {
    res.json(await fn(req));
  } catch (erro) {
    if (erro.status) return res.status(erro.status).json({ error: erro.message });
    console.error('gestão:', erro);
    return res.status(500).json({ error: 'não consegui concluir a alteração' });
  }
};

/** Mudou o que a tela de Cargas mostra: os navegadores baixam a lista de novo. */
const eAvisar = (fn) => async (req) => {
  const resultado = await fn(req);
  marcarAlterado();
  return resultado;
};

router.get('/cadastro/:tipo/:codigo', responder((req) => lerCadastroDoPedido(gravar(), req.params.tipo, req.params.codigo)));
router.patch('/cadastro/:tipo/:codigo', responder((req) => salvarCadastroDoPedido(gravar(), req.params.tipo, req.params.codigo, req.body ?? {})));
/** Deixa o pedido igual ao Cadastros base; com { simular: true } só mostra o que mudaria. */
router.post('/alinhar-cadastros', responder((req) => alinharPedidoComCadastro(gravar(), { simular: req.body?.simular === true })));
router.patch('/emitidos/:numero/:categoria', responder((req) => renumerarEmitido(req.params.numero, req.body?.numero, req.params.categoria)));
router.delete('/emitidos/:numero/:categoria', responder((req) => excluirEmitido(req.params.numero, req.params.categoria)));
router.patch('/emitidos/:numero', responder((req) => renumerarEmitido(req.params.numero, req.body?.numero)));
router.delete('/emitidos/:numero', responder((req) => excluirEmitido(req.params.numero)));
router.patch('/cargas/:id', responder(eAvisar((req) => renumerarPelaCarga(req.params.id, req.body?.numero, renumerarEmitido))));
router.patch('/cargas/:id/entregas/:seq', responder(eAvisar((req) => renomearEntrega(req.params.id, req.params.seq, req.body?.nome))));
router.delete('/cargas/:id', responder(eAvisar((req) => excluirCarga(req.params.id))));
