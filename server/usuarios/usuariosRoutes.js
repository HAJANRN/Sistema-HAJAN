import express from 'express';
import { USUARIO_AMBIENTE } from '../config.js';
import { gravar } from '../emissor/emissorBanco.js';
import { usuarioDaSessao } from './acesso.js';
import { criarArmazemDeSessoes } from './sessoes.js';
import { atualizarUsuario, buscarAtivo, criarUsuario, listarUsuarios, prepararUsuarios, usuarioDeId } from './usuarios.js';

/** Contas das equipes. O gate da API já deixa só Administração e TI chegarem aqui. */
export const router = express.Router();

let banco = null;
export const bancoUsuarios = () => (banco ??= prepararUsuarios(gravar()));

let armazem = null;
/** Sessões de login guardadas no mesmo banco das contas. */
export const armazemDeSessoes = () => (armazem ??= criarArmazemDeSessoes(bancoUsuarios()));

/** Para o gate de cada requisição: conta ativa ou null (banco fora do ar = sem acesso). */
export function contaAtiva(id) {
  try {
    return buscarAtivo(bancoUsuarios(), id);
  } catch {
    return null;
  }
}

function responder(res, erro, padrao) {
  if (erro?.status === 400 || erro?.status === 404) return res.status(erro.status).json({ error: erro.message });
  console.error(padrao, erro);
  return res.status(500).json({ error: padrao });
}

router.get('/', (req, res) => {
  try {
    res.json(listarUsuarios(bancoUsuarios()));
  } catch (erro) {
    responder(res, erro, 'não consegui ler os usuários');
  }
});

router.post('/', (req, res) => {
  try {
    res.status(201).json(criarUsuario(bancoUsuarios(), req.body ?? {}, { reservado: USUARIO_AMBIENTE }));
  } catch (erro) {
    responder(res, erro, 'não consegui criar o usuário');
  }
});

const MENSAGEM_SESSOES_NAO_ENCERRADAS =
  'As alterações foram salvas, mas não consegui encerrar as sessões abertas da conta. Tente encerrá-las de novo.';

/** Id da rota: inteiro positivo, senão 400. */
function idDaRota(valor) {
  const id = Number(valor);
  if (!/^\d+$/.test(String(valor)) || !Number.isSafeInteger(id) || id < 1) {
    throw Object.assign(new Error('usuário inválido'), { status: 400 });
  }
  return id;
}

/** Depois de desativar a conta ou redefinir a senha, as sessões abertas não valem mais. */
const encerraSessoes = (dados) => (dados.ativo !== undefined && !dados.ativo) || Boolean(dados.senha);

router.patch('/:id', (req, res) => {
  const dados = req.body ?? {};
  let atualizado;
  try {
    atualizado = atualizarUsuario(bancoUsuarios(), req.params.id, dados, usuarioDaSessao(req));
  } catch (erro) {
    return responder(res, erro, 'não consegui salvar o usuário');
  }
  if (encerraSessoes(dados)) {
    try {
      armazemDeSessoes().revogarDaConta(atualizado.id);
    } catch (erro) {
      console.error('sessões: falha ao encerrar as sessões da conta:', erro.message);
      return res.status(500).json({ error: MENSAGEM_SESSOES_NAO_ENCERRADAS });
    }
  }
  return res.json(atualizado);
});

router.post('/:id/encerrar-sessoes', (req, res) => {
  try {
    const id = idDaRota(req.params.id);
    if (usuarioDeId(bancoUsuarios(), id) === null) {
      throw Object.assign(new Error('usuário não encontrado'), { status: 404 });
    }
    res.json({ encerradas: armazemDeSessoes().revogarDaConta(id) });
  } catch (erro) {
    responder(res, erro, 'não consegui encerrar as sessões');
  }
});
