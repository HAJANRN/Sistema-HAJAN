import express from 'express';
import { papel } from '../usuarios/acesso.js';
import { quemFez } from '../base/registroRoutes.js';
import { gereSistema } from '../usuarios/equipes.js';
import { gravar } from '../emissor/emissorBanco.js';
import { guardarModelo, lerModelo, modeloExiste, nomeDoArquivo, preencherFormulario } from './formularioProrrogacao.js';
import {
  cancelarProrrogacao,
  listarDoPedido,
  marcarRespondida,
  prepararProrrogacoes,
  registrarProrrogacao,
} from './prorrogacoes.js';
import { concluirProrrogacao, guardarPlanilha, lerPlanilhaDevolucoes, linhasDoPedidoComMarcas, listarSelos, marcaDoPedido, marcarEtapa, prepararSelos } from './selosProrrogacao.js';

/** Registro das prorrogações pedidas; logística e vendas usam (área comum). */
export const router = express.Router();

let banco = null;
export const bancoProrrogacoes = () => (banco ??= prepararSelos(prepararProrrogacoes(gravar())));

function responder(res, erro, padrao) {
  if ([400, 404, 409].includes(erro?.status)) return res.status(erro.status).json({ error: erro.message });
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
    const db = bancoProrrogacoes();
    const itens = listarDoPedido(db, { tipo, numero, rota });
    res.json({ itens, marca: marcaDoPedido(db, { tipo, numero, rota }), linhas: linhasDoPedidoComMarcas(db, { tipo, numero, rota }, itens) });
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

const TIPO_XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

const soQuemGereSistema = (req, res, next) =>
  gereSistema(papel(req)) ? next() : res.status(403).json({ error: 'só a administração e a TI enviam este arquivo' });

/** Cabeçalho com nome ASCII de reserva e o nome completo em UTF-8 (RFC 5987). */
function cabecalhoDeAnexo(nome) {
  const ascii = nome.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^\x20-\x7e]/g, '_').replace(/["\\%]/g, '_');
  const utf8 = encodeURIComponent(nome).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
  return `attachment; filename="${ascii}"; filename*=UTF-8''${utf8}`;
}

router.get('/selos', (req, res) => {
  try {
    res.json({ ...listarSelos(bancoProrrogacoes()), podeImportar: gereSistema(papel(req)) });
  } catch (erro) {
    responder(res, erro, 'não consegui ler os selos de prorrogação');
  }
});

router.post('/etapa', (req, res) => {
  try {
    marcarEtapa(bancoProrrogacoes(), req.body ?? {}, quemFez(req, res, papel(req)));
    res.json({ ok: true });
  } catch (erro) {
    responder(res, erro, 'não consegui marcar a etapa');
  }
});

router.post('/concluir', (req, res) => {
  try {
    concluirProrrogacao(bancoProrrogacoes(), req.body ?? {});
    res.json({ ok: true });
  } catch (erro) {
    responder(res, erro, 'não consegui concluir a prorrogação');
  }
});

/** Carga inicial: a equipe informou que a planilha está toda concluída até esta linha. */
const LINHAS_JA_CONCLUIDAS = 192;

router.put('/planilha', soQuemGereSistema, express.raw({ type: '*/*', limit: '10mb' }), (req, res) => {
  try {
    const arquivo = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
    const { itens, semLigacao } = lerPlanilhaDevolucoes(arquivo, LINHAS_JA_CONCLUIDAS);
    guardarPlanilha(bancoProrrogacoes(), itens);
    res.json({ total: itens.length, semLigacao });
  } catch (erro) {
    responder(res, erro, 'não consegui importar a planilha');
  }
});

router.get('/formulario/modelo', (req, res) => {
  res.json({ existe: modeloExiste(), podeEnviar: gereSistema(papel(req)) });
});

router.put('/formulario/modelo', soQuemGereSistema, express.raw({ type: '*/*', limit: '5mb' }), (req, res) => {
  try {
    guardarModelo(Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0));
    res.json({ existe: true });
  } catch (erro) {
    responder(res, erro, 'não consegui guardar o modelo do formulário');
  }
});

router.post('/formulario', (req, res) => {
  try {
    const dados = req.body ?? {};
    const pronto = preencherFormulario(lerModelo(), dados);
    res.setHeader('Content-Type', TIPO_XLSX);
    res.setHeader('Content-Disposition', cabecalhoDeAnexo(nomeDoArquivo(dados)));
    res.send(Buffer.from(pronto));
  } catch (erro) {
    responder(res, erro, 'não consegui montar o formulário');
  }
});

let leitorAtual = null;
/** Liga o leitor da caixa de entrada a esta rota de estado (chamado ao iniciar o servidor). */
export const definirLeitor = (leitor) => {
  leitorAtual = leitor;
};

router.get('/leitor', (req, res) => {
  res.json(leitorAtual?.estado() ?? { ligado: false, ultimaVerificacao: null, ultimoErro: null });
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
