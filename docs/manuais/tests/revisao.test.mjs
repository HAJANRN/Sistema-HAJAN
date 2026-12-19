import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import { iniciarDemo } from '../demo.mjs';
import { popularDemo } from '../dados.mjs';

const capitulo = (nome) => fs.readFileSync(new URL(`../capitulos/${nome}.html`, import.meta.url), 'utf8');

test('cargas ensina o agendamento como o sistema faz: a data digitada salva sozinha', () => {
  const texto = capitulo('cargas');
  assert.doesNotMatch(texto, /escolha a data e clique/i);
  assert.match(texto, /fica salva sozinha/);
  assert.match(texto, /no dia da entrega, clique em <b>Já agendado<\/b>/);
});

test('vendas diz quem cadastra em cada equipe e ensina a gerar o PI', () => {
  const texto = capitulo('vendas');
  assert.match(texto, /Administração: preencha a janela/);
  assert.match(texto, /Baixar PI/);
});

test('caixaria avisa o que "Só carregar entregas" troca e quando os botões ficam escondidos', () => {
  const texto = capitulo('caixaria');
  assert.match(texto, /mantém o número, o A\/C e o local/);
  assert.match(texto, /Gerar mesmo assim/);
});

test('a demonstração tem estoque: a foto de Vendas não é de lista vazia', async () => {
  const demo = await iniciarDemo();
  try {
    await popularDemo(demo);
    const cookie = await demo.entrar('logistica');
    const estoque = await (await fetch(`${demo.url}/api/estoque`, { headers: { cookie } })).json();
    assert.ok(estoque.itens?.length >= 2, JSON.stringify(estoque));
  } finally {
    await demo.parar();
  }
});

test('cargas manda preencher o motivo quando a entrega é recusada', () => {
  const texto = capitulo('cargas');
  assert.match(texto, /Motivo da anomalia<\/b>: escolha o motivo/);
  assert.doesNotMatch(texto, /se o sistema pedir/);
});
