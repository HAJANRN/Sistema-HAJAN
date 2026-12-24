/**
 * Rotas dos abatimentos (ver abatimentos.js), sob /api/anomalias/abatimentos: área comum, como as anomalias.
 * Precisa ser montado ANTES de /api/anomalias, senão `/:id` de lá captura "abatimentos".
 */
import express from 'express';
import { papel } from '../usuarios/acesso.js';
import { quemFez } from '../base/registroRoutes.js';
import { gravar } from '../emissor/emissorBanco.js';
import { prepararCadastros } from '../cadastros/cadastros.js';
import { cancelarPedido, criarPedido, dadosDoPedido, diaDe, guardar, marcarEntrou, painel, prepararAbatimentos } from './abatimentos.js';
import { lerPlanilha } from './abatimentosPlanilhas.js';
import { montarFormulario, nomeDoFormulario } from './formularioAbatimento.js';

export const router = express.Router();

const TIPO_XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const TIPOS = ['ap', 'titulos', 'ra'];

let db = null;
const banco = () => (db ??= prepararAbatimentos(prepararCadastros(gravar())));

const falhar = (res, erro, padrao) => {
  if ([400, 404, 409].includes(erro?.status)) return res.status(erro.status).json({ error: erro.message });
  console.error(padrao, erro);
  return res.status(500).json({ error: padrao });
};

/** Envolve a rota: erros conhecidos viram mensagem; o resto, 500 genérico. */
const rota = (padrao, fazer) => (req, res) => {
  try {
    return fazer(req, res);
  } catch (erro) {
    return falhar(res, erro, padrao);
  }
};

const idDaRota = (req) => {
  if (!/^[1-9]\d{0,9}$/.test(req.params.id)) throw Object.assign(new Error('id inválido'), { status: 400 });
  return Number(req.params.id);
};

/** Cabeçalho com nome ASCII de reserva e o nome completo em UTF-8 (RFC 5987). */
function cabecalhoDeAnexo(nome) {
  const ascii = nome.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^\x20-\x7e]/g, '_').replace(/["\\%]/g, '_');
  const utf8 = encodeURIComponent(nome.toWellFormed()).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
  return `attachment; filename="${ascii}"; filename*=UTF-8''${utf8}`;
}

router.get('/', rota('não consegui ler os abatimentos', (_req, res) => res.json(painel(banco(), diaDe(new Date())))));

router.put('/planilha/:tipo', express.raw({ type: () => true, limit: '20mb' }), rota('não consegui importar a planilha', (req, res) => {
  const { tipo } = req.params;
  if (!TIPOS.includes(tipo)) return res.status(404).json({ error: 'tipo de planilha desconhecido' });
  const { linhas, descartadas } = lerPlanilha(Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0), tipo);
  guardar(banco(), tipo, linhas);
  return res.json({ total: linhas.length, descartadas });
}));

router.post('/pedidos', rota('não consegui registrar o pedido', (req, res) =>
  res.status(201).json(criarPedido(banco(), req.body ?? {}, quemFez(req, res, papel(req))))));

router.post('/pedidos/:id/entrou', rota('não consegui marcar o pedido', (req, res) => res.json(marcarEntrou(banco(), idDaRota(req), { aMao: true }))));
router.post('/pedidos/:id/cancelar', rota('não consegui cancelar o pedido', (req, res) => res.json(cancelarPedido(banco(), idDaRota(req)))));

/** Os valores saem do banco; da tela vêm só o CNPJ e quem está pedindo. */
router.post('/formulario', rota('não consegui montar o formulário', (req, res) => {
  const corpo = req.body ?? {};
  const hoje = diaDe(new Date());
  const dados = dadosDoPedido(banco(), corpo, hoje);
  const pronto = {
    ...dados,
    cliente: { ...dados.cliente, cnpj: String(corpo.cnpj ?? dados.cliente.cnpj).replace(/\D/g, '').slice(0, 14) },
    solicitadoEm: hoje,
    solicitante: String(corpo.solicitante ?? '').slice(0, 160),
  };
  res.setHeader('Content-Type', TIPO_XLSX);
  res.setHeader('Content-Disposition', cabecalhoDeAnexo(nomeDoFormulario(pronto)));
  return res.send(Buffer.from(montarFormulario(pronto)));
}));
