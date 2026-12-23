import assert from 'node:assert/strict';
import { test } from 'node:test';

const apoio = await import('../server/anomalias/anomaliaDaEntregaApoio.js' as string);

const anexo = (id: string, seq: number, kind = 'arquivo') => ({ id, seq, name: `${id}.jpg`, kind });
const pedido = {
  id: 'p1',
  deliveries: [
    { seq: 1, attachments: [anexo('a', 1), anexo('r', 1, 'resumo')] },
    { seq: 2, attachments: [anexo('b', 2)] },
  ],
};

test('devolve só os anexos da entrega ligada à anomalia', () => {
  const r = apoio.arquivosDaAnomalia({ pedido_id: 'p1', entrega_seq: 1 }, () => pedido);
  assert.deepEqual(r.arquivos.map((x: { id: string }) => x.id), ['a', 'r']);
  assert.equal(r.pedidoId, 'p1');
  assert.equal(r.entregaSeq, 1);
});

test('anomalia sem entrega ligada ou com pedido que sumiu não tem arquivos', () => {
  assert.deepEqual(apoio.arquivosDaAnomalia({ pedido_id: '', entrega_seq: null }, () => pedido).arquivos, []);
  assert.deepEqual(apoio.arquivosDaAnomalia({ pedido_id: 'x', entrega_seq: 1 }, () => null).arquivos, []);
  assert.deepEqual(apoio.arquivosDaAnomalia({ pedido_id: 'p1', entrega_seq: 9 }, () => pedido).arquivos, []);
});

test('um aviso do sino por anomalia criada, e erro no aviso não interrompe', () => {
  const avisos: string[] = [];
  const criar = (aviso: { titulo: string }) => {
    avisos.push(aviso.titulo);
    if (avisos.length === 1) throw new Error('sino fora');
  };
  const criadas = [
    { id: 1, nf: '1001', cliente: 'C', etapa: 'aviso', ce: '' },
    { id: 2, nf: '1002', cliente: 'C', etapa: 'aviso', ce: '' },
  ];
  apoio.avisarCriadas(criadas, criar);
  assert.equal(avisos.length, 2);
  assert.match(avisos[1], /NF 1002/);
});

test('resumo curto para a resposta de salvar', () => {
  const r = apoio.resumoDaAnomaliaNf({
    criadas: [{ id: 5, nf: '1001', tipo: 'quebra_peso', cliente: 'x' }],
    reaproveitadas: [{ id: 6, nf: '1002', tipo: 'quebra_peso', cliente: 'x' }],
    motivos: ['NF 9 não está nas notas do Drive'],
  });
  assert.deepEqual(r, {
    criadas: [{ id: 5, nf: '1001', tipo: 'quebra_peso' }],
    reaproveitadas: [{ id: 6, nf: '1002', tipo: 'quebra_peso' }],
    motivos: ['NF 9 não está nas notas do Drive'],
  });
});

test('a ficha não recebe o caminho do arquivo no S:', () => {
  const comCaminho = { ...pedido, deliveries: [{ seq: 1, attachments: [{ ...anexo('a', 1), path: 'S:/x/y.jpg', bytes: 5, mime: 'image/jpeg', status: 'no_s', createdAt: 't' }] }] };
  const [item] = apoio.arquivosDaAnomalia({ pedido_id: 'p1', entrega_seq: 1 }, () => comCaminho).arquivos;
  assert.equal('path' in item, false);
  assert.equal(item.id, 'a');
});
