import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import {
  abrirConversa,
  enviarMensagem,
  listarConversas,
  listarMensagens,
  marcarMensagensLidas,
  prepararChat,
} from '../server/base/chat.js';

const db = () => prepararChat(new DatabaseSync(':memory:'));
const ana = { id: 'u:1', nome: 'Ana', papel: 'vendas' };
const bruno = { id: 'u:2', nome: 'Bruno', papel: 'logistica' };

test('mantém uma conversa direta única e atualiza não lidas e recibo de leitura', () => {
  const banco = db();
  const conversa = abrirConversa(banco, ana, bruno);
  const conversaInvertida = abrirConversa(banco, bruno, ana);
  assert.equal(conversaInvertida.id, conversa.id);

  enviarMensagem(banco, { conversaId: conversa.id, pessoa: ana, texto: 'Carga pronta' });
  assert.equal(listarConversas(banco, bruno.id)[0].naoLidas, 1);
  assert.equal(listarConversas(banco, ana.id)[0].naoLidas, 0);

  assert.equal(marcarMensagensLidas(banco, conversa.id, bruno.id), 1);
  assert.ok(listarMensagens(banco, conversa.id, ana.id)[0].lidaEm);
  assert.equal(listarConversas(banco, bruno.id)[0].naoLidas, 0);
  assert.equal(marcarMensagensLidas(banco, conversa.id, bruno.id), 0);
});

test('pesquisa permanece limitada à conversa e preserva a ordem das mensagens', () => {
  const banco = db();
  const primeira = abrirConversa(banco, ana, bruno);
  const outra = abrirConversa(banco, ana, { id: 'u:3', nome: 'Caio', papel: 'ti' });
  enviarMensagem(banco, { conversaId: primeira.id, pessoa: ana, texto: 'Pedido 2654' });
  enviarMensagem(banco, { conversaId: primeira.id, pessoa: bruno, texto: 'Vou conferir' });
  enviarMensagem(banco, { conversaId: outra.id, pessoa: ana, texto: 'Pedido 2654 confidencial' });

  assert.deepEqual(listarMensagens(banco, primeira.id, ana.id, '2654').map((mensagem) => mensagem.texto), ['Pedido 2654']);
  assert.deepEqual(listarMensagens(banco, primeira.id, ana.id).map((mensagem) => mensagem.texto), ['Pedido 2654', 'Vou conferir']);
});

test('não permite ler nem enviar em conversas de terceiros ou mensagens vazias', () => {
  const banco = db();
  const conversa = abrirConversa(banco, ana, bruno);
  assert.throws(() => listarMensagens(banco, conversa.id, 'u:3'), /conversa não encontrada/);
  assert.throws(
    () => enviarMensagem(banco, { conversaId: conversa.id, pessoa: { id: 'u:3', nome: 'Caio' }, texto: 'oi' }),
    /conversa não encontrada/,
  );
  assert.throws(() => enviarMensagem(banco, { conversaId: conversa.id, pessoa: ana, texto: '  ' }), /escreva/);
  assert.throws(() => enviarMensagem(banco, { conversaId: conversa.id, pessoa: ana, texto: 'a'.repeat(4001) }), /4000/);
});
