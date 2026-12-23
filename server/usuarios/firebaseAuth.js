import { FIREBASE_PROJETO } from '../config.js';
import { EQUIPES } from './equipes.js';

/**
 * Confere o ID token do Firebase Authentication e devolve o papel da pessoa.
 *
 * O firebase-admin só é carregado no modo 'firebase', para o modo de senha não pagar o custo.
 * Com FIREBASE_AUTH_EMULATOR_HOST definido, o próprio firebase-admin passa a aceitar os tokens
 * do emulador local. Os testes trocam o verificador por um falso com `definirVerificador`.
 */
let verificador = null;

async function verificadorPadrao(idToken) {
  return obterAuth().then((auth) => auth.verifyIdToken(idToken));
}

async function obterAuth() {
  const { initializeApp, getApps } = await import('firebase-admin/app');
  const { getAuth } = await import('firebase-admin/auth');
  const app = getApps()[0] ?? initializeApp({ projectId: FIREBASE_PROJETO });
  return getAuth(app);
}

export function definirVerificador(funcao) {
  verificador = funcao;
}

const PAPEIS = new Set(EQUIPES);

/**
 * Papel de quem mandou o token: o da custom claim `papel`, ou 'operacao' para uma conta válida sem
 * papel definido. Token inválido, vencido ou de outro projeto devolve null.
 */
export async function papelDoToken(idToken) {
  if (typeof idToken !== 'string' || idToken.length < 20 || idToken.length > 8192) return null;
  try {
    const dados = await (verificador ?? verificadorPadrao)(idToken);
    if (!dados?.uid) return null;
    return {
      uid: dados.uid,
      email: dados.email ?? null,
      papel: PAPEIS.has(dados.papel) ? dados.papel : 'operacao',
    };
  } catch {
    return null;
  }
}

export async function usuarioFirebase(uid) {
  return (await obterAuth()).getUser(uid);
}

export async function listarUsuariosFirebase() {
  const auth = await obterAuth();
  const contas = [];
  let pageToken;
  do {
    const pagina = await auth.listUsers(1000, pageToken);
    contas.push(...pagina.users.filter((conta) => PAPEIS.has(conta.customClaims?.papel)));
    pageToken = pagina.pageToken;
  } while (pageToken);
  return contas;
}
