/**
 * Cria (ou atualiza) um usuário do login pelo Firebase, com o papel de acesso.
 *
 *   node scripts/criar-usuario.mjs <usuario> [--papel administracao|operacao] [--senha <senha>]
 *
 * O usuário vira o e-mail interno <usuario>@hajan.local (o mesmo de src/usuario.ts). Sem --senha,
 * uma senha forte é gerada e mostrada uma única vez. Se o usuário já existe, só o papel (e a senha,
 * quando informada) é atualizado.
 *
 * Projeto real: FRIBOI_FIREBASE_PROJETO=sistema-hajan e credenciais de administrador do projeto
 * (GOOGLE_APPLICATION_CREDENTIALS apontando para a chave de uma conta de serviço).
 * Emulador local: FIREBASE_AUTH_EMULATOR_HOST=127.0.0.1:9099 e FRIBOI_FIREBASE_PROJETO=demo-sistema-hajan.
 */
import { randomBytes } from 'node:crypto';
import { initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';

const DOMINIO_USUARIOS = 'hajan.local';
const USUARIO_VALIDO = /^[a-z0-9][a-z0-9._-]{1,39}$/;
const PAPEIS = ['administracao', 'operacao'];

function sair(mensagem) {
  console.error(mensagem);
  process.exit(1);
}

const args = process.argv.slice(2);
const opcao = (nome) => {
  const i = args.indexOf(`--${nome}`);
  if (i === -1) return undefined;
  const valor = args[i + 1];
  if (!valor || valor.startsWith('--')) sair(`falta o valor de --${nome}`);
  args.splice(i, 2);
  return valor;
};
const papel = opcao('papel') ?? 'administracao';
const senhaInformada = opcao('senha');
const usuario = String(args[0] ?? '')
  .normalize('NFD')
  .replace(/[̀-ͯ]/g, '')
  .trim()
  .toLowerCase();

if (!usuario) {
  sair('uso: node scripts/criar-usuario.mjs <usuario> [--papel administracao|operacao] [--senha <senha>]');
}
if (!USUARIO_VALIDO.test(usuario)) {
  sair('usuário inválido: use letras, números, ponto, hífen ou sublinhado, de 2 a 40 caracteres, sem espaços');
}
if (!PAPEIS.includes(papel)) sair(`papel deve ser um de: ${PAPEIS.join(', ')}`);
if (senhaInformada !== undefined && senhaInformada.length < 8) {
  sair('a senha precisa ter pelo menos 8 caracteres');
}

const projectId = process.env.FRIBOI_FIREBASE_PROJETO ?? 'sistema-hajan';
const auth = getAuth(initializeApp({ projectId }));
const email = `${usuario}@${DOMINIO_USUARIOS}`;

let conta;
let senhaGerada;
try {
  conta = await auth.getUserByEmail(email);
  if (senhaInformada) await auth.updateUser(conta.uid, { password: senhaInformada });
} catch (erro) {
  if (erro?.code !== 'auth/user-not-found') sair(`não consegui consultar o Firebase: ${erro.message}`);
  senhaGerada = senhaInformada ? undefined : randomBytes(9).toString('base64url');
  conta = await auth.createUser({
    email,
    password: senhaInformada ?? senhaGerada,
    displayName: usuario,
  });
}
await auth.setCustomUserClaims(conta.uid, { papel });

console.log(`usuário: ${usuario}`);
console.log(`papel:   ${papel}`);
console.log(`projeto: ${projectId}${process.env.FIREBASE_AUTH_EMULATOR_HOST ? ' (emulador local)' : ''}`);
if (senhaGerada) console.log(`senha:   ${senhaGerada}   (anote agora: ela não é mostrada de novo)`);
process.exit(0);
