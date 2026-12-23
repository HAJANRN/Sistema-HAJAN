import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';

const { pesoPadraoDaPeca, aplicarPesosPadrao, aplicarPesosNasMontagens } = await import('../server/montagem/pesoPecas.js' as string);

test('montagens salvas: peça ganha o peso padrão e o kg da loja é recalculado; kg e loja sem produto não mudam', () => {
  const db = new DatabaseSync(':memory:');
  db.exec('CREATE TABLE pcs_montagens (id INTEGER PRIMARY KEY, paradas TEXT, atualizado_em TEXT)');
  const paradas = [
    {
      nome: 'LOJA FICTICIA UM',
      kg: 351.5,
      origem_kg: 'produtos',
      produtos: [
        { codigo: 'T1', descricao: 'Traseiro Boi Casado', qtd: 4, unidade: 'pç', peso: 70.5, preco: 20 },
        { codigo: 'T2', descricao: 'Traseiro Boi', qtd: 69.5, unidade: 'kg', peso: 1, preco: 20 },
      ],
    },
    { nome: 'LOJA FICTICIA DOIS', kg: 800, origem_kg: 'media', produtos: [] },
  ];
  db.prepare('INSERT INTO pcs_montagens VALUES (1, ?, ?)').run(JSON.stringify(paradas), '2026-12-01T10:00:00');
  db.prepare('INSERT INTO pcs_montagens VALUES (2, ?, ?)').run(JSON.stringify([paradas[1]]), '2026-12-01T10:00:00');
  assert.equal(aplicarPesosNasMontagens(db), 1);
  const salva = JSON.parse(db.prepare('SELECT paradas FROM pcs_montagens WHERE id = 1').get().paradas);
  assert.equal(salva[0].produtos[0].peso, 70);
  assert.equal(salva[0].produtos[1].peso, 1);
  assert.equal(salva[0].kg, 349.5); // 4 × 70 + 69,5
  assert.deepEqual(salva[1], paradas[1]);
  assert.equal(aplicarPesosNasMontagens(db), 0);
  assert.equal(aplicarPesosNasMontagens(new DatabaseSync(':memory:')), 0); // sem a tabela
});

test('peso padrão por peça: traseiro boi 70, dianteiro boi 60, ponta de agulha 15, traseiro vaca 50', () => {
  assert.equal(pesoPadraoDaPeca('Traseiro Boi Capão Casado', 'pç'), 70);
  assert.equal(pesoPadraoDaPeca('Dianteiro Boi c/ Cupim Casado', 'pç'), 60);
  assert.equal(pesoPadraoDaPeca('Dianteiro Boi Pesado s/ Cupim', 'PÇ'), 60);
  assert.equal(pesoPadraoDaPeca('P. Agulha Boi S/ Fralda', 'pç'), 15);
  assert.equal(pesoPadraoDaPeca('P.Agulha Vaca Casada', 'pç'), 15);
  assert.equal(pesoPadraoDaPeca('Ponta de Agulha Boi', 'pç'), 15);
  assert.equal(pesoPadraoDaPeca('Pa Boi', 'pç'), 15);
  assert.equal(pesoPadraoDaPeca('Traseiro Vaca Resfriado (s Fralda s Bife do Vazio)', 'pç'), 50);
});

test('peso padrão não mexe em kg, caixa nem em produto fora das regras', () => {
  assert.equal(pesoPadraoDaPeca('Traseiro Boi', 'kg'), null);
  assert.equal(pesoPadraoDaPeca('Jerked Beef Friboi P Agulha 6x5 kg', 'cx'), null);
  assert.equal(pesoPadraoDaPeca('Dianteiro Vaca c/ Cupim Casada', 'pç'), null);
  assert.equal(pesoPadraoDaPeca('Costela Traseiro Minga', 'pç'), null);
  assert.equal(pesoPadraoDaPeca('Pacote Teste', 'pç'), null);
});

test('aplicarPesosPadrao corrige o cadastro e conta só o que mudou', () => {
  const db = new DatabaseSync(':memory:');
  db.exec('CREATE TABLE emissor_produtos (codigo TEXT, descricao TEXT, unidade TEXT, peso REAL, categoria TEXT)');
  const ins = db.prepare('INSERT INTO emissor_produtos VALUES (?, ?, ?, ?, ?)');
  ins.run('T1', 'Traseiro Boi Casado', 'pç', 70.5, 'PÇS');
  ins.run('T2', 'Traseiro Boi', 'kg', 1, 'PÇS');
  ins.run('T3', 'Traseiro Vaca', 'pç', 50, 'PÇS');
  ins.run('T4', 'Dianteiro Vaca Casada', 'pç', 45, 'PÇS');
  assert.equal(aplicarPesosPadrao(db), 1);
  const pesos = Object.fromEntries(db.prepare('SELECT codigo, peso FROM emissor_produtos').all().map((l) => [l.codigo, l.peso]));
  assert.deepEqual(pesos, { T1: 70, T2: 1, T3: 50, T4: 45 });
  assert.equal(aplicarPesosPadrao(db), 0);
  assert.equal(aplicarPesosPadrao(new DatabaseSync(':memory:')), 0); // sem a tabela: nada, sem erro
});
