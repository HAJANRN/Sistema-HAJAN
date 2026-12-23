import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { vigiarPasta } from '../server/base/vigia.js';

const esperar = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** Espera até a condição valer, sem depender de um tempo fixo de rodada. */
async function ate(condicao: () => boolean, limite = 3000) {
  const fim = Date.now() + limite;
  while (!condicao()) {
    if (Date.now() > fim) throw new Error('condição não atingida a tempo');
    await esperar(20);
  }
}

test('vigia ignora o estado inicial e avisa arquivo novo, alterado e apagado', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hajan-vigia-'));
  const existente = path.join(dir, 'Pedido HAJAN CXS 1.xlsx');
  fs.writeFileSync(existente, 'a');
  fs.writeFileSync(path.join(dir, 'outro.txt'), 'fora do filtro');

  const mudou: string[] = [];
  const sumiu: string[] = [];
  let rodadas = 0;
  const vigia = vigiarPasta(dir, {
    intervalo: 30,
    filtro: (nome: string) => {
      if (nome === 'Pedido HAJAN CXS 1.xlsx') rodadas += 1;
      return nome.endsWith('.xlsx');
    },
    aoMudar: (file: string) => mudou.push(path.basename(file)),
    aoSumir: (file: string) => sumiu.push(path.basename(file)),
  });
  try {
    await ate(() => rodadas >= 2);
    assert.deepEqual(mudou, [], 'o que já estava na pasta não é avisado');

    fs.writeFileSync(path.join(dir, 'Pedido HAJAN CXS 2.xlsx'), 'b');
    await ate(() => mudou.includes('Pedido HAJAN CXS 2.xlsx'));

    fs.writeFileSync(existente, 'conteúdo maior');
    await ate(() => mudou.includes('Pedido HAJAN CXS 1.xlsx'));

    fs.rmSync(existente);
    await ate(() => sumiu.includes('Pedido HAJAN CXS 1.xlsx'));

    assert.ok(!mudou.includes('outro.txt'), 'arquivo fora do filtro não é avisado');
  } finally {
    vigia.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('vigia não derruba nada quando a pasta some', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hajan-vigia-'));
  const vigia = vigiarPasta(dir, {
    intervalo: 20,
    filtro: () => true,
    aoMudar: () => {},
    aoSumir: () => {},
  });
  try {
    fs.rmSync(dir, { recursive: true, force: true });
    await esperar(100);
  } finally {
    vigia.close();
  }
});
