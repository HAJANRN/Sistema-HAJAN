import express from 'express';
import { papel, usuarioDaSessao } from './acesso.js';
import { gravar } from './emissorBanco.js';
import { listarNotificacoes, marcarLidas, prepararNotificacoes } from './notificacoes.js';

export const router = express.Router();

let banco = null;
/** Banco das notificações; as regras futuras usam isto com `criarNotificacao`. */
export const bancoNotificacoes = () => (banco ??= prepararNotificacoes(gravar()));

/** Quem lê: a conta da equipe ou o login mestre do escritório. */
const leitorDe = (req) => {
  const id = usuarioDaSessao(req);
  return id === null ? 'admin' : `u-${id}`;
};

router.get('/', (req, res) => {
  try {
    res.json(listarNotificacoes(bancoNotificacoes(), { papel: papel(req), leitor: leitorDe(req) }));
  } catch (erro) {
    console.error('notificações:', erro);
    res.status(500).json({ error: 'não consegui ler as notificações' });
  }
});

router.post('/lidas', (req, res) => {
  const ids = Array.isArray(req.body?.ids) ? req.body.ids.slice(0, 500) : null;
  try {
    marcarLidas(bancoNotificacoes(), leitorDe(req), ids, papel(req));
    res.json(listarNotificacoes(bancoNotificacoes(), { papel: papel(req), leitor: leitorDe(req) }));
  } catch (erro) {
    console.error('notificações:', erro);
    res.status(500).json({ error: 'não consegui marcar como lidas' });
  }
});
