import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import XLSX from 'xlsx';

const { prepararAbatimentos, painel } = await import('../server/abatimentos/abatimentos.js' as string);
const { lerFormulario, acatou, criarBuscadorDeAbatimentos } = await import('../server/abatimentos/abatimentosDoEmail.js' as string);

const formulario = () => {
  const linhas = [
    ['', 'PLANILHA PARA CONTROLE DEVOLUÇÕES PARCIAIS'],
    ['', 'RAZÃO SOCIAL', 'CÓDIGO CLIENTE', 'Nº DA NF P/ ABATIMENTO', 'VENCIMENTO', 'AR', 'CONTA', 'Nº BOLETO', 'Nº REF. DA NF DEVOLUÇÃO', 'AP', 'VALOR R$'],
    ['', 'MERCADO UM', 4053165, 232424, 46367, '0122792486-003', '', '', 20891, 123086023, 44.65],
    ['', 'MERCADO UM', 4053165, 232424, 46367, '0122792486-003', '', '', 21713, 123358057, 687.6],
    ['', '', '', '', '', '', '', '', '', '', 732.25],
  ];
  const livro = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(livro, XLSX.utils.aoa_to_sheet(linhas), 'Plan1');
  return XLSX.write(livro, { type: 'buffer', bookType: 'xlsx' }) as Buffer;
};
const assunto = 'Abatimento NF JBS 232424 Vcto 11/12/2026 (MERCADO UM – Solicitaçao 03/11/2026)';
const autenticado = (dominio: string) => `Authentication-Results: mx.google.com; dmarc=pass header.from=${dominio}`;
const mensagem = (chave: string, de: string, quando: string, extra: object = {}) => ({
  chave, de, assunto, recebidaEm: new Date(quando), uid: 1, anexos: [], autenticacao: autenticado(de.split('@')[1]), ...extra,
});

test('o formulário da JBS dá o boleto, as AP e os valores', () => {
  const lido = lerFormulario(formulario());
  assert.equal(lido.titulo, '0122792486-003');
  assert.equal(lido.vencimento, '2026-12-11');
  assert.deepEqual(lido.aps.map((a: { titulo: string; valor: number }) => [a.titulo, a.valor]), [['123086023', 4465], ['123358057', 68760]]);
});

test('só o texto novo da resposta conta como acatado', () => {
  assert.equal(acatou('<p>Bom dia!</p><p>Abatimento acatado, constará no boleto.</p>'), true);
  assert.equal(acatou('<p>Vou verificar.</p> De: equipe Abatimento acatado'), false);
  assert.equal(acatou('<p>Abatimento não acatado.</p>'), false);
});

test('registra o pedido feito fora, reserva a AP, não duplica e marca quando a JBS acata', async () => {
  const db = prepararAbatimentos(new DatabaseSync(':memory:'));
  db.exec('CREATE TABLE cad_clientes_lojas (codigo TEXT, cnpj TEXT)');
  db.prepare("INSERT INTO abat_linhas (tipo, dados) VALUES ('ap', ?)").run(
    JSON.stringify({ titulo: '123086023-1', grupo: 'G', grupoNome: 'GRUPO', saldo: 4465, assinada: true }),
  );
  const anexos = [{ parte: '2', nome: 'Formulário Abatimento MERCADO UM NF JBS 232424.xlsx', tamanho: 1000 }];
  const caixa = {
    buscarDesde: async () => [
      mensagem('a', 'hajan.rn@gmail.com', '2026-12-03T11:00:00Z', { anexos }),
      mensagem('b', 'hajan.rn@gmail.com', '2026-12-03T12:00:00Z', { anexos }),
      mensagem('c', 'alguem@jbs.com.br', '2026-12-03T15:00:00Z'),
      mensagem('d', 'estranho@gmail.com', '2026-12-04T10:00:00Z', { anexos }),
    ],
    baixarAnexo: async () => formulario(),
    lerCorpo: async () => 'Abatimento acatado',
    fechar: async () => {},
  };
  const buscador = criarBuscadorDeAbatimentos({ db, abrirCaixa: async () => caixa, remetentes: ['hajan.rn@gmail.com'] });
  await buscador.rodarUmaVez();
  await buscador.rodarUmaVez();

  const p = painel(db, '2026-12-01');
  assert.equal(p.pedidos.length, 1);
  assert.equal(p.pedidos[0].situacao, 'entrou');
  assert.equal(p.pedidos[0].foraDoSistema, true);
  assert.equal(p.pedidos[0].total, 73225);
  assert.equal(p.grupos[0].aps[0].livre, false);
});

test('a resposta grava a data mesmo com o pedido já marcado pela posição', async () => {
  const db = prepararAbatimentos(new DatabaseSync(':memory:'));
  db.exec('CREATE TABLE cad_clientes_lojas (codigo TEXT, cnpj TEXT)');
  const anexos = [{ parte: '2', nome: 'Formulário Abatimento MERCADO UM NF JBS 232424.xlsx', tamanho: 1000 }];
  const mensagens = [mensagem('a', 'hajan.rn@gmail.com', '2026-12-03T11:00:00Z', { anexos })];
  const caixa = {
    buscarDesde: async () => mensagens,
    baixarAnexo: async () => formulario(),
    lerCorpo: async () => 'Abatimento acatado',
    fechar: async () => {},
  };
  const buscador = criarBuscadorDeAbatimentos({ db, abrirCaixa: async () => caixa, remetentes: ['hajan.rn@gmail.com'] });
  await buscador.rodarUmaVez();
  db.prepare("UPDATE abat_pedidos SET dados = json_set(dados, '$.situacao', 'entrou')").run();
  mensagens.push(mensagem('c', 'alguem@jbs.com.br', '2026-12-04T15:00:00Z'));
  await buscador.rodarUmaVez();

  assert.equal(painel(db, '2026-12-01').pedidos[0].aceitoEm, '2026-12-04T15:00:00.000Z');
});
