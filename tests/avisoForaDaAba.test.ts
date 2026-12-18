import assert from 'node:assert/strict';
import { test } from 'node:test';
import { avisarForaDaAba, type CorNotificacao } from '../src/notificacoes/foraDaAba.ts';

function falsa(permission: string) {
  const criadas: { titulo: string; opcoes: { body?: string; tag?: string }; onclick: null | (() => void); fechada: boolean }[] = [];
  class Falsa {
    static permission = permission;
    onclick: null | (() => void) = null;
    fechada = false;
    titulo: string;
    opcoes: { body?: string; tag?: string };
    constructor(titulo: string, opcoes: { body?: string; tag?: string }) {
      this.titulo = titulo;
      this.opcoes = opcoes;
      criadas.push(this);
    }
    close() {
      this.fechada = true;
    }
  }
  return { criadas, Classe: Falsa as unknown as CorNotificacao };
}
const aviso = { id: 7, titulo: 'Aviso', corpo: 'texto', abrir: () => {} };

test('só avisa fora da aba com permissão e com a pessoa fora do sistema', () => {
  const sim = falsa('granted');
  avisarForaDaAba(aviso, { fora: false, Notificacao: sim.Classe });
  assert.equal(sim.criadas.length, 0);
  avisarForaDaAba(aviso, { fora: true, Notificacao: sim.Classe });
  assert.deepEqual([sim.criadas[0].titulo, sim.criadas[0].opcoes.body, sim.criadas[0].opcoes.tag], ['Aviso', 'texto', 'hajan-7']);
  const nao = falsa('default');
  avisarForaDaAba(aviso, { fora: true, Notificacao: nao.Classe });
  assert.equal(nao.criadas.length, 0);
});

test('clicar na notificação abre o aviso e a fecha', () => {
  const sim = falsa('granted');
  let abriu = 0;
  avisarForaDaAba({ ...aviso, abrir: () => abriu++ }, { fora: true, Notificacao: sim.Classe });
  sim.criadas[0].onclick?.();
  assert.deepEqual([abriu, sim.criadas[0].fechada], [1, true]);
});
