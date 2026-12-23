/**
 * Política das senhas NOVAS (contas antigas continuam entrando com a senha que já têm).
 * Devolve a mensagem do problema, em português, ou null quando a senha serve.
 */
export const SENHA_MIN = 10;
const SENHA_MAX = 128;
const DISTINTOS_MIN = 4;
const LONGA_SEM_MISTURA = 16;
const TIPOS_MIN = 2;
const USUARIO_MIN_NA_SENHA = 3;

const COMUNS = new Set([
  'senha12345', '1234567890', '0123456789', '12345678910', '123456789a', 'qwerty12345',
  'qwertyuiop', 'password123', 'password12', 'passw0rd123', 'abcdefghij', 'abc1234567',
  'hajan12345', 'hajan2024', 'hajan2025', 'hajan2026', 'friboi12345', 'friboi2025',
  'friboi2026', 'mudar12345', 'mudar@12345', 'trocar12345', 'admin12345', 'administrador',
  'senhaforte1', 'senha@12345', 'brasil2025', 'brasil2026', 'brasil1234', 'minhasenha1',
  'minhasenha', 'iloveyou123', '1q2w3e4r5t', '1qaz2wsx3e',
]);

const CLASSES = [/[a-z]/, /[A-Z]/, /\d/, /[^a-zA-Z\d]/];

const tiposDeCaractere = (texto) => CLASSES.filter((classe) => classe.test(texto)).length;

export function problemaDaSenha(senha, usuario = '') {
  const texto = typeof senha === 'string' ? senha : '';
  if (texto.length < SENHA_MIN) return `a senha precisa ter pelo menos ${SENHA_MIN} caracteres`;
  if (texto.length > SENHA_MAX) return `a senha precisa ter no máximo ${SENHA_MAX} caracteres`;
  if (new Set(texto).size < DISTINTOS_MIN) {
    return `a senha precisa ter caracteres mais variados (pelo menos ${DISTINTOS_MIN} diferentes)`;
  }
  if (texto.length < LONGA_SEM_MISTURA && tiposDeCaractere(texto) < TIPOS_MIN) {
    return 'a senha precisa misturar tipos de caractere (letras, números ou símbolos) ou ter 16 caracteres ou mais';
  }
  const minuscula = texto.toLowerCase();
  if (COMUNS.has(minuscula)) return 'a senha precisa ser menos comum: escolha outra';
  const nome = String(usuario ?? '').toLowerCase();
  if (nome.length >= USUARIO_MIN_NA_SENHA && minuscula.includes(nome)) {
    return 'a senha precisa não conter o nome de usuário';
  }
  return null;
}
