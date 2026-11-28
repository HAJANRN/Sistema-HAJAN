/**
 * Login por nome de usuário no Firebase Authentication.
 *
 * O Firebase só entra por e-mail, então cada usuário vira um e-mail interno no domínio abaixo
 * (`joao` → `joao@hajan.local`). Ninguém precisa ter esse e-mail: ele só identifica a conta.
 * Quem digitar um e-mail completo entra com ele mesmo. O mesmo domínio é usado pelo
 * `scripts/criar-usuario.mjs` ao criar as contas.
 */
export const DOMINIO_USUARIOS = 'hajan.local';

/** Letras minúsculas, números, ponto, hífen e sublinhado; de 2 a 40 caracteres. */
const USUARIO_VALIDO = /^[a-z0-9][a-z0-9._-]{1,39}$/;

const semAcento = (texto: string) => texto.normalize('NFD').replace(/[̀-ͯ]/g, '');

/** Converte o que a pessoa digitou no e-mail da conta, ou explica por que o usuário não vale. */
export function emailDoUsuario(
  digitado: string,
  dominio: string = DOMINIO_USUARIOS,
): { ok: true; email: string } | { ok: false; erro: string } {
  const texto = digitado.trim();
  if (!texto) return { ok: false, erro: 'Digite o usuário.' };
  if (texto.includes('@')) return { ok: true, email: texto.toLowerCase() };
  const usuario = semAcento(texto).toLowerCase();
  if (!USUARIO_VALIDO.test(usuario)) {
    return {
      ok: false,
      erro: 'Usuário inválido: use letras, números, ponto, hífen ou sublinhado, sem espaços.',
    };
  }
  return { ok: true, email: `${usuario}@${dominio}` };
}
