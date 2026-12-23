import express from 'express';
import { USUARIO_AMBIENTE } from '../config.js';
import { ipDoCliente, papel, usuarioDaSessao } from '../usuarios/acesso.js';
import { gravar } from '../emissor/emissorBanco.js';
import { deveRegistrar, gravarRegistro, listarRegistro, prepararRegistro } from './registro.js';
import { usuarioDeId } from '../usuarios/usuarios.js';
import { bancoUsuarios } from '../usuarios/usuariosRoutes.js';

/** Leitura do registro: o gate da API só deixa Administração e TI chegarem aqui. */
export const router = express.Router();

let banco = null;
const bancoRegistro = () => (banco ??= prepararRegistro(gravar()));

/** Usuário digitado no login, só se for uma conta que existe (senha digitada no campo errado não vai pro registro). */
function contaDigitada(req) {
  const digitado = typeof req.body?.usuario === 'string' ? req.body.usuario.trim().toLowerCase() : '';
  if (!digitado) return '—';
  if (digitado === String(USUARIO_AMBIENTE).toLowerCase()) return `${USUARIO_AMBIENTE} (login)`;
  try {
    const existe = bancoUsuarios().prepare('SELECT 1 FROM usuarios WHERE usuario = ?').get(digitado);
    return existe ? `${digitado} (login)` : 'usuário desconhecido (login)';
  } catch {
    return 'usuário desconhecido (login)';
  }
}

export function quemFez(req, res, papelAtual) {
  if (/^\/api\/estoque\/(planilha|precos)(\/|\?|$)/.test(String(req.originalUrl ?? ''))) {
    // Só o script do Gmail usa essa rota; token errado é recusado com 401 (ou 404 sem a variável).
    return res.statusCode === 401 || res.statusCode === 404 ? 'estoque (token inválido)' : 'estoque (script do Gmail)';
  }
  if (/^\/api\/abatimentos-gmail(\/|\?|$)/.test(String(req.originalUrl ?? ''))) {
    return res.statusCode === 401 || res.statusCode === 404 ? 'abatimentos (token inválido)' : 'abatimentos (script do Gmail)';
  }
  if (/^\/api\/pedidos-mtz\/pdf(\/|\?|$)/.test(String(req.originalUrl ?? ''))) {
    return res.statusCode === 401 || res.statusCode === 404 ? 'pedidos (token inválido)' : 'pedidos (script do Gmail)';
  }
  if (String(req.originalUrl ?? '').startsWith('/api/sincronia')) {
    // A sincronia recusa token errado com 401: só aí não é o agente do escritório.
    return res.statusCode === 401 ? 'sincronia (token inválido)' : 'sincronia do escritório';
  }
  const id = usuarioDaSessao(req);
  if (id !== null) {
    try {
      return usuarioDeId(bancoUsuarios(), id) ?? `conta ${id}`;
    } catch {
      return `conta ${id}`;
    }
  }
  if (papelAtual === 'administracao') return USUARIO_AMBIENTE;
  return contaDigitada(req);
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
        quem: quemFez(req, res, papelAtual),
        papel: papelAtual,
        metodo: req.method,
        caminho,
        status: res.statusCode,
        ip: ipDoCliente(req),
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
