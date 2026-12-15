import express from 'express';
import { gravar } from './emissorBanco.js';
import {
  cancelarProrrogacao,
  listarDoPedido,
  marcarRespondida,
  prepararProrrogacoes,
  registrarProrrogacao,
} from './prorrogacoes.js';

/** Registro das prorrogações pedidas; logística e vendas usam (área comum). */
export const router = express.Router();

let banco = null;
export const bancoProrrogacoes = () => (banco ??= prepararProrrogacoes(gravar()));

function responder(res, erro, padrao) {
  if (erro?.status === 400 || erro?.status === 404) return res.status(erro.status).json({ error: erro.message });
  console.error(padrao, erro);
  return res.status(500).json({ error: padrao });
}

function idDaRota(req) {
  const id = Number(req.params.id);
  if (!/^\d+$/.test(req.params.id) || !Number.isSafeInteger(id) || id < 1) {
    throw Object.assign(new Error('id inválido'), { status: 400 });
  }
  return id;
}

router.get('/', (req, res) => {
  try {
    const { tipo, numero, rota } = req.query;
    res.json({ itens: listarDoPedido(bancoProrrogacoes(), { tipo, numero, rota }) });
  } catch (erro) {
    responder(res, erro, 'não consegui ler as prorrogações');
  }
});

router.post('/', (req, res) => {
  try {
    res.status(201).json(registrarProrrogacao(bancoProrrogacoes(), req.body ?? {}));
  } catch (erro) {
    responder(res, erro, 'não consegui registrar a prorrogação');
  }
});

// Rotas de caminho fixo (ex.: /formulario, /leitor) entram ACIMA destas: `/:id/...` casa com qualquer coisa.
router.post('/:id/respondida', (req, res) => {
  try {
    res.json(marcarRespondida(bancoProrrogacoes(), idDaRota(req), { origem: 'manual' }));
  } catch (erro) {
    responder(res, erro, 'não consegui marcar como respondida');
  }
});

router.post('/:id/cancelar', (req, res) => {
  try {
    res.json(cancelarProrrogacao(bancoProrrogacoes(), idDaRota(req)));
  } catch (erro) {
    responder(res, erro, 'não consegui cancelar a prorrogação');
  }
});
