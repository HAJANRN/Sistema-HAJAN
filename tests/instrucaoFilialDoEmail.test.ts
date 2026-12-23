import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';

const m = await import('../server/cargas/instrucaoFilialDoEmail.js' as string);

const ASSUNTO = 'Re: Vendedor 1677169 - Pedido Hajan PÇS nº 2671 Embarque TCM 23/12/26';

test('lê o pedido no assunto e a instrução nas formas que a JBS escreve', () => {
  assert.deepEqual(m.pedidoDoAssunto(ASSUNTO), { numero: 2671, unidade: 'TCM', embarque: '2026-12-23' });
  assert.equal(m.pedidoDoAssunto('Pedido Hajan CXS nº 2671 Embarque TCM 23/12/26'), null);
  for (const texto of ['Segue instrução fechada: 203702', 'Instrução: 203702', 'instrucao fechada INSTR:203702']) {
    assert.equal(m.instrucaoDoTexto(`<p>Boa noite! ${texto}</p>`), '203702', texto);
  }
});

test('só vale o texto novo da resposta, não o e-mail citado', () => {
  assert.equal(m.instrucaoDoTexto('<div>Ok</div><div class="gmail_quote">Segue instrução fechada: 111111</div>'), '');
  assert.equal(m.instrucaoDoTexto('<div>Ok</div><div>De: JBS Instrução: 111111</div>'), '');
  assert.equal(m.instrucaoDoTexto('<div>Ok</div><p><b>De:</b>&nbsp;JBS</p><p>Instrução: 111111</p>'), '');
  assert.equal(m.instrucaoDoTexto('<p>Instruções de carregamento: entregar R$ 40,00</p>'), '');
});

const autenticado = 'Authentication-Results: mx.google.com; dmarc=pass header.from=friboi.com.br';
const email = (chave: string, corpo: string, extra: object = {}) => ({
  chave, assunto: ASSUNTO, de: 'JBS <alguem@friboi.com.br>', autenticacao: autenticado, recebidaEm: new Date('2026-12-22T19:07:00Z'), corpo, ...extra,
});

function montar(mensagens: ReturnType<typeof email>[], pedidos: { id: string; instrucao: string | null; embarque: string }[]) {
  const gravadas: [string, string][] = [];
  const avisos: { titulo: string; mensagem: string; chave: string }[] = [];
  const buscador = m.criarBuscadorDeInstrucoes({
    db: new DatabaseSync(':memory:'),
    abrirCaixa: async () => ({ buscarDesde: async () => mensagens, lerCorpo: async (x: { corpo: string }) => x.corpo, fechar: async () => {} }),
    pedidosDe: (numero: number, unidade: string) => (numero === 2671 && unidade === 'TCM' ? pedidos : []),
    definir: (id: string, instrucao: string) => {
      gravadas.push([id, instrucao]);
      pedidos.find((p) => p.id === id)!.instrucao = instrucao;
    },
    notificar: (aviso: { titulo: string; mensagem: string; chave: string }) => avisos.push(aviso),
  });
  return { buscador, gravadas, avisos };
}

test('cartão vazio é preenchido com a instrução mais nova, e avisa uma vez', async () => {
  const { buscador, gravadas, avisos } = montar(
    [
      email('b', 'Instrução: 203999', { recebidaEm: new Date('2026-12-23T09:00:00Z') }),
      email('a', 'Segue instrução fechada: 203702'),
    ],
    [{ id: 'p1', instrucao: null, embarque: '2026-12-23' }],
  );
  await buscador.rodarUmaVez();
  await buscador.rodarUmaVez();
  assert.deepEqual(gravadas, [['p1', '203999']]);
  assert.equal(avisos.length, 1);
  assert.match(avisos[0].titulo, /PÇS 2671 TCM/);
});

test('cartão com outro número não é trocado: só avisa', async () => {
  const { buscador, gravadas, avisos } = montar([email('a', 'Instrução: 214362')], [{ id: 'p1', instrucao: '214012', embarque: '2026-12-23' }]);
  await buscador.rodarUmaVez();
  assert.deepEqual(gravadas, []);
  assert.match(avisos[0].mensagem, /214362.*214012/s);
});

test('remetente de fora da JBS ou sem autenticação não vale', async () => {
  const { buscador, gravadas, avisos } = montar(
    [email('a', 'Instrução: 203702', { de: 'x@gmail.com' }), email('b', 'Instrução: 203702', { autenticacao: '' })],
    [{ id: 'p1', instrucao: null, embarque: '2026-12-23' }],
  );
  await buscador.rodarUmaVez();
  assert.deepEqual([gravadas, avisos], [[], []]);
});

test('pedido que ainda não existe no sistema é procurado de novo depois', async () => {
  const pedidos: { id: string; instrucao: string | null; embarque: string }[] = [];
  const { buscador, gravadas } = montar([email('a', 'Instrução: 203702')], pedidos);
  await buscador.rodarUmaVez();
  pedidos.push({ id: 'p1', instrucao: null, embarque: '2026-12-23' });
  await buscador.rodarUmaVez();
  assert.deepEqual(gravadas, [['p1', '203702']]);
});
