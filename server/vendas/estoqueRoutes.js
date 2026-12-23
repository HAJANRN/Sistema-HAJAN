/**
 * Estoque disponível na guia Vendas.
 *
 *  - POST /api/estoque/planilha  (script do Gmail, cabeçalho x-token-estoque = FRIBOI_TOKEN_ESTOQUE,
 *                                 32+ caracteres; sem a variável responde 404). Fica antes do login.
 *  - POST /api/estoque/precos    (script do Gmail, mesmo token) tabela de preços da semana
 *  - GET  /api/estoque           planilha mais recente; filtros ?data=&unidade=&temperatura= (login das pessoas)
 *  - GET  /api/estoque/disponivel produtos com unidades e preço (?data=&temperatura=)
 *  - POST /api/estoque/manual    envio manual da mesma planilha (login das pessoas)
 *  - POST /api/estoque/manual-precos  envio manual da tabela de preços (login das pessoas)
 */
import { timingSafeEqual } from 'node:crypto';
import express from 'express';
import { gravar } from '../emissor/emissorBanco.js';
import { estoqueAtual, prepararEstoque, produtosDisponiveis, salvarEstoque, salvarPrecos } from './estoqueBanco.js';
import { lerEstoque } from './estoqueDisponivel.js';
import { lerTabelaPrecos } from './precosSemana.js';

// O arquivo real tem ~14 MB; 40 MB deixa folga sem aceitar qualquer coisa.
export const MAX_PLANILHA = 40 * 1024 * 1024;

export function tokenConfere(esperado, recebido) {
  if (typeof recebido !== 'string' || !recebido) return false;
  const a = Buffer.from(esperado);
  const b = Buffer.from(recebido);
  return a.length === b.length && timingSafeEqual(a, b);
}

function bancoPadrao() {
  return prepararEstoque(gravar());
}

function receber(banco, arquivo) {
  const planilha = lerEstoque(arquivo);
  const { salvo } = salvarEstoque(banco(), planilha, new Date().toISOString());
  return { ok: true, data: planilha.data, itens: planilha.linhas.length, origem: planilha.origem, salvo };
}

export function receberPrecos(banco, arquivo) {
  const tabela = lerTabelaPrecos(arquivo);
  salvarPrecos(banco(), tabela, new Date().toISOString());
  return { ok: true, itens: tabela.itens.length, vigencia: tabela.vigencia };
}

const responderErro = (res, erro) => {
  if (erro.status) return res.status(erro.status).json({ error: erro.message });
  console.error('estoque disponível:', erro);
  return res.status(500).json({ error: 'não consegui guardar a planilha de estoque' });
};

const corpoCru = express.raw({ type: () => true, limit: MAX_PLANILHA });

/** Router protegido pelo token do script do Gmail; `tratar(banco, arquivo)` devolve o JSON de resposta. */
function criarRouterComToken({ token, banco, tratar }) {
  const router = express.Router();
  const ativo = token.length >= 32;
  if (token && !ativo) console.warn('FRIBOI_TOKEN_ESTOQUE ignorado: precisa de 32+ caracteres');
  router.use((req, res, next) => {
    if (!ativo) return res.status(404).json({ error: 'não encontrado' });
    if (!tokenConfere(token, req.get('x-token-estoque'))) {
      return res.status(401).json({ error: 'token do estoque inválido' });
    }
    res.set('Cache-Control', 'no-store');
    return next();
  });
  router.post('/', corpoCru, (req, res) => {
    try {
      res.json(tratar(banco, req.body));
    } catch (erro) {
      responderErro(res, erro);
    }
  });
  return router;
}

export function criarRouterEstoqueScript({ token = process.env.FRIBOI_TOKEN_ESTOQUE ?? '', banco = bancoPadrao } = {}) {
  return criarRouterComToken({ token, banco, tratar: receber });
}

export function criarRouterPrecosScript({ token = process.env.FRIBOI_TOKEN_ESTOQUE ?? '', banco = bancoPadrao } = {}) {
  return criarRouterComToken({ token, banco, tratar: receberPrecos });
}

export function criarRouterEstoque({ banco = bancoPadrao } = {}) {
  const router = express.Router();
  router.get('/', (req, res) => {
    try {
      const { data, unidade, temperatura } = req.query;
      res.json(estoqueAtual(banco(), { data, unidade, temperatura }) ?? { vazio: true });
    } catch (erro) {
      responderErro(res, erro);
    }
  });
  router.get('/disponivel', (req, res) => {
    try {
      const { data, temperatura } = req.query;
      res.json(produtosDisponiveis(banco(), { data, temperatura }) ?? { vazio: true });
    } catch (erro) {
      responderErro(res, erro);
    }
  });
  router.post('/manual-precos', corpoCru, (req, res) => {
    try {
      res.json(receberPrecos(banco, req.body));
    } catch (erro) {
      responderErro(res, erro);
    }
  });
  router.post('/manual', corpoCru, (req, res) => {
    try {
      res.json(receber(banco, req.body));
    } catch (erro) {
      responderErro(res, erro);
    }
  });
  return router;
}

export const router = criarRouterEstoque();
