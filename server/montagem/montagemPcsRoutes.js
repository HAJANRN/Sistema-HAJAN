/**
 * Rotas da montagem de carga PÇS (ver montagemPcs.js). Todas passam pelo login do /api.
 *
 * - GET    /api/montagem-pcs                    lojas, grupos, regras, sugestões, "faturado como", rotas e pedidos PÇS
 * - POST   /api/montagem-pcs/regras             cria regra { nome, semFralda, qtdFixa }
 * - PUT    /api/montagem-pcs/regras/:id         altera a regra
 * - DELETE /api/montagem-pcs/regras/:id         apaga a regra
 * - POST   /api/montagem-pcs/grupos             cria grupo { nome, cor?, lojas: [{ chave, nome }] }
 * - PUT    /api/montagem-pcs/grupos/:id         altera nome/cor/lojas
 * - DELETE /api/montagem-pcs/grupos/:id         desfaz o grupo (lojas voltam a ficar soltas)
 * - POST   /api/montagem-pcs/sugestoes/descartar { marca }
 * - GET    /api/montagem-pcs/proximo-numero     próximo nº PÇS (série do acompanhamento de cargas)
 * - GET    /api/montagem-pcs/pedido/:id         pedido PÇS lançado no formato de montagem
 * - GET    /api/montagem-pcs/montagens          montagens salvas
 * - POST   /api/montagem-pcs/montagens          salva nova
 * - PUT    /api/montagem-pcs/montagens/:id      altera
 * - DELETE /api/montagem-pcs/montagens/:id      apaga
 */
import express from 'express';
import {
  apagarMontagem,
  atualizarGrupo,
  criarGrupo,
  descartarSugestao,
  listarMontagens,
  panorama,
  pedidoComoMontagem,
  proximoNumeroPcs,
  removerGrupo,
  salvarMontagem,
} from './montagemPcs.js';
import { papel } from '../usuarios/acesso.js';
import { quemFez } from '../base/registroRoutes.js';
import { apagarRegra, atualizarRegra, criarRegra } from './regrasClientesPcs.js';

export const router = express.Router();

const id = (valor) => {
  const numero = Number(valor);
  if (!Number.isInteger(numero) || numero <= 0) throw Object.assign(new Error('id inválido'), { status: 400 });
  return numero;
};

const responder = (fn) => (req, res) => {
  try {
    res.json(fn(req));
  } catch (erro) {
    if (erro.status) return res.status(erro.status).json({ error: erro.message });
    console.error('montagem PÇS:', erro);
    return res.status(500).json({ error: 'não consegui concluir a montagem' });
  }
};

router.get('/', responder(() => panorama()));
router.post('/regras', responder((req) => criarRegra(req.body, quemFez(req, req.res, papel(req)))));
router.put('/regras/:id', responder((req) => atualizarRegra(id(req.params.id), req.body, quemFez(req, req.res, papel(req)))));
router.delete('/regras/:id', responder((req) => ({ ok: apagarRegra(id(req.params.id)) })));
router.post('/grupos', responder((req) => ({ id: criarGrupo(req.body ?? {}) })));
router.put('/grupos/:id', responder((req) => ({ id: atualizarGrupo(id(req.params.id), req.body ?? {}) })));
router.delete('/grupos/:id', responder((req) => ({ ok: removerGrupo(id(req.params.id)) })));
router.post('/sugestoes/descartar', responder((req) => ({ ok: descartarSugestao(req.body?.marca) })));
router.get('/proximo-numero', responder(() => ({ numero: proximoNumeroPcs() })));
router.get('/pedido/:id', responder((req) => pedidoComoMontagem(String(req.params.id))));
router.get('/montagens', responder(() => listarMontagens()));
router.post('/montagens', responder((req) => salvarMontagem(req.body ?? {})));
router.put('/montagens/:id', responder((req) => salvarMontagem(req.body ?? {}, id(req.params.id))));
router.delete('/montagens/:id', responder((req) => ({ ok: apagarMontagem(id(req.params.id)) })));
