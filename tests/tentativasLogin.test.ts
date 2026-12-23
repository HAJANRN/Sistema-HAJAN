import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { describe, it } from 'node:test';
import { bloqueado, registrarFalta, usarArmazemDeTentativas } from '../server/usuarios/acesso.js';
import { criarArmazemEmMemoria, criarArmazemNoBanco } from '../server/usuarios/tentativasLogin.js';

const JANELA = 15 * 60 * 1000;

const fabricas = {
  memoria: (opcoes) => criarArmazemEmMemoria(opcoes),
  banco: (opcoes) => criarArmazemNoBanco(new DatabaseSync(':memory:'), opcoes),
};

for (const [nome, criar] of Object.entries(fabricas)) {
  describe(`armazém ${nome}`, () => {
    const novo = () => {
      const relogio = { agora: 1_000_000 };
      return { relogio, armazem: criar({ janelaMs: JANELA, agora: () => relogio.agora }) };
    };

    it('conta as faltas registradas', () => {
      const { armazem } = novo();
      for (let i = 0; i < 5; i += 1) armazem.registrar('1.2.3.4|ana');
      assert.equal(armazem.faltas('1.2.3.4|ana'), 5);
    });

    it('zera depois da janela e recomeça em 1', () => {
      const { armazem, relogio } = novo();
      for (let i = 0; i < 5; i += 1) armazem.registrar('1.2.3.4|ana');
      relogio.agora += JANELA + 1;
      assert.equal(armazem.faltas('1.2.3.4|ana'), 0);
      armazem.registrar('1.2.3.4|ana');
      assert.equal(armazem.faltas('1.2.3.4|ana'), 1);
    });

    it('limpar zera a chave', () => {
      const { armazem } = novo();
      armazem.registrar('x');
      armazem.limpar('x');
      assert.equal(armazem.faltas('x'), 0);
    });

    it('não mistura chaves diferentes', () => {
      const { armazem } = novo();
      armazem.registrar('1.2.3.4|ana');
      armazem.registrar('1.2.3.4|ana');
      armazem.registrar('1.2.3.4|beto');
      assert.equal(armazem.faltas('1.2.3.4|ana'), 2);
      assert.equal(armazem.faltas('1.2.3.4|beto'), 1);
    });
  });
}

describe('armazém no banco', () => {
  it('sobrevive a fechar e reabrir o banco', () => {
    const pasta = mkdtempSync(path.join(tmpdir(), 'hajan-tentativas-'));
    const arquivo = path.join(pasta, 'tentativas.db');
    try {
      const primeiro = new DatabaseSync(arquivo);
      const antes = criarArmazemNoBanco(primeiro);
      for (let i = 0; i < 5; i += 1) antes.registrar('1.2.3.4|ana');
      primeiro.close();

      const segundo = new DatabaseSync(arquivo);
      try {
        assert.equal(criarArmazemNoBanco(segundo).faltas('1.2.3.4|ana'), 5);
      } finally {
        segundo.close();
      }
    } finally {
      rmSync(pasta, { recursive: true, force: true });
    }
  });

  it('poda linhas vencidas ao registrar e aceita chaves com caracteres estranhos', () => {
    const db = new DatabaseSync(':memory:');
    const relogio = { agora: 1_000 };
    const armazem = criarArmazemNoBanco(db, { janelaMs: JANELA, agora: () => relogio.agora });
    armazem.registrar("a|b'; DROP TABLE tentativas_login;--");
    relogio.agora += JANELA + 1;
    armazem.registrar('outra');
    const { total } = db.prepare('SELECT COUNT(*) AS total FROM tentativas_login').get();
    assert.equal(total, 1);
  });
});

describe('integração com acesso.js', () => {
  it('armazém persistente que falha não quebra o login e a reserva em memória bloqueia', () => {
    const originalErro = console.error;
    const erros = [];
    console.error = (...args) => erros.push(args.join(' '));
    try {
      usarArmazemDeTentativas({
        faltas() {
          throw new Error('banco fora do ar');
        },
        registrar() {
          throw new Error('banco fora do ar');
        },
        limpar() {
          throw new Error('banco fora do ar');
        },
      });
      assert.doesNotThrow(() => registrarFalta('x-falha'));
      assert.equal(bloqueado('x-falha', 2), false);
      registrarFalta('x-falha');
      assert.equal(bloqueado('x-falha', 2), true);
      assert.ok(erros.length > 0);
      assert.ok(!erros.join(' ').includes('x-falha'));
    } finally {
      console.error = originalErro;
    }
  });

  it('lê o que já estava gravado no armazém persistente (depois de reinício)', () => {
    const db = new DatabaseSync(':memory:');
    const persistente = criarArmazemNoBanco(db);
    persistente.registrar('1.2.3.4|carla');
    persistente.registrar('1.2.3.4|carla');
    usarArmazemDeTentativas(persistente);
    assert.equal(bloqueado('1.2.3.4|carla', 2), true);
    assert.equal(bloqueado('1.2.3.4|outra', 2), false);
  });
});
