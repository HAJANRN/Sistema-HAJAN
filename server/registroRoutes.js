import express from 'express';
import { USUARIO_AMBIENTE } from './config.js';
import { papel, usuarioDaSessao } from './acesso.js';
import { gravar } from './emissorBanco.js';
import { deveRegistrar, gravarRegistro, listarRegistro, prepararRegistro } from './registro.js';
import { usuarioDeId } from './usuarios.js';
import { bancoUsuarios } from './usuariosRoutes.js';

/** Leitura do registro: o gate da API só deixa Administração e TI chegarem aqui. */
export const router = express.Router();

let banco = null;
const bancoRegistro = () => (banco ??= prepararRegistro(gravar()));

function quemFez(req, papelAtual) {
  if (String(req.originalUrl ?? '').startsWith('/api/sincronia')) return 'sincronia do escritório';
  const id = usuarioDaSessao(req);
  if (id !== null) {
    try {
      return usuarioDeId(bancoUsuarios(), id) ?? `conta ${id}`;
    } catch {
      return `conta ${id}`;
    }
  }
  if (papelAtual === 'administracao') return USUARIO_AMBIENTE;
  // Login: ainda sem sessão, vale o usuário digitado (nunca a senha).
  const digitado = typeof req.body?.usuario === 'string' ? req.body.usuario.trim() : '';
  return digitado ? `${digitado} (login)` : '—';
}

/** Middleware: anota cada alteração, login e acesso negado quando a resposta termina. */
export function registrarAtividade(req, res, next) {
  const inicio = process.hrtime.bigint();
  res.on('finish', () => {
    const caminho = String(req.originalUrl ?? '').split('?')[0];
    if (!deveRegistrar(req.method, caminho, res.statusCode)) return;
    try {
      const papelAtual = papel(req);
      gravarRegistro(bancoRegistro(), {
        quem: quemFez(req, papelAtual),
        papel: papelAtual,
        metodo: req.method,
        caminho,
        status: res.statusCode,
        ip: req.socket?.remoteAddress,
        ms: Number(process.hrtime.bigint() - inicio) / 1e6,
      });
    } catch (erro) {
      console.error('registro de atividade falhou:', erro.message);
    }
  });
  next();
}

router.get('/', (req, res) => {
  try {
    res.json(
      listarRegistro(bancoRegistro(), {
        depois: req.query.depois,
        antes: req.query.antes,
        equipe: typeof req.query.equipe === 'string' ? req.query.equipe : '',
        texto: typeof req.query.texto === 'string' ? req.query.texto : '',
      }),
    );
  } catch (erro) {
    console.error('registro:', erro);
    res.status(500).json({ error: 'não consegui ler o registro' });
  }
});
