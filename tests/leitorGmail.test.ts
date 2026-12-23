import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DatabaseSync } from 'node:sqlite';
import { casarResposta, criarLeitorGmail, inicioDaBusca } from '../server/email/leitorGmail.js';
import { listaDoAmbiente, milissegundosDoAmbiente } from '../server/config.js';
import { abertas, cancelarProrrogacao, marcarRespondida, prepararProrrogacoes, registrarProrrogacao } from '../server/faturamento/prorrogacoes.js';

const CONTA = 'logistica@example.com';
const SENHA = 'senha-de-app-inventada';
const base = { tipo: 'CHQ', numero: '9001', rota: 'ROTA TESTE', cliente: 'Cliente Teste', etapa: 'pedido', notas: ['1234'], assunto: 'Prorrogação teste' };
const criadaEm = new Date('2026-01-01T10:00:00Z');
const depois = new Date('2026-01-01T12:00:00Z');

const prorrogacao = (id: number, notas: string[], criada = criadaEm.toISOString()) => ({ id, notas, criadaEm: criada });
const mensagem = (extra = {}) => ({ chave: 'm1', de: 'Fulano <fulano@example.com>', assunto: 'Re: NF 1234 prorrogação', recebidaEm: depois, ...extra });

test('casa pelo número da nota no assunto, com Re: e outros textos', () => {
  const achadas = casarResposta(mensagem(), [prorrogacao(1, ['1234'])] as never, CONTA);
  assert.deepEqual(achadas.map((p) => p.id), [1]);
});

test('1234 não casa com NF 123456', () => {
  assert.deepEqual(casarResposta(mensagem({ assunto: 'NF 123456' }), [prorrogacao(1, ['1234'])] as never, CONTA), []);
});

test('mensagem da própria conta não casa', () => {
  assert.deepEqual(casarResposta(mensagem({ de: `Logística <${CONTA}>` }), [prorrogacao(1, ['1234'])] as never, CONTA), []);
});

test('mensagem anterior ao registro não casa', () => {
  assert.deepEqual(casarResposta(mensagem({ recebidaEm: new Date('2025-12-31T00:00:00Z') }), [prorrogacao(1, ['1234'])] as never, CONTA), []);
});

test('uma mensagem com duas notas casa as duas prorrogações', () => {
  const lista = [prorrogacao(1, ['1234']), prorrogacao(2, ['5678']), prorrogacao(3, ['9999'])];
  const achadas = casarResposta(mensagem({ assunto: 'NF 1234 e 5678' }), lista as never, CONTA);
  assert.deepEqual(achadas.map((p) => p.id), [1, 2]);
});

test('remetente em maiúsculas é igualado', () => {
  assert.deepEqual(casarResposta(mensagem({ de: CONTA.toUpperCase() }), [prorrogacao(1, ['1234'])] as never, CONTA), []);
});

function montar(opcoes: { mensagens?: unknown[]; falha?: Error; usuario?: string | null; agora?: Date } = {}) {
  const db = prepararProrrogacoes(new DatabaseSync(':memory:'));
  const avisos: { titulo: string; mensagem: string; chave: string }[] = [];
  const chamadas = { buscas: [] as Date[], fechadas: 0 };
  const abrirCaixa = async () => ({
    buscarDesde: async (data: Date) => {
      chamadas.buscas.push(data);
      if (opcoes.falha) throw opcoes.falha;
      return (opcoes.mensagens ?? []) as never;
    },
    fechar: async () => { chamadas.fechadas += 1; },
  });
  const notificar = (aviso: { titulo: string; mensagem: string; chave: string }) => {
    if (!avisos.some((a) => a.chave === aviso.chave)) avisos.push(aviso);
  };
  const usuario = opcoes.usuario === undefined ? CONTA : opcoes.usuario;
  const leitor = criarLeitorGmail({
    db, usuario: usuario ?? '', abrirCaixa: usuario ? abrirCaixa : undefined, notificar,
    agora: () => opcoes.agora ?? new Date('2026-01-01T13:00:00Z'), intervaloMs: 1000, senha: SENHA,
  });
  return { db, avisos, chamadas, leitor };
}

test('resposta casada marca respondida e cria um aviso', async () => {
  const { db, avisos, leitor } = montar({ mensagens: [mensagem()] });
  const registro = registrarProrrogacao(db, base, criadaEm);
  await leitor.rodarUmaVez();
  const [feita] = abertas(db);
  assert.equal(feita, undefined);
  const resposta = db.prepare('SELECT * FROM prorrogacoes WHERE id = ?').get(registro.id) as Record<string, string>;
  assert.equal(resposta.situacao, 'respondida');
  assert.equal(resposta.origem_resposta, 'email');
  assert.equal(avisos.length, 1);
  assert.equal(avisos[0].titulo, 'Pedido 9001 (charque): prorrogação respondida');
  assert.equal(avisos[0].chave, 'prorrogacao-resposta-m1');
  assert.equal(leitor.estado().ligado, true);
  assert.notEqual(leitor.estado().ultimaVerificacao, null);
});

test('duas prorrogações na mesma mensagem geram um aviso só', async () => {
  const { db, avisos, leitor } = montar({ mensagens: [mensagem({ assunto: 'NF 1234 e 5678' })] });
  registrarProrrogacao(db, base, criadaEm);
  registrarProrrogacao(db, { ...base, numero: '9002', notas: ['5678'] }, criadaEm);
  await leitor.rodarUmaVez();
  assert.equal(abertas(db).length, 0);
  assert.equal(avisos.length, 1);
});

test('a mesma mensagem em duas rodadas gera um aviso só', async () => {
  const { db, avisos, leitor } = montar({ mensagens: [mensagem()] });
  registrarProrrogacao(db, base, criadaEm);
  await leitor.rodarUmaVez();
  await leitor.rodarUmaVez();
  assert.equal(avisos.length, 1);
});

test('sem usuário configurado só roda os lembretes e estado().ligado é false', async () => {
  const { db, avisos, chamadas, leitor } = montar({ usuario: null, agora: new Date('2026-01-04T10:00:00Z') });
  registrarProrrogacao(db, base, criadaEm);
  await leitor.rodarUmaVez();
  assert.equal(leitor.estado().ligado, false);
  assert.equal(chamadas.buscas.length, 0);
  assert.equal(avisos.length, 1);
  assert.equal(avisos[0].titulo, 'Pedido 9001 (charque): prorrogação sem resposta');
});

test('falha de conexão guarda ultimoErro sem a senha e não relança; a caixa é fechada', async () => {
  const { db, chamadas, leitor } = montar({ falha: new Error(`login recusado para ${SENHA}`) });
  registrarProrrogacao(db, base, criadaEm);
  await leitor.rodarUmaVez();
  const { ultimoErro } = leitor.estado();
  assert.ok(ultimoErro?.includes('***'));
  assert.ok(!ultimoErro?.includes(SENHA));
  assert.equal(chamadas.fechadas, 1);
});

test('lembrete após 2 dias sai uma vez só', async () => {
  const { db, avisos, leitor } = montar({ agora: new Date('2026-01-04T10:00:00Z') });
  registrarProrrogacao(db, base, criadaEm);
  await leitor.rodarUmaVez();
  await leitor.rodarUmaVez();
  assert.equal(avisos.filter((a) => a.chave.startsWith('prorrogacao-atraso-')).length, 1);
});

test('prorrogação respondida à mão ou cancelada não é buscada', async () => {
  const { db, chamadas, leitor } = montar({ mensagens: [mensagem()] });
  const a = registrarProrrogacao(db, base, criadaEm);
  const b = registrarProrrogacao(db, { ...base, notas: ['5678'] }, criadaEm);
  marcarRespondida(db, a.id, { origem: 'manual' });
  cancelarProrrogacao(db, b.id);
  await leitor.rodarUmaVez();
  assert.equal(chamadas.buscas.length, 0);
});

test('primeira rodada só olha mensagens depois do registro mais antigo', async () => {
  const { db, chamadas, leitor } = montar();
  registrarProrrogacao(db, { ...base, notas: ['5678'] }, new Date('2026-01-01T11:00:00Z'));
  registrarProrrogacao(db, base, criadaEm);
  await leitor.rodarUmaVez();
  assert.equal(chamadas.buscas[0].toISOString(), new Date(criadaEm.getTime() - 86_400_000).toISOString());
});

test('notificar que falha uma vez não perde o aviso: nada fecha e a rodada seguinte avisa e marca', async () => {
  const db = prepararProrrogacoes(new DatabaseSync(':memory:'));
  registrarProrrogacao(db, base, criadaEm);
  const avisos: string[] = [];
  let falhar = true;
  const leitor = criarLeitorGmail({
    db, usuario: CONTA, intervaloMs: 1000, agora: () => new Date('2026-01-01T13:00:00Z'),
    abrirCaixa: async () => ({ buscarDesde: async () => [mensagem()] as never, fechar: async () => {} }),
    notificar: ({ chave }: { chave: string }) => {
      if (falhar) { falhar = false; throw new Error('database is locked'); }
      if (!avisos.includes(chave)) avisos.push(chave);
    },
  });
  await leitor.rodarUmaVez();
  assert.equal(abertas(db).length, 1);
  await leitor.rodarUmaVez();
  assert.equal(abertas(db).length, 0);
  assert.deepEqual(avisos, ['prorrogacao-resposta-m1']);
});

test('rodadas sobrepostas abrem uma conexão só', async () => {
  const db = prepararProrrogacoes(new DatabaseSync(':memory:'));
  registrarProrrogacao(db, base, criadaEm);
  let aberturas = 0;
  const leitor = criarLeitorGmail({
    db, usuario: CONTA, intervaloMs: 1000, notificar: () => {}, agora: () => new Date('2026-01-01T13:00:00Z'),
    abrirCaixa: async () => {
      aberturas += 1;
      await new Promise((r) => setTimeout(r, 20));
      return { buscarDesde: async () => [], fechar: async () => {} };
    },
  });
  await Promise.all([leitor.rodarUmaVez(), leitor.rodarUmaVez(), leitor.rodarUmaVez()]);
  assert.equal(aberturas, 1);
});

test('a busca começa um dia antes do registro mais antigo da janela e ignora data inválida', async () => {
  const agora = new Date('2026-06-01T12:00:00Z');
  const { db, chamadas, leitor } = montar({ agora });
  registrarProrrogacao(db, base, new Date('2026-05-10T12:00:00Z'));
  db.prepare("INSERT INTO prorrogacoes (tipo, numero, etapa, notas, criada_em) VALUES ('CHQ', '1', 'pedido', '[\"77\"]', 'lixo')").run();
  await leitor.rodarUmaVez();
  assert.equal(leitor.estado().ultimoErro, null);
  assert.equal(chamadas.buscas[0].toISOString(), '2026-05-09T12:00:00.000Z');
});

test('só registros mais velhos que a janela: a caixa nem é aberta', async () => {
  const agora = new Date('2026-06-01T12:00:00Z');
  const { db, chamadas, leitor } = montar({ agora });
  registrarProrrogacao(db, base, new Date('2026-03-03T12:00:00Z'));
  await leitor.rodarUmaVez();
  assert.equal(leitor.estado().ultimoErro, null);
  assert.equal(chamadas.buscas.length, 0);
});

test('erro de login mostra texto fixo; senha com espaços e erro longo são contidos', async () => {
  const login = montar({ falha: Object.assign(new Error('x'), { authenticationFailed: true, responseText: SENHA }) });
  registrarProrrogacao(login.db, base, criadaEm);
  await login.leitor.rodarUmaVez();
  assert.equal(login.leitor.estado().ultimoErro, 'Gmail recusou o usuário ou a senha de app');
  const db = prepararProrrogacoes(new DatabaseSync(':memory:'));
  registrarProrrogacao(db, base, criadaEm);
  const leitor = criarLeitorGmail({
    db, usuario: CONTA, senha: 'abcd efgh', intervaloMs: 1000, notificar: () => {}, agora: () => depois,
    abrirCaixa: async () => { throw new Error(`abcdefgh falhou ${'x'.repeat(500)}`); },
  });
  await leitor.rodarUmaVez();
  const texto = leitor.estado().ultimoErro ?? '';
  assert.ok(texto.length <= 300 && texto.startsWith('*** falhou'));
});

test('o intervalo do Gmail é preso entre 1 e 60 minutos', () => {
  const ler = (v?: string) => milissegundosDoAmbiente('X', 300000, 60000, 3600000, v === undefined ? {} : { X: v });
  assert.equal(ler(), 300000);
  assert.equal(ler('0'), 300000);
  assert.equal(ler('abc'), 300000);
  assert.equal(ler('5'), 60000);
  assert.equal(ler('99999999999999'), 3600000);
  assert.equal(ler('120000'), 120000);
});

test('rodada travada estoura o tempo, fecha a caixa e a próxima rodada funciona', async () => {
  const db = prepararProrrogacoes(new DatabaseSync(':memory:'));
  registrarProrrogacao(db, base, criadaEm);
  let fechadas = 0;
  let aberturas = 0;
  const leitor = criarLeitorGmail({
    db, usuario: CONTA, intervaloMs: 1000, notificar: () => {}, agora: () => depois, limiteDaRodadaMs: 50,
    abrirCaixa: async () => {
      aberturas += 1;
      if (aberturas === 1) return { buscarDesde: () => new Promise<never>(() => {}), fechar: async () => { fechadas += 1; } };
      return { buscarDesde: async () => [], fechar: async () => {} };
    },
  });
  await leitor.rodarUmaVez();
  assert.equal(leitor.estado().ultimoErro, 'leitor do Gmail excedeu o tempo');
  assert.equal(fechadas, 1);
  await leitor.rodarUmaVez();
  assert.equal(aberturas, 2);
  assert.equal(leitor.estado().ultimoErro, null);
});

test('com lista de remetentes só vale endereço igual ou domínio terminado em @entrada', () => {
  const lista = [prorrogacao(1, ['1234'])] as never;
  const remetentes = ['fornecedor.example.com', 'fulano@outro.example.org'];
  const de = (endereco: string) => casarResposta(mensagem({ de: `Fulano <${endereco}>` }), lista, CONTA, remetentes).length;
  assert.equal(de('alguem@fornecedor.example.com'), 1);
  assert.equal(de('fulano@outro.example.org'), 1);
  assert.equal(de('alguem@evil-fornecedor.example.com'), 0);
  assert.equal(de('alguem@sub.fornecedor.example.com'), 0);
  assert.equal(de('qualquer@example.net'), 0);
});

test('sem lista de remetentes (ou vazia) qualquer outra pessoa vale', () => {
  const lista = [prorrogacao(1, ['1234'])] as never;
  assert.equal(casarResposta(mensagem(), lista, CONTA).length, 1);
  assert.equal(casarResposta(mensagem(), lista, CONTA, []).length, 1);
});

test('listaDoAmbiente apara, põe em minúsculas e descarta vazios', () => {
  assert.deepEqual(listaDoAmbiente(' A@Example.com, ,Dominio.EXAMPLE.com,'), ['a@example.com', 'dominio.example.com']);
  assert.deepEqual(listaDoAmbiente(undefined), []);
});

test('inicioDaBusca ignora pendentes mais velhas que a janela e devolve null se não sobrar nenhuma', () => {
  const agora = new Date('2026-03-01T00:00:00Z');
  const velha = { criadaEm: '2025-12-01T00:00:00Z' };
  const recente = { criadaEm: '2026-02-20T00:00:00Z' };
  assert.equal(inicioDaBusca([velha, recente], agora)?.toISOString(), '2026-02-20T00:00:00.000Z');
  assert.equal(inicioDaBusca([velha], agora), null);
  assert.equal(inicioDaBusca([], agora), null);
});

test('baixa o corpo só dos e-mails que o cadastro pede e segue se o download falhar', async () => {
  const pedidos: string[] = [];
  const recebidas: { chave: string; corpoHtml?: string | null }[] = [];
  const mensagens = [1, 2, 3].map((n) => ({ chave: `m${n}`, de: 'a@friboi.com.br', assunto: `QUEBRA DE PESO ${n}`, recebidaEm: new Date(), uid: n }));
  const caixa = {
    buscarDesde: async () => mensagens,
    lerCorpo: async (m: { chave: string }) => {
      pedidos.push(m.chave);
      if (m.chave === 'm2') throw new Error('falhou');
      return '<table></table>';
    },
    fechar: async () => {},
  };
  const aoReceber = Object.assign(
    (m: { chave: string; corpoHtml?: string | null }) => {
      recebidas.push({ chave: m.chave, corpoHtml: m.corpoHtml });
      return null;
    },
    { querCorpo: (m: { chave: string }) => m.chave !== 'm3' },
  );
  const db = new DatabaseSync(':memory:');
  prepararProrrogacoes(db);
  const leitor = criarLeitorGmail({ db, usuario: 'u', abrirCaixa: async () => caixa, notificar: () => {}, intervaloMs: 1000, aoReceber });
  await leitor.rodarUmaVez();
  assert.deepEqual(pedidos, ['m1', 'm2']);
  assert.deepEqual(recebidas, [{ chave: 'm1', corpoHtml: '<table></table>' }, { chave: 'm2', corpoHtml: null }, { chave: 'm3', corpoHtml: undefined }]);
});
