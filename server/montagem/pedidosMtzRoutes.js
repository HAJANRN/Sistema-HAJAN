/**
 * Cargas sugeridas: pedidos em MTZ + estoque.
 *
 *  - POST /api/pedidos-mtz/pdf       (script do Gmail, cabeçalho x-token-estoque, o mesmo token do
 *                                     estoque; sem a variável responde 404). Fica antes do login.
 *  - POST /api/pedidos-mtz/manual    envio manual do mesmo PDF (login das pessoas)
 *  - GET  /api/pedidos-mtz/sugestoes cargas possíveis, faltas e pedidos fora da conta
 */
import express from 'express';
import { sugerirCargas } from '../cargas/cargasSugeridas.js';
import { gravar } from '../emissor/emissorBanco.js';
import { linhasDaPlanilha, prepararEstoque } from '../vendas/estoqueBanco.js';
import { tokenConfere } from '../vendas/estoqueRoutes.js';
import { lerPdfPedidos } from '../parsers/pedidosErp.js';
import { pedidosMtzAtuais, prepararPedidosMtz, salvarPedidosMtz } from './pedidosMtzBanco.js';

// O arquivo real tem ~1,4 MB; 20 MB deixa folga sem aceitar qualquer coisa.
const MAX_PDF = 20 * 1024 * 1024;
const corpoCru = express.raw({ type: () => true, limit: MAX_PDF });

const bancoPadrao = () => prepararPedidosMtz(prepararEstoque(gravar()));

const responderErro = (res, erro) => {
  if (erro.status) return res.status(erro.status).json({ error: erro.message });
  console.error('cargas sugeridas:', erro);
  return res.status(500).json({ error: 'não consegui processar os pedidos' });
};

const receber = (banco, ler) => async (req, res) => {
  try {
    const lido = await ler(req.body);
    const { salvo } = salvarPedidosMtz(banco(), lido, new Date().toISOString());
    res.json({ ok: true, impressoEm: lido.impressoEm, mtz: lido.pedidos.filter((p) => p.situacao === 'mtz').length, salvo });
  } catch (erro) {
    responderErro(res, erro);
  }
};

export function criarRouterPedidosScript({ token = process.env.FRIBOI_TOKEN_ESTOQUE ?? '', banco = bancoPadrao, ler = lerPdfPedidos } = {}) {
  const router = express.Router();
  router.use((req, res, next) => {
    if (token.length < 32) return res.status(404).json({ error: 'não encontrado' });
    if (!tokenConfere(token, req.get('x-token-estoque'))) return res.status(401).json({ error: 'token do estoque inválido' });
    res.set('Cache-Control', 'no-store');
    return next();
  });
  router.post('/', corpoCru, receber(banco, ler));
  return router;
}

export function criarRouterPedidosMtz({ banco = bancoPadrao, ler = lerPdfPedidos } = {}) {
  const router = express.Router();
  router.get('/sugestoes', (req, res) => {
    try {
      const db = banco();
      const pedidos = pedidosMtzAtuais(db);
      const estoque = linhasDaPlanilha(db);
      const sugestao =
        pedidos && estoque
          ? sugerirCargas({ pedidos: pedidos.pedidos, linhas: estoque.linhas })
          : { cargas: [], faltas: [], semFilial: [], conferir: [] };
      res.json({
        pedidos: pedidos && { impressoEm: pedidos.impressoEm, recebidoEm: pedidos.recebidoEm },
        estoque: estoque && { planilha: estoque.planilha, recebidoEm: estoque.recebidoEm },
        ...sugestao,
      });
    } catch (erro) {
      responderErro(res, erro);
    }
  });
  router.post('/manual', corpoCru, receber(banco, ler));
  return router;
}

export const router = criarRouterPedidosMtz();
