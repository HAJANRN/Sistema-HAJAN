import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { describe, it } from 'node:test';
import { criarArmazemDeSessoes } from '../server/sessoes.js';

const OCIOSA = 2 * 3_600_000;
const TETO = 12 * 3_600_000;
const GRAVA = 60_000;
const DIA = 24 * 3_600_000;

const novo = () => {
  const db = new DatabaseSync(':memory:');
  const relogio = { agora: 10_000_000 };
  const armazem = criarArmazemDeSessoes(db, {
    agora: () => relogio.agora,
    ociosaMs: OCIOSA,
    tetoMs: TETO,
    gravaUsoACadaMs: GRAVA,
  });
  const ultimoUso = (id: string) =>
    (db.prepare('SELECT ultimo_uso FROM sessoes WHERE id = ?').get(id) as { ultimo_uso: number })
      .ultimo_uso;
  return { db, relogio, armazem, ultimoUso };
};

describe('armazém de sessões', () => {
  it('cria um id base64url de 43 caracteres e lê os dados', () => {
    const { armazem } = novo();
    const id = armazem.criar({ usuarioId: 7, trocarSenha: true });
    assert.match(id, /^[A-Za-z0-9_-]{43}$/);
    assert.deepEqual(armazem.ler(id), { id, usuarioId: 7, trocarSenha: true });
  });

  it('login mestre guarda usuário nulo', () => {
    const { armazem } = novo();
    const id = armazem.criar({ usuarioId: null, trocarSenha: false });
    assert.deepEqual(armazem.ler(id), { id, usuarioId: null, trocarSenha: false });
  });

  it('id inexistente devolve null', () => {
    const { armazem } = novo();
    assert.equal(armazem.ler('nao-existe'), null);
  });

  it('revogar invalida a sessão', () => {
    const { armazem } = novo();
    const id = armazem.criar({ usuarioId: 1, trocarSenha: false });
    armazem.revogar(id);
    assert.equal(armazem.ler(id), null);
  });

  it('no limite exato de inatividade ainda vale', () => {
    const { armazem, relogio } = novo();
    const id = armazem.criar({ usuarioId: 1, trocarSenha: false });
    relogio.agora += OCIOSA;
    assert.notEqual(armazem.ler(id), null);
  });

  it('um ms além da inatividade invalida', () => {
    const { armazem, relogio } = novo();
    const id = armazem.criar({ usuarioId: 1, trocarSenha: false });
    relogio.agora += OCIOSA + 1;
    assert.equal(armazem.ler(id), null);
  });

  it('o teto absoluto vale mesmo com uso contínuo', () => {
    const { armazem, relogio } = novo();
    const id = armazem.criar({ usuarioId: 1, trocarSenha: false });
    const criada = relogio.agora;
    while (relogio.agora < criada + TETO) {
      relogio.agora += 30 * 60_000;
      if (relogio.agora <= criada + TETO) assert.notEqual(armazem.ler(id), null);
    }
    relogio.agora = criada + TETO + 1;
    assert.equal(armazem.ler(id), null);
  });

  it('não regrava ultimo_uso dentro de 60 s e regrava depois', () => {
    const { armazem, relogio, ultimoUso } = novo();
    const id = armazem.criar({ usuarioId: 1, trocarSenha: false });
    const criada = relogio.agora;
    relogio.agora = criada + GRAVA - 1;
    armazem.ler(id);
    assert.equal(ultimoUso(id), criada);
    relogio.agora = criada + GRAVA;
    armazem.ler(id);
    assert.equal(ultimoUso(id), criada + GRAVA);
  });

  it('revogarDaConta preserva a sessão indicada e as de outras contas', () => {
    const { armazem } = novo();
    const a = armazem.criar({ usuarioId: 7, trocarSenha: false });
    const b = armazem.criar({ usuarioId: 7, trocarSenha: false });
    const c = armazem.criar({ usuarioId: 7, trocarSenha: false });
    const outra = armazem.criar({ usuarioId: 8, trocarSenha: false });
    assert.equal(armazem.revogarDaConta(7, b), 2);
    assert.equal(armazem.ler(a), null);
    assert.equal(armazem.ler(c), null);
    assert.notEqual(armazem.ler(b), null);
    assert.notEqual(armazem.ler(outra), null);
    assert.equal(armazem.revogarDaConta(7, b), 0);
  });

  it('revogarDaConta sem exceção revoga todas', () => {
    const { armazem } = novo();
    armazem.criar({ usuarioId: 7, trocarSenha: false });
    armazem.criar({ usuarioId: 7, trocarSenha: false });
    assert.equal(armazem.revogarDaConta(7), 2);
  });

  it('revogarMestre atinge só as sessões de usuário nulo', () => {
    const { armazem } = novo();
    const a = armazem.criar({ usuarioId: null, trocarSenha: false });
    const b = armazem.criar({ usuarioId: null, trocarSenha: false });
    const conta = armazem.criar({ usuarioId: 7, trocarSenha: false });
    assert.equal(armazem.revogarMestre(b), 1);
    assert.equal(armazem.ler(a), null);
    assert.notEqual(armazem.ler(b), null);
    assert.notEqual(armazem.ler(conta), null);
  });

  it('limparVencidas apaga linhas com mais de 7 dias, revogadas ou não', () => {
    const { armazem, relogio, db } = novo();
    const velha = armazem.criar({ usuarioId: 1, trocarSenha: false });
    const velhaRevogada = armazem.criar({ usuarioId: 1, trocarSenha: false });
    armazem.revogar(velhaRevogada);
    relogio.agora += 7 * DIA + 1;
    const nova = armazem.criar({ usuarioId: 1, trocarSenha: false });
    assert.equal(armazem.limparVencidas(), 2);
    const ids = db.prepare('SELECT id FROM sessoes').all().map((l) => l.id);
    assert.deepEqual(ids, [nova]);
    assert.ok(velha);
  });
});
