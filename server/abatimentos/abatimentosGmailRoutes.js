/**
 * POST /api/abatimentos-gmail/:tipo (script do Gmail, cabeçalho x-token-estoque = FRIBOI_TOKEN_ESTOQUE).
 * A data do e-mail vem em x-email-data: e-mail mais antigo que o guardado não substitui nada.
 */
import express from 'express';
import { gravar } from '../emissor/emissorBanco.js';
import { prepararCadastros } from '../cadastros/cadastros.js';
import { guardar, importadaEm, prepararAbatimentos } from './abatimentos.js';
import { lerPlanilha } from './abatimentosPlanilhas.js';
import { tokenConfere } from '../vendas/estoqueRoutes.js';
import { prepararConferencia, receberRelatorio } from '../faturamento/conferenciaFaturamento.js';

const TIPOS = ['ap', 'titulos', 'ra', 'faturamento'];
const bancoPadrao = () => prepararAbatimentos(prepararCadastros(gravar()));

export function receberAbatimento(db, tipo, arquivo, cabecalho) {
  const lida = new Date(cabecalho ?? '');
  if (Number.isNaN(lida.getTime())) throw Object.assign(new Error('data do e-mail inválida'), { status: 400 });
  // relógio adiantado não pode travar as próximas importações
  const data = new Date(Math.min(lida.getTime(), Date.now()));
  const guardada = importadaEm(db, tipo);
  if (guardada && data.toISOString() <= guardada) return { ok: true, ignorada: true };
  const { linhas } = lerPlanilha(Buffer.isBuffer(arquivo) ? arquivo : Buffer.alloc(0), tipo, { aceitarVazia: tipo !== 'titulos' });
  guardar(db, tipo, linhas, data);
  return { ok: true, total: linhas.length };
}

export function criarRouterAbatimentosScript({ token = process.env.FRIBOI_TOKEN_ESTOQUE ?? '', banco = bancoPadrao } = {}) {
  const router = express.Router();
  const ativo = token.length >= 32;
  router.use((req, res, next) => {
    if (!ativo) return res.status(404).json({ error: 'não encontrado' });
    if (!tokenConfere(token, req.get('x-token-estoque'))) return res.status(401).json({ error: 'token do estoque inválido' });
    res.set('Cache-Control', 'no-store');
    return next();
  });
  router.post('/:tipo', express.raw({ type: () => true, limit: '20mb' }), (req, res) => {
    const { tipo } = req.params;
    if (!TIPOS.includes(tipo)) return res.status(404).json({ error: 'tipo de planilha desconhecido' });
    try {
      if (tipo === 'faturamento') {
        // o relatório de faturamento não vira abatimento: é conferido com os pedidos HAJAN
        const nome = decodeURIComponent(req.get('x-nome-arquivo') ?? '');
        return res.json(receberRelatorio(prepararConferencia(banco()), req.body, req.get('x-email-data'), nome));
      }
      return res.json(receberAbatimento(banco(), tipo, req.body, req.get('x-email-data')));
    } catch (erro) {
      if (erro.status) return res.status(erro.status).json({ error: erro.message });
      console.error('abatimentos do e-mail:', erro);
      return res.status(500).json({ error: 'não consegui guardar a planilha' });
    }
  });
  return router;
}
