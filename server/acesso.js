import { createHmac, randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {
  ADMIN_HORAS,
  AUTH_MODO,
  SENHA_AMBIENTE,
  TUNEL_TAILSCALE,
  SENHA_ARQUIVO,
  USUARIO_AMBIENTE,
  VISITA_DIAS,
  VISITA_TOKEN,
} from './config.js';
import { ehEquipe } from './equipes.js';

export const COOKIE_ACESSO = 'expedicao_acesso';
export const COOKIE_ADMIN = 'expedicao_admin';
/**
 * Sessão do modo Firebase. Precisa se chamar `__session`: atrás do Firebase Hosting é o único
 * cookie que chega ao servidor.
 */
export const COOKIE_SESSAO = '__session';
export const modoFirebase = () => AUTH_MODO === 'firebase';

const assinar = (conteudo) =>
  createHmac('sha256', VISITA_TOKEN).update(conteudo).digest('base64url');

const iguais = (a, b) => {
  const x = Buffer.from(String(a));
  const y = Buffer.from(String(b));
  return x.length === y.length && timingSafeEqual(x, y);
};

const cookie = (nome, prefixo, segundos) => {
  const conteudo = `${prefixo}.${Date.now() + segundos * 1000}`;
  return `${nome}=${conteudo}.${assinar(conteudo)}; Path=/; Max-Age=${segundos}; HttpOnly; SameSite=Lax`;
};

export const headerCookieAcesso = () => cookie(COOKIE_ACESSO, 'acesso', VISITA_DIAS * 86_400);
export const headerCookieAdmin = () => cookie(COOKIE_ADMIN, 'admin', ADMIN_HORAS * 3600);
export const headerCookieSair = () =>
  modoFirebase()
    ? `${COOKIE_SESSAO}=; Path=/; Max-Age=0; HttpOnly; SameSite=Lax`
    : `${COOKIE_ADMIN}=; Path=/; Max-Age=0; HttpOnly; SameSite=Lax`;
/** Cookie da sessão do modo Firebase, com o papel conferido no token; dura o mesmo que o de admin. */
export const headerCookieSessao = (papelConferido, uid) =>
  cookie(
    COOKIE_SESSAO,
    uid ? `${papelConferido}|${Buffer.from(String(uid)).toString('base64url')}` : papelConferido,
    ADMIN_HORAS * 3600,
  );

/** Conta das equipes: o cookie guarda só o id; equipe e situação vêm do banco a cada requisição. */
export const headerCookieUsuario = (id, sessao = 1) =>
  cookie(COOKIE_ADMIN, `u-${Number(id)}-${Number(sessao)}`, ADMIN_HORAS * 3600);

let resolverUsuario = () => null;
/** O servidor liga aqui a busca da conta ativa ({ id, papel } ou null). */
export function definirResolvedorUsuario(funcao) {
  resolverUsuario = funcao;
}

/** Cabeça do cookie assinado e dentro do prazo, ou null. */
function lerCookie(req, nome) {
  const bruto = String(req.headers.cookie ?? '')
    .split(';')
    .map((parte) => parte.trim())
    .find((parte) => parte.startsWith(`${nome}=`))
    ?.slice(nome.length + 1);
  if (!bruto) return null;
  const corte = bruto.lastIndexOf('.');
  if (corte <= 0) return null;
  const conteudo = bruto.slice(0, corte);
  if (!iguais(bruto.slice(corte + 1), assinar(conteudo))) return null;
  const [cabeca, expira] = conteudo.split('.');
  return Number(expira) > Date.now() ? cabeca : null;
}

const temCookieValido = (req, nome, prefixo) => lerCookie(req, nome) === prefixo;

/** Id da conta da equipe logada; null para o login mestre ou sem sessão. */
const contaDoCookie = (req) => /^u-(\d+)-(\d+)$/.exec(lerCookie(req, COOKIE_ADMIN) ?? '');

export function usuarioDaSessao(req) {
  const achado = contaDoCookie(req);
  return achado ? Number(achado[1]) : null;
}

export function identidadeFirebaseDaSessao(req) {
  if (!modoFirebase()) return null;
  const conteudo = lerCookie(req, COOKIE_SESSAO) ?? '';
  const [papelDaSessao, uidCodificado] = conteudo.split('|');
  if (!ehEquipe(papelDaSessao) || !uidCodificado || !/^[A-Za-z0-9_-]+$/.test(uidCodificado)) return null;
  const uid = Buffer.from(uidCodificado, 'base64url').toString();
  return uid && uid.length <= 128 ? uid : null;
}

function papelDaConta(req) {
  if (temCookieValido(req, COOKIE_ADMIN, 'admin')) return 'administracao';
  const achado = contaDoCookie(req);
  const conta = achado ? resolverUsuario(Number(achado[1]), Number(achado[2])) : null;
  return conta && ehEquipe(conta.papel) ? conta.papel : 'operacao';
}

/** Confere o token do link sem vazar tempo de resposta proporcional ao acerto. */
export const tokenOk = (candidato) => iguais(candidato, VISITA_TOKEN);
export const usuarioOk = (candidato) => iguais(candidato, USUARIO_AMBIENTE);

let hashCache = null;

const hashGuardado = () => {
  if (hashCache !== null) return hashCache;
  try {
    const texto = fs.readFileSync(SENHA_ARQUIVO, 'utf8').trim();
    hashCache = texto.startsWith('scrypt$') ? texto : '';
  } catch {
    hashCache = '';
  }
  return hashCache;
};

/** No modo Firebase quem guarda as senhas é o Firebase: o acesso está sempre configurado. */
export const senhaDefinida = () => modoFirebase() || Boolean(hashGuardado() || SENHA_AMBIENTE);

export function conferirSenha(candidata) {
  const guardado = hashGuardado();
  if (guardado) {
    const [, salt, hash] = guardado.split('$');
    if (!salt || !hash) return false;
    const calculado = scryptSync(String(candidata ?? ''), Buffer.from(salt, 'hex'), 64);
    return iguais(calculado.toString('hex'), hash);
  }
  if (SENHA_AMBIENTE) return iguais(candidata, SENHA_AMBIENTE);
  return false;
}

export function conferirCredenciais(usuario, senha) {
  const usuarioValido = usuarioOk(usuario);
  const senhaValida = conferirSenha(senha);
  return usuarioValido && senhaValida;
}

export function definirSenha(nova) {
  const texto = String(nova ?? '');
  if (texto.length < 4) throw new Error('a senha precisa ter pelo menos 4 caracteres');
  const salt = randomBytes(16).toString('hex');
  const hash = scryptSync(texto, Buffer.from(salt, 'hex'), 64).toString('hex');
  fs.mkdirSync(path.dirname(SENHA_ARQUIVO), { recursive: true });
  fs.writeFileSync(SENHA_ARQUIVO, `scrypt$${salt}$${hash}\n`);
  hashCache = `scrypt$${salt}$${hash}`;
}

const noTunel = (endereco) =>
  /^100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\./.test(String(endereco ?? ''));

/**
 * Quem chega pelo túnel precisa do cookie do link; sem ele o acesso é negado (link expirado não
 * vira acesso da rede local). A senha só muda o nível: sem ela a pessoa acompanha e marca entregas,
 * com ela abre a importação e os ajustes. Enquanto o escritório não cria a senha, quem vem de fora
 * fica no nível de trabalho — a administração fica só na rede local.
 */
export function decidir(req) {
  // Modo Firebase: vale só o cookie de sessão emitido depois de conferir o token; IP não conta.
  if (modoFirebase()) {
    const cabeca = lerCookie(req, COOKIE_SESSAO);
    const equipe = String(cabeca ?? '').split('|', 1)[0];
    return ehEquipe(equipe) ? equipe : 'operacao';
  }
  if (TUNEL_TAILSCALE && (noTunel(req.socket?.localAddress) || noTunel(req.socket?.remoteAddress))) {
    if (!temCookieValido(req, COOKIE_ACESSO, 'acesso')) return 'negar';
    if (!senhaDefinida()) return 'operacao';
  }
  if (!senhaDefinida()) return 'administracao';
  return papelDaConta(req);
}

export function papel(req) {
  const decisao = decidir(req);
  return decisao === 'negar' ? 'operacao' : decisao;
}

const MAX_FALTAS = 5;
/** Teto por endereço: atrás do proxy da nuvem a equipe inteira pode chegar pelo mesmo IP. */
export const MAX_FALTAS_IP = 30;
const JANELA_MS = 15 * 60 * 1000;
const tentativas = new Map();

/** Chave do bloqueio de uma pessoa: o erro de senha de uma não trava o login das outras. */
export const chaveDeLogin = (ip, quem) => `${ip}|${String(quem ?? '').trim().toLowerCase().slice(0, 80)}`;

export function bloqueado(ip, limite = MAX_FALTAS) {
  const registro = tentativas.get(ip);
  if (!registro) return false;
  if (Date.now() - registro.janela > JANELA_MS) {
    tentativas.delete(ip);
    return false;
  }
  return registro.faltas >= limite;
}

function podar() {
  if (tentativas.size < 500) return;
  const agora = Date.now();
  for (const [ip, registro] of tentativas) {
    if (agora - registro.janela > JANELA_MS) tentativas.delete(ip);
  }
}

export function registrarFalta(ip) {
  podar();
  const registro = tentativas.get(ip) ?? { faltas: 0, janela: Date.now() };
  if (Date.now() - registro.janela > JANELA_MS) {
    registro.faltas = 0;
    registro.janela = Date.now();
  }
  registro.faltas += 1;
  tentativas.set(ip, registro);
}

export const limparFaltas = (ip) => tentativas.delete(ip);
