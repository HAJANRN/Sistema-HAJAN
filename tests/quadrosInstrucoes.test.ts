import assert from 'node:assert/strict';
import { test } from 'node:test';
import { aplicarRelidos, ordenarQuadros, pesoDaInstrucao, quadroAberto, relerQuadros } from '../src/emissor/quadros.ts';

const quadro = (instrucao: string, tipo: 'gerado' | 'provavel' | 'pendente' | null) => ({
  arquivo: `${instrucao}.pdf`,
  origem: { driveId: instrucao },
  montado: tipo ? { instrucao, instFilial: '1', status: { tipo, numeros: [] } } : null,
});

test('quadros com pedido vão para o fim; erro e pendente ficam em cima, na ordem em que entraram', () => {
  const lista = [quadro('a', 'gerado'), quadro('b', 'pendente'), quadro('c', null), quadro('d', 'provavel')];

  assert.deepEqual(ordenarQuadros(lista).map((q) => q.arquivo), ['b.pdf', 'c.pdf', 'd.pdf', 'a.pdf']);
});

test('com um só quadro ele abre sozinho; com vários começam fechados; a escolha do usuário vale', () => {
  assert.equal(quadroAberto(undefined, ['x']), 'x');
  assert.equal(quadroAberto(undefined, ['x', 'y']), null);
  assert.equal(quadroAberto('y', ['x', 'y']), 'y');
  assert.equal(quadroAberto(null, ['x']), null);
});

test('soma o peso das linhas da instrução', () => {
  assert.equal(pesoDaInstrucao({ linhas: [{ peso: 10.5 }, { peso: 20 }] }), 30.5);
});

test('reler troca a situação dos quadros e mantém o antigo quando a leitura falha', async () => {
  const lista = [quadro('a', 'pendente'), quadro('b', 'pendente'), quadro('c', null)];

  const relidos = await relerQuadros(lista, async (q) => {
    if (q.montado!.instrucao === 'b') throw new Error('sem resposta');
    return { ...q.montado!, status: { tipo: 'gerado' as const, numeros: ['3901'] } };
  });

  assert.deepEqual(relidos.quadros.map((q) => q.montado?.status.tipo ?? null), ['gerado', 'pendente', null]);
  assert.equal(relidos.falhas, 1);
});

test('a releitura não passa por cima de um quadro que foi reenviado enquanto ela corria', () => {
  const a = quadro('a', 'pendente');
  const b = quadro('b', 'pendente');
  const bReenviado = quadro('b', 'provavel');
  const novo = quadro('c', 'pendente');
  const relidos = [quadro('a', 'gerado'), quadro('b', 'gerado')];

  const resultado = aplicarRelidos([a, bReenviado, novo], [a, b], relidos);

  assert.deepEqual(resultado, [relidos[0], bReenviado, novo]);
});
