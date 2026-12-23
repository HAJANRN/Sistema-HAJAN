import assert from 'node:assert/strict';
import { test } from 'node:test';

// O modo é lido no import da config: precisa estar definido antes (um processo por arquivo).
process.env.FRIBOI_AUTH = 'firebase';
process.env.FRIBOI_TOKEN_VISITA = 'chave-de-teste-para-assinar-cookies';

const acesso = await import('../server/usuarios/acesso.js' as string);
const firebase = await import('../server/usuarios/firebaseAuth.js' as string);

const TOKEN = 'x'.repeat(40);

/** Requisição mínima com o cookie que o navegador mandaria. */
const requisicao = (cookie?: string) => ({
  headers: cookie ? { cookie } : {},
  socket: { remoteAddress: '127.0.0.1', localAddress: '127.0.0.1' },
});

/** "Set-Cookie: nome=valor; Path=…" vira "nome=valor", como o navegador devolve. */
const cookieDe = (setCookie: string) => setCookie.split(';')[0];

test('token com papel administracao entra como administração', async () => {
  firebase.definirVerificador(async () => ({ uid: 'u1', email: 'a@exemplo.test', papel: 'administracao' }));
  assert.deepEqual(await firebase.papelDoToken(TOKEN), {
    uid: 'u1',
    email: 'a@exemplo.test',
    papel: 'administracao',
  });
});

test('conta válida sem papel (ou com papel desconhecido) fica como operação', async () => {
  firebase.definirVerificador(async () => ({ uid: 'u2' }));
  assert.equal((await firebase.papelDoToken(TOKEN)).papel, 'operacao');
  firebase.definirVerificador(async () => ({ uid: 'u3', papel: 'dono' }));
  assert.equal((await firebase.papelDoToken(TOKEN)).papel, 'operacao');
});

test('token recusado pelo Firebase ou com formato absurdo não entra', async () => {
  let chamadas = 0;
  firebase.definirVerificador(async () => {
    chamadas += 1;
    throw new Error('token expirado');
  });
  assert.equal(await firebase.papelDoToken(TOKEN), null);
  assert.equal(chamadas, 1);

  for (const ruim of [undefined, '', 'curto', 123, 'y'.repeat(9000)]) {
    assert.equal(await firebase.papelDoToken(ruim), null);
  }
  assert.equal(chamadas, 1, 'formato inválido nem chega a consultar o Firebase');
});

test('no modo Firebase só o cookie __session de administração libera o sistema', () => {
  assert.equal(acesso.senhaDefinida(), true, 'acesso sempre configurado: as senhas ficam no Firebase');
  assert.equal(acesso.decidir(requisicao()), 'operacao');

  const sessao = acesso.headerCookieSessao('administracao');
  assert.match(sessao, /^__session=/);
  assert.match(sessao, /HttpOnly/);
  assert.equal(acesso.decidir(requisicao(cookieDe(sessao))), 'administracao');

  const sessaoComUid = acesso.headerCookieSessao('vendas', 'uid.firebase-123');
  assert.equal(acesso.decidir(requisicao(cookieDe(sessaoComUid))), 'vendas');
  assert.equal(acesso.identidadeFirebaseDaSessao(requisicao(cookieDe(sessaoComUid))), 'uid.firebase-123');

  const operacao = acesso.headerCookieSessao('operacao');
  assert.equal(acesso.decidir(requisicao(cookieDe(operacao))), 'operacao');
});

test('cookie adulterado ou o cookie antigo da senha não valem no modo Firebase', () => {
  const sessao = cookieDe(acesso.headerCookieSessao('operacao'));
  const adulterado = sessao.replace('__session=operacao', '__session=administracao');
  assert.notEqual(adulterado, sessao);
  assert.equal(acesso.decidir(requisicao(adulterado)), 'operacao');

  const antigo = cookieDe(acesso.headerCookieSessaoLocal('a'.repeat(43)));
  assert.match(antigo, /^expedicao_admin=/);
  assert.equal(acesso.decidir(requisicao(antigo)), 'operacao');
});

test('sair apaga o cookie __session', () => {
  assert.match(acesso.headerCookieSair(), /^__session=; .*Max-Age=0/);
});

test('no modo Firebase a sessão local nunca é lida: sessaoDaRequisicao devolve null', () => {
  let lidas = 0;
  acesso.definirArmazemDeSessoes(() => ({
    ler: () => {
      lidas += 1;
      return { id: 'a'.repeat(43), usuarioId: 1, trocarSenha: false };
    },
  }));
  const cookie = cookieDe(acesso.headerCookieSessaoLocal('a'.repeat(43)));
  assert.equal(acesso.sessaoDaRequisicao(requisicao(cookie)), null);
  assert.equal(lidas, 0);
});
