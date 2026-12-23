import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { montarCe } from '../src/anomalias/ce.ts';

const a = await import('../server/anomalias/anomalias.js' as string);
const drive = await import('../server/faturamento/driveNotas.js' as string);
const { okDaJbs, ehAprovacao } = await import('../server/anomalias/emailsAnomalia.js' as string);
const { inicioDoTexto } = await import('../server/email/quadroDoEmail.js' as string);
const { avisarSemOk } = await import('../server/notificacoes/avisoSemOk.js' as string);
const { criarAoReceber } = await import('../server/notificacoes/avisoAnomalias.js' as string);

const AUTENTICADA = 'Authentication-Results: mx.google.com; dkim=pass header.i=@friboi.com.br; dmarc=pass header.from=friboi.com.br';
const CONTA = 'hajan.rn.equipe@gmail.com';
const jbs = (assunto: string, recebidaEm: Date, de = 'Paulo <a@friboi.com.br>', autenticacao = AUTENTICADA) => ({ chave: `m-${assunto}`, de, assunto, recebidaEm, autenticacao });

function banco() {
  const db = new DatabaseSync(':memory:');
  drive.prepararTabelas(db);
  a.prepararAnomalias(db);
  db.prepare('INSERT INTO notas_drive (chave, numero, destinatario, atualizado_em) VALUES (?, ?, ?, ?)').run('CH1', '321295', 'AGIL', 'x');
  return db;
}
const criar = (db: DatabaseSync) => a.criarAnomalia({ tipo: 'quebra_peso', chave_nf: 'CH1' }, db);
const depoisDe = (db: DatabaseSync, horas = 1) => new Date(new Date(a.listarAnomalias({}, db)[0].criado_em).getTime() + horas * 3_600_000);

test('prazo padrão da etapa Aviso é de 44 horas', () => {
  assert.equal(a.lerPrazos(banco()).aviso, 44);
});

test('okDaJbs: e-mail autenticado da JBS que cita a NF, sem confundir CE e RA com nota', () => {
  assert.deepEqual(okDaJbs(jbs('RES: QUEBRA DE PESO 321294/321295', new Date()), CONTA).nfs, ['321294', '321295']);
  assert.deepEqual(okDaJbs(jbs('RES: CE nº 1111/26 NF JBS 76454 RA: 3471112', new Date()), CONTA).nfs, ['76454']);
  assert.equal(okDaJbs(jbs('RES: QUEBRA 321295', new Date(), 'x@golpe.com'), CONTA), null);
  assert.equal(okDaJbs(jbs('RES: QUEBRA 321295', new Date(), 'a@friboi.com.br', ''), CONTA), null);
  assert.equal(okDaJbs(jbs('bom dia', new Date()), CONTA), null);
  // e-mail novo (sem RE/RES) não é resposta, logo não é ok
  assert.equal(okDaJbs(jbs('QUEBRA DE PESO TUCUMA 76618', new Date()), CONTA), null);
  assert.deepEqual(okDaJbs(jbs('Re: QUEBRA DE PESO TUCUMA 76618 RQE4C92', new Date()), CONTA).nfs, ['76618']);
  assert.equal(okDaJbs(jbs('RES: QUEBRA 321295', new Date(), CONTA), CONTA), null);
});

test('ehAprovacao: "ok" e parecidos no começo da resposta; cobrança e ressalva não', () => {
  for (const t of ['ok', 'Ok, obrigado', 'Olá, ok', 'Prezados, de acordo', 'autorizado', 'Pode seguir com a CE']) assert.equal(ehAprovacao(t), true, t);
  for (const t of ['Algum retorno?', 'ok mas precisamos rever o peso', 'não ok', 'Bom dia, segue o pedido', '', 'okay do cliente mudou']) assert.equal(ehAprovacao(t), false, t);
});

test('inicioDoTexto: texto visível do começo do e-mail, sem tags nem script', () => {
  assert.equal(inicioDoTexto('<style>p{}</style><div>ok</div><br><b>Hélcio</b>'), 'ok Hélcio');
  assert.equal(inicioDoTexto('<script>x</script>&nbsp;Olá,&nbsp;<i>ok</i>'), 'Olá, ok');
  assert.equal(inicioDoTexto(undefined), '');
  assert.ok(inicioDoTexto('a'.repeat(5000)).length <= 300);
});

test('registrarOkDaJbs marca o ok pela data do e-mail, mesmo anterior à criação da anomalia, e uma vez só', () => {
  const db = banco();
  const anomalia = criar(db);
  const antes = new Date(new Date(anomalia.criado_em).getTime() - 3_600_000);
  const marcadas = a.registrarOkDaJbs({ nfs: ['321295'], em: antes }, db);
  assert.equal(marcadas.length, 1);
  assert.equal(marcadas[0].ok_jbs_em, antes.toISOString());
  assert.deepEqual(a.registrarOkDaJbs({ nfs: ['321295'], em: depoisDe(db, 2) }, db), []);
  assert.equal(a.listarAnomalias({}, db)[0].etapa, 'aviso');
});

test('registrarOkDaJbs ignora anomalia que já saiu da etapa Aviso', () => {
  const db = banco();
  const anomalia = criar(db);
  a.avancarEtapa(anomalia.id, db);
  assert.deepEqual(a.registrarOkDaJbs({ nfs: ['321295'], em: depoisDe(db) }, db), []);
});

test('ok_jbs_em é editável (marcar e desfazer à mão) e rejeita data inválida', () => {
  const db = banco();
  const anomalia = criar(db);
  assert.ok(a.atualizarAnomalia(anomalia.id, { ok_jbs_em: '2026-12-17T10:00:00Z' }, db).ok_jbs_em.startsWith('2026-12-17'));
  assert.equal(a.atualizarAnomalia(anomalia.id, { ok_jbs_em: '' }, db).ok_jbs_em, '');
  assert.throws(() => a.atualizarAnomalia(anomalia.id, { ok_jbs_em: 'ontem' }, db));
});

const agora = new Date('2026-12-17T12:00:00Z');
const dadosSemOk = (horasAtras: number, extra = {}) => ({ id: 7, nf: '321295', cliente: 'AGIL', etapa: 'aviso', ok_jbs_em: '', criado_em: new Date(agora.getTime() - horasAtras * 3_600_000).toISOString(), ...extra });

test('avisarSemOk avisa uma vez quando passa do prazo sem ok, com as quatro equipes', () => {
  const enviados: { chave: string; dados: { titulo: string; equipes: string[]; rota: string } }[] = [];
  const criarUmaVez = (chave: string, dados: { titulo: string; equipes: string[]; rota: string }) => enviados.push({ chave, dados });
  avisarSemOk({ anomalias: [dadosSemOk(43)], prazoHoras: 44, agora, criarUmaVez });
  assert.equal(enviados.length, 0);
  avisarSemOk({ anomalias: [dadosSemOk(45)], prazoHoras: 44, agora, criarUmaVez });
  assert.equal(enviados.length, 1);
  assert.equal(enviados[0].chave, 'anomalia-sem-ok-7');
  assert.match(enviados[0].dados.titulo, /NF 321295/);
  assert.deepEqual([...enviados[0].dados.equipes].sort(), ['administracao', 'logistica', 'ti', 'vendas']);
  assert.equal(enviados[0].dados.rota, 'anomalias');
});

test('avisarSemOk não avisa com ok recebido, fora da etapa Aviso, sem prazo ou anomalia muito antiga', () => {
  const enviados: unknown[] = [];
  const criarUmaVez = (...args: unknown[]) => enviados.push(args);
  avisarSemOk({ anomalias: [dadosSemOk(50, { ok_jbs_em: '2026-12-16T00:00:00Z' }), dadosSemOk(50, { etapa: 'ce_enviada' }), dadosSemOk(24 * 30)], prazoHoras: 44, agora, criarUmaVez });
  avisarSemOk({ anomalias: [dadosSemOk(50)], prazoHoras: null, agora, criarUmaVez });
  assert.equal(enviados.length, 0);
});

const HTML_OK = '<div>ok</div><p>Helcio</p><div>De: Luciano Pereira</div>';

function receptor(db: DatabaseSync) {
  const marcadas: unknown[] = [];
  const aoReceber = criarAoReceber({
    propriaConta: CONTA,
    listarAnomalias: () => a.listarAnomalias({}, db),
    registrar: () => [],
    registrarOk: (d: { nfs: string[]; em: Date }) => {
      const m = a.registrarOkDaJbs(d, db);
      marcadas.push(...m);
      return m;
    },
  });
  return { aoReceber, marcadas };
}

test('resposta "ok" da JBS no mesmo e-mail marca o ok e avisa; sem autenticação ou sem o texto de ok, não', () => {
  const db = banco();
  const anomalia = criar(db);
  const { aoReceber, marcadas } = receptor(db);
  const resposta = (extra = {}) => ({ ...jbs('RES: QUEBRA DE PESO TUCUMA 321295 RQE4C92', new Date()), ...extra });
  const titulosDe = (r: unknown) => ([] as { titulo: string }[]).concat((r ?? []) as { titulo: string }[]).map((x) => x.titulo);
  const semOk = [resposta({ autenticacao: '', corpoHtml: HTML_OK }), resposta({ corpoHtml: '<div>Algum retorno?</div>' }), resposta()]; // o último: corpo não veio
  for (const m of semOk) assert.ok(!titulosDe(aoReceber(m)).some((t) => /Ok da JBS/.test(t)));
  assert.equal(marcadas.length, 0);
  const aviso = aoReceber(resposta({ corpoHtml: HTML_OK }));
  assert.equal(marcadas.length, 1);
  const lista = ([] as { titulo: string; chave: string }[]).concat(aviso);
  assert.ok(lista.some((x) => /Ok da JBS recebido: NF 321295/.test(x.titulo) && x.chave === `anomalia-ok-jbs-${anomalia.id}`));
});

test('querCorpo também vale para resposta da JBS a uma anomalia ainda sem ok', () => {
  const db = banco();
  const anomalia = criar(db);
  // já tem os dados do quadro: o único motivo para baixar o corpo é conferir se a resposta é um ok
  a.atualizarAnomalia(anomalia.id, { peso_faltante: 1, itens_ce: [{ produto: 'X', faturado_kg: 10, quebra_kg: 1, preco: null }] }, db);
  const { aoReceber } = receptor(db);
  const resposta = jbs('RES: QUEBRA DE PESO TUCUMA 321295 RQE4C92', new Date());
  assert.equal(aoReceber.querCorpo(resposta), true);
  assert.equal(aoReceber.querCorpo(jbs('QUEBRA DE PESO TUCUMA 321295', new Date())), false); // não é resposta
  a.registrarOkDaJbs({ nfs: ['321295'], em: new Date() }, db);
  assert.equal(aoReceber.querCorpo(resposta), false);
});

const base = { nf: '321295', cliente: 'AGIL', ce: '1111/26', itens_ce: [] };
test('CE montada sem ok da JBS leva a observação; com ok, não', () => {
  const quando = new Date('2026-12-17T15:30:00Z');
  assert.match(montarCe(base, quando).corpo, /Observação: o ok da JBS não chegou até 17\/12\/2026 12:30\./);
  assert.doesNotMatch(montarCe({ ...base, ok_jbs_em: '2026-12-16T10:00:00Z' }, quando).corpo, /ok da JBS não chegou/);
});
