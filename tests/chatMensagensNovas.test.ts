import test from 'node:test';
import assert from 'node:assert/strict';
import { mensagensNovas } from '../src/notificacoes/mensagensNovas.ts';

const conversa = (id: number, hora: string, naoLidas = 1) => ({ id, naoLidas, ultimaMensagem: { criadaEm: `2026-12-22T${hora}:00.000Z` } });

test('a primeira carga só marca o que já existia', () => {
  assert.deepEqual(mensagensNovas(null, [conversa(1, '10:00')]).novas, []);
});

test('avisa mensagem mais recente e conversa que acabou de surgir', () => {
  const { vistas } = mensagensNovas(null, [conversa(1, '10:00')]);
  const { novas } = mensagensNovas(vistas, [conversa(1, '10:05', 2), conversa(2, '10:06')]);
  assert.deepEqual(novas.map((c) => c.id), [1, 2]);
});

test('não avisa mensagem minha, já lida, nem resposta atrasada do servidor', () => {
  let { vistas } = mensagensNovas(null, [conversa(1, '10:05')]);
  assert.deepEqual(mensagensNovas(vistas, [conversa(1, '10:06', 0)]).novas, []);
  ({ vistas } = mensagensNovas(vistas, [conversa(1, '10:00')]));
  assert.deepEqual(mensagensNovas(vistas, [conversa(1, '10:05')]).novas, []);
});
