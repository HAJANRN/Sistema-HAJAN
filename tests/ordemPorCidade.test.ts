import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ordemDaCarga, ordenarPorDistancia, saidaDaCarga } from '../src/montagem/ordemPorCidade.ts';

const coords: Record<string, { lat: number; lon: number }> = {
  'A|ZZ': { lat: 0, lon: 0 },
  'B|ZZ': { lat: 0, lon: 1 },
  'C|ZZ': { lat: 0, lon: 2 },
};
const coordenadaDe = (cidade: string | null, uf: string | null) => coords[`${cidade}|${uf}`] ?? null;
const saida = { lat: 0, lon: 3 };
const parada = (chave: string, cidade: string | null, nome = chave) => ({ chave, nome, cidade, uf: cidade ? 'ZZ' : null });
const ehEscritorio = (nome: string) => /^(ESC\b|SEM DESTINO)/i.test(nome);
const semHistorico = () => null;

test('parte da saída e vai sempre para a cidade mais próxima', () => {
  const paradas = [parada('a1', 'A'), parada('c1', 'C'), parada('b1', 'B'), parada('a2', 'A')];
  const r = ordenarPorDistancia(paradas, saida, coordenadaDe, semHistorico, ehEscritorio);
  assert.deepEqual(r.paradas.map((p) => p.chave), ['c1', 'b1', 'a1', 'a2']);
  assert.deepEqual(r.semCoordenada, []);
});

test('dentro da cidade vale a posição do histórico; sem histórico no fim', () => {
  const posicoes: Record<string, number> = { a1: 0.8, a2: 0.2 };
  const paradas = [parada('a3', 'A'), parada('a1', 'A'), parada('a2', 'A')];
  const r = ordenarPorDistancia(paradas, saida, coordenadaDe, (p) => posicoes[p.chave] ?? null, ehEscritorio);
  assert.deepEqual(r.paradas.map((p) => p.chave), ['a2', 'a1', 'a3']);
});

test('cidade sem localização e escritório vão para o fim, nessa ordem', () => {
  const paradas = [
    parada('esc', 'A', 'ESC JBS Natal'),
    parada('x1', 'X'),
    parada('b1', 'B'),
    parada('sem', null),
    parada('x2', 'X'),
  ];
  const r = ordenarPorDistancia(paradas, saida, coordenadaDe, semHistorico, ehEscritorio);
  assert.deepEqual(r.paradas.map((p) => p.chave), ['b1', 'x1', 'sem', 'x2', 'esc']);
  assert.deepEqual(r.semCoordenada, ['X/ZZ', 'sem cidade']);
});

test('uma parada, lista vazia, e não mexe no array recebido', () => {
  assert.deepEqual(ordenarPorDistancia([], saida, coordenadaDe, semHistorico, ehEscritorio), { paradas: [], semCoordenada: [] });
  const paradas = [parada('a1', 'A'), parada('c1', 'C')];
  const copia = [...paradas];
  assert.deepEqual(ordenarPorDistancia([paradas[0]], saida, coordenadaDe, semHistorico, ehEscritorio).paradas, [paradas[0]]);
  ordenarPorDistancia(paradas, saida, coordenadaDe, semHistorico, ehEscritorio);
  assert.deepEqual(paradas, copia);
});

test('saída da carga: acha a unidade pela rota e explica o que falta', () => {
  const unidades = [
    { sigla: 'RED', nome: 'REDENÇÃO', cidade: 'Redenção', uf: 'PA' },
    { sigla: 'TCM', nome: 'TUCUMÃ', cidade: null, uf: null },
    { sigla: 'XYZ', nome: 'FICTICIA', cidade: 'Lugar Nenhum', uf: 'PA' },
  ];
  const busca = (cidade: string | null, uf: string | null) => (cidade === 'Redenção' && uf === 'PA' ? { lat: -8, lon: -50 } : null);
  assert.deepEqual(saidaDaCarga(' red ', unidades, busca), { ok: true, coordenada: { lat: -8, lon: -50 }, rotulo: 'RED – Redenção/PA' });
  assert.deepEqual(saidaDaCarga('', unidades, busca), { ok: false, motivo: 'Escolha a rota (unidade de saída) na etapa 1.' });
  assert.deepEqual(saidaDaCarga(null, unidades, busca), { ok: false, motivo: 'Escolha a rota (unidade de saída) na etapa 1.' });
  assert.deepEqual(saidaDaCarga('MTZ', unidades, busca), { ok: false, motivo: 'A unidade MTZ não está no cadastro de unidades.' });
  assert.deepEqual(saidaDaCarga('TCM', unidades, busca), { ok: false, motivo: 'Cadastre a cidade e a UF da unidade TCM.' });
  assert.deepEqual(saidaDaCarga('XYZ', unidades, busca), { ok: false, motivo: 'Cidade da unidade XYZ (Lugar Nenhum/PA) não achada na lista do IBGE.' });
});

test('ordem da carga: lê rota e paradas da própria carga e devolve o aviso pronto', () => {
  const unidades = [{ sigla: 'RED', nome: 'R', cidade: 'R', uf: 'ZZ' }, { sigla: 'TCM', nome: 'T', cidade: null, uf: null }];
  const busca = (cidade: string | null, uf: string | null) => (cidade === 'R' && uf === 'ZZ' ? saida : coordenadaDe(cidade, uf));
  const paradas = [parada('a1', 'A'), parada('x1', 'X'), parada('c1', 'C')];
  const ok = ordemDaCarga({ rota: 'red', paradas }, unidades, busca, semHistorico, ehEscritorio);
  assert.deepEqual(ok.paradas?.map((p) => p.chave), ['c1', 'a1', 'x1']);
  assert.equal(ok.aviso, 'Sem localização, ficaram no fim: X/ZZ.');
  const semCidade = ordemDaCarga({ rota: 'TCM', paradas }, unidades, busca, semHistorico, ehEscritorio);
  assert.deepEqual(semCidade, { paradas: null, aviso: 'Cadastre a cidade e a UF da unidade TCM.' });
  const tudoCerto = ordemDaCarga({ rota: 'RED', paradas: [parada('a1', 'A')] }, unidades, busca, semHistorico, ehEscritorio);
  assert.equal(tudoCerto.aviso, null);
});

test('unidade sem sigla no cadastro não quebra a busca da saída', () => {
  const unidades = [{ sigla: null as unknown as string, nome: 'SEM SIGLA', cidade: null, uf: null }, { sigla: 'RED', nome: 'R', cidade: 'R', uf: 'ZZ' }];
  assert.equal(saidaDaCarga('RED', unidades, () => saida).ok, true);
});
