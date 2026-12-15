import express from 'express';
import { USUARIO_AMBIENTE } from './config.js';
import { gravar } from './emissorBanco.js';
import { usuarioDaSessao } from './acesso.js';
import { criarArmazemDeSessoes } from './sessoes.js';
import { atualizarUsuario, buscarAtivo, criarUsuario, listarUsuarios, prepararUsuarios } from './usuarios.js';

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

router.patch('/:id', (req, res) => {
  try {
    res.json(atualizarUsuario(bancoUsuarios(), req.params.id, req.body ?? {}, usuarioDaSessao(req)));
  } catch (erro) {
    responder(res, erro, 'não consegui salvar o usuário');
  }
});
