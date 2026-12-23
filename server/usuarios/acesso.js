import { createHmac, randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {
  ADMIN_HORAS,
  AUTH_MODO,
  PROXY_CONFIAVEL,
  SENHA_AMBIENTE,
  TUNEL_TAILSCALE,
  SENHA_ARQUIVO,
  USUARIO_AMBIENTE,
  VISITA_DIAS,
  VISITA_TOKEN,
} from '../config.js';
import { ehEquipe } from './equipes.js';
import { problemaDaSenha } from './politicaSenha.js';
import { criarArmazemEmMemoria } from './tentativasLogin.js';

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

const ATRIBUTOS_COOKIE = `HttpOnly; SameSite=Lax${PROXY_CONFIAVEL ? '; Secure' : ''}`;

const cookie = (nome, prefixo, segundos) => {
  const conteudo = `${prefixo}.${Date.now() + segundos * 1000}`;
  return `${nome}=${conteudo}.${assinar(conteudo)}; Path=/; Max-Age=${segundos}; ${ATRIBUTOS_COOKIE}`;
};

/** IP do visitante: o real atrás do proxy confiável; senão o do socket. (O túnel Tailscale não usa isto.) */
export const ipDoCliente = (req) => req.ip ?? req.socket?.remoteAddress ?? 'desconhecido';

/** Atrás do proxy da nuvem, confia em um salto (o IP vem do cabeçalho dele); senão não mexe na configuração. */
export function configurarProxy(app, confiavel) {
  if (confiavel) app.set('trust proxy', 1);
}

export const headerCookieAcesso = () => cookie(COOKIE_ACESSO, 'acesso', VISITA_DIAS * 86_400);
export const headerCookieSair = () =>
  modoFirebase()
    ? `${COOKIE_SESSAO}=; Path=/; Max-Age=0; ${ATRIBUTOS_COOKIE}`
    : `${COOKIE_ADMIN}=; Path=/; Max-Age=0; ${ATRIBUTOS_COOKIE}`;
/** Cookie da sessão do modo Firebase, com o papel conferido no token; dura o mesmo que o de admin. */
export const headerCookieSessao = (papelConferido, uid) =>
  cookie(
    COOKIE_SESSAO,
    uid ? `${papelConferido}|${Buffer.from(String(uid)).toString('base64url')}` : papelConferido,
    ADMIN_HORAS * 3600,
  );

/**
 * Cookie do login LOCAL (usuário e senha deste servidor): guarda só o id; quem vale (e para quem) é o
 * armazém no servidor. Não confundir com `headerCookieSessao`, o cookie do modo Firebase, que leva o
 * papel já conferido no token.
 */
export const headerCookieSessaoLocal = (id) => cookie(COOKIE_ADMIN, `s-${id}`, ADMIN_HORAS * 3600);

let resolverUsuario = () => null;
/** O servidor liga aqui a busca da conta ativa pelo id ({ id, papel } ou null). */
export function definirResolvedorUsuario(funcao) {
  resolverUsuario = funcao;
}

let obterArmazem = () => null;
/** O servidor liga aqui, de forma preguiçosa, o armazém de sessões (exceção ou null = sem sessões). */
export function definirArmazemDeSessoes(obter) {
  obterArmazem = obter;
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

const FORMATO_DA_SESSAO = /^s-([A-Za-z0-9_-]{43})$/;

/** Sessão local da requisição ({ id, usuarioId, trocarSenha }) ou null; falha do armazém = sem sessão. */
export function sessaoDaRequisicao(req) {
  if (modoFirebase()) return null;
  const achado = FORMATO_DA_SESSAO.exec(lerCookie(req, COOKIE_ADMIN) ?? '');
  if (!achado) return null;
  try {
    return obterArmazem()?.ler(achado[1]) ?? null;
  } catch (erro) {
    console.error(`sessões: falha ao ler a sessão: ${erro?.message}`);
    return null;
  }
}

/** Rotas da API que uma sessão marcada para trocar a senha ainda pode usar. */
export const ROTAS_COM_TROCA_PENDENTE = new Set(['/sessao', '/minha-senha', '/saida', '/health']);

/** Id da conta da equipe logada; null para o login mestre ou sem sessão. */
export const usuarioDaSessao = (req) => sessaoDaRequisicao(req)?.usuarioId ?? null;

export function identidadeFirebaseDaSessao(req) {
  if (!modoFirebase()) return null;
  const conteudo = lerCookie(req, COOKIE_SESSAO) ?? '';
  const [papelDaSessao, uidCodificado] = conteudo.split('|');
  if (!ehEquipe(papelDaSessao) || !uidCodificado || !/^[A-Za-z0-9_-]+$/.test(uidCodificado)) return null;
  const uid = Buffer.from(uidCodificado, 'base64url').toString();
  return uid && uid.length <= 128 ? uid : null;
}

function papelDaConta(req) {
  const sessao = sessaoDaRequisicao(req);
  if (!sessao) return 'operacao';
  if (sessao.usuarioId === null) return 'administracao';
  const conta = resolverUsuario(sessao.usuarioId);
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
  const problema = problemaDaSenha(texto, USUARIO_AMBIENTE);
  if (problema) throw new Error(problema);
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

let tentativas = criarArmazemEmMemoria();

/**
 * Passa a contar as faltas num armazém persistente (sobrevive a reinício). Uma cópia em
 * memória fica de reserva: se o armazém falhar, o bloqueio continua valendo e o login não quebra.
 */
export function usarArmazemDeTentativas(armazem) {
  const reserva = criarArmazemEmMemoria();
  const tentar = (operacao, acao) => {
    try {
      return acao();
    } catch (erro) {
      console.error(`bloqueio de login: falha ao ${operacao} no armazém persistente: ${erro?.message}`);
      return 0;
    }
  };
  tentativas = {
    faltas: (chave) => Math.max(reserva.faltas(chave), tentar('ler', () => armazem.faltas(chave))),
    registrar(chave) {
      reserva.registrar(chave);
      tentar('registrar', () => armazem.registrar(chave));
    },
    limpar(chave) {
      reserva.limpar(chave);
      tentar('limpar', () => armazem.limpar(chave));
    },
  };
}

/** Chave do bloqueio de uma pessoa: o erro de senha de uma não trava o login das outras. */
export const chaveDeLogin = (ip, quem) => `${ip}|${String(quem ?? '').trim().toLowerCase().slice(0, 80)}`;

export const bloqueado = (chave, limite = MAX_FALTAS) => tentativas.faltas(chave) >= limite;

export const registrarFalta = (chave) => tentativas.registrar(chave);

export const limparFaltas = (chave) => tentativas.limpar(chave);
