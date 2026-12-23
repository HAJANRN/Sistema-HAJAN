import assert from 'node:assert/strict';
import { test } from 'node:test';
import { classificarEmail } from '../server/anomalias/emailsAnomalia.js';
import { avisoDaAnomalia, criarAoReceber } from '../server/notificacoes/avisoAnomalias.js';

const CONTA = 'hajan.rn.equipe@gmail.com';
const msg = (assunto: string, de: string, chave = 'm1', autenticacao = '') => ({ chave, de, assunto, recebidaEm: new Date(), autenticacao });
const AUTENTICADA = 'Authentication-Results: mx.google.com;\r\n       dkim=pass header.i=@friboi.com.br header.s=s1;\r\n       dmarc=pass (p=REJECT sp=REJECT dis=NONE) header.from=friboi.com.br';

const EQUIPE = ['hajan.rn.logistica1@gmail.com'];

test('CE enviada pela equipe é "ce_criada" e traz a NF do assunto', () => {
  const c = classificarEmail(msg('CE n° 1109/26 - Irregularidade NF JBS 310072 (Pedido CXS 3838 CGR)', 'Allana <hajan.rn.logistica1@gmail.com>'), CONTA, EQUIPE);
  assert.deepEqual({ tipo: c?.tipo, ce: c?.ce, nfs: c?.nfs }, { tipo: 'ce_criada', ce: '1109/26', nfs: ['310072'] });
});

test('resposta da JBS à CE é "ce_resposta"; nossa própria resposta não conta', () => {
  const assunto = 'RES: CE n° 1109/26 - Irregularidade NF JBS 310072 (Pedido CXS 3838 CGR)';
  assert.equal(classificarEmail(msg(assunto, 'Cairo <cairo.santos@friboi.com.br>'), CONTA)?.tipo, 'ce_resposta');
  assert.equal(classificarEmail(msg(assunto, 'Allana <hajan.rn.logistica1@gmail.com>'), CONTA, EQUIPE), null);
});

test('assunto de CE copiado por remetente de fora não vira aviso', () => {
  const ce = 'CE n° 1109/26 - Irregularidade NF JBS 310072';
  assert.equal(classificarEmail(msg(ce, 'golpe@example.com'), CONTA, EQUIPE), null);
  assert.equal(classificarEmail(msg(`RES: ${ce}`, 'golpe@example.com'), CONTA, EQUIPE), null);
  assert.equal(classificarEmail(msg(ce, 'hajan.rn.outra@gmail.com'), CONTA, EQUIPE), null);
  assert.equal(classificarEmail(msg(ce, 'Fulano <fulano@minhaempresa.com.br>'), CONTA, ['@minhaempresa.com.br'])?.tipo, 'ce_criada');
});

test('aviso de anomalia da JBS é reconhecido e junta as duas NFs', () => {
  const c = classificarEmail(
    msg('RES: QUEBRA DE PESO - MARABA 31294/321295 RMC-8I57 AGIL DISTRIBUIDORA DE ALIMENTOS LTDA PATOS/PB', 'paulo.goncalves@friboi.com.br'),
    CONTA,
  );
  assert.equal(c?.tipo, 'aviso_jbs');
  assert.deepEqual(c?.nfs, ['31294', '321295']);
  assert.match(c?.assuntoBase ?? '', /^QUEBRA DE PESO/);
});

test('aviso com "NOTA FISCAL 310072" pega só a nota, não a placa', () => {
  const c = classificarEmail(
    msg('RES: ANOMALIA DE ENTREGA * CGR * CAMPO GRANDE NOTA FISCAL 310072 PLACA RYF 8D14 MKP0C54 SUPER SHOW PARNAMERIM/RN', 'adriano.basso@friboi.com.br'),
    CONTA,
  );
  assert.deepEqual(c?.nfs, ['310072']);
});

test('e-mail comum, ou de quebra de peso que não é da JBS, é ignorado', () => {
  assert.equal(classificarEmail(msg('Reunião amanhã', 'fulano@friboi.com.br'), CONTA), null);
  assert.equal(classificarEmail(msg('Quebra de peso do cliente', 'cliente@example.com'), CONTA), null);
});

test('o aviso da JBS repete a mesma chave nas respostas da conversa; a resposta da CE não', () => {
  const ao = criarAoReceber({ propriaConta: CONTA, equipe: EQUIPE, listarAnomalias: () => [] });
  const a = ao(msg('QUEBRA DE PESO - MARABA 31294/321295', 'paulo@friboi.com.br', 'x1'));
  const b = ao(msg('RES: QUEBRA DE PESO - MARABA 31294/321295', 'paulo@friboi.com.br', 'x2'));
  assert.equal(a?.chave, b?.chave);
  const r1 = ao(msg('RES: CE n° 1109/26 NF 310072', 'cairo@friboi.com.br', 'y1'));
  const r2 = ao(msg('RES: CE n° 1109/26 NF 310072', 'cairo@friboi.com.br', 'y2'));
  assert.notEqual(r1?.chave, r2?.chave);
});

test('o aviso liga o e-mail à anomalia do sistema pela NF ou pela CE', () => {
  const ao = criarAoReceber({ propriaConta: CONTA, listarAnomalias: () => [{ nf: '310072', cliente: 'SUPERSHOW', ce: '1109/26' }] });
  assert.match(ao(msg('RES: CE n° 1109/26 NF 310072', 'cairo@friboi.com.br'))?.mensagem ?? '', /SUPERSHOW/);
  assert.match(ao(msg('QUEBRA DE PESO 99999', 'paulo@friboi.com.br'))?.mensagem ?? '', /Ainda não cadastrada/);
});

test('avisos das etapas da anomalia vão para todas as equipes e abrem Anomalias', () => {
  const base = { nf: '310072', cliente: 'SUPERSHOW', ce: '1109/26', peso_faltante: 92.7, etapa: 'ce_enviada' };
  const criada = avisoDaAnomalia(base, 'aviso');
  assert.equal(criada?.titulo, 'Anomalia criada: NF 310072');
  assert.match(criada?.mensagem ?? '', /92,7 kg faltando/);
  const resposta = avisoDaAnomalia({ ...base, etapa: 'ra_recebida' });
  assert.match(resposta?.titulo ?? '', /JBS respondeu/);
  assert.deepEqual(resposta?.equipes, ['administracao', 'ti', 'logistica', 'vendas']);
  assert.equal(resposta?.rota, 'anomalias');
  assert.equal(avisoDaAnomalia({ ...base, etapa: 'cancelada' }), null);
});

test('o leitor do Gmail avisa as anomalias mesmo sem nenhuma prorrogação aberta', async () => {
  const { DatabaseSync } = await import('node:sqlite');
  const { criarLeitorGmail } = await import('../server/email/leitorGmail.js');
  const { prepararProrrogacoes } = await import('../server/faturamento/prorrogacoes.js');
  const avisos: { titulo: string; chave: string; rota?: string }[] = [];
  const agora = new Date('2026-12-17T12:00:00Z');
  const buscas: Date[] = [];
  const leitor = criarLeitorGmail({
    db: prepararProrrogacoes(new DatabaseSync(':memory:')),
    usuario: CONTA,
    intervaloMs: 1000,
    agora: () => agora,
    notificar: (a: { titulo: string; chave: string; rota?: string }) => avisos.push(a),
    abrirCaixa: async () => ({
      buscarDesde: async (data: Date) => {
        buscas.push(data);
        return [msg('RES: QUEBRA DE PESO - MARABA 31294/321295', 'paulo@friboi.com.br'), msg('Bom dia', 'x@friboi.com.br', 'm2')];
      },
      fechar: async () => {},
    }),
    aoReceber: criarAoReceber({ propriaConta: CONTA, listarAnomalias: () => [] }),
  });
  await leitor.rodarUmaVez();
  assert.equal(avisos.length, 1);
  assert.equal(avisos[0].rota, 'anomalias');
  assert.equal(buscas.length, 1);
  assert.ok(agora.getTime() - buscas[0].getTime() <= 8 * 86_400_000);
});

test('e-mail da JBS cadastra a anomalia e o aviso diz que foi cadastrada', () => {
  const registradas: unknown[] = [];
  const ao = criarAoReceber({
    propriaConta: CONTA,
    listarAnomalias: () => [{ nf: '321295', cliente: 'AGIL' }],
    registrar: (dados: unknown) => {
      registradas.push(dados);
      return [{ criada: true, anomalia: { nf: '321295', cliente: 'AGIL' } }];
    },
  });
  const aviso = ao(msg('RES: QUEBRA DE PESO - MARABA 31294/321295', 'paulo@friboi.com.br', 'a1', AUTENTICADA));
  assert.equal(registradas.length, 1);
  assert.match(aviso?.mensagem ?? '', /Cadastrada em Anomalias: NF 321295/);
});

test('falha ao cadastrar não derruba o aviso; resposta da CE não cadastra', () => {
  let chamadas = 0;
  const ao = criarAoReceber({
    propriaConta: CONTA,
    listarAnomalias: () => [],
    registrar: () => {
      chamadas += 1;
      throw new Error('banco travado');
    },
  });
  assert.ok(ao(msg('QUEBRA DE PESO 321295', 'paulo@friboi.com.br', 'q1', AUTENTICADA)));
  assert.ok(ao(msg('RES: CE n° 1109/26 NF 310072', 'cairo@friboi.com.br', 'z')));
  assert.equal(chamadas, 1);
});

test('sem autenticação do Gmail o e-mail só avisa, não cadastra nada', () => {
  let chamadas = 0;
  const ao = criarAoReceber({ propriaConta: CONTA, listarAnomalias: () => [], registrar: () => { chamadas += 1; return []; } });
  assert.ok(ao(msg('QUEBRA DE PESO 321295', 'paulo@friboi.com.br', 'f1')));
  assert.ok(ao(msg('QUEBRA DE PESO 321296', 'paulo@friboi.com.br', 'f2', 'Authentication-Results: mx.google.com; dkim=fail header.i=@friboi.com.br; dmarc=fail header.from=friboi.com.br')));
  assert.equal(chamadas, 0);
});

test('remetenteAutenticado: só o cabeçalho do Gmail, no topo, com o domínio exato do "De"', async () => {
  const { remetenteAutenticado } = await import('../server/anomalias/emailsAnomalia.js');
  const m = (de: string, autenticacao: string) => ({ de, autenticacao });
  const gmail = (resto: string) => `Authentication-Results: mx.google.com; ${resto}`;
  assert.equal(remetenteAutenticado(m('a@friboi.com.br', AUTENTICADA)), true);
  assert.equal(remetenteAutenticado(m('Paulo <a@friboi.com.br>', gmail('dkim=pass header.i=@mail.friboi.com.br; spf=pass'))), true);
  // outro domínio assinou, ou o domínio só termina igual
  assert.equal(remetenteAutenticado(m('a@friboi.com.br', gmail('dkim=pass header.i=@golpe.com; dmarc=pass header.from=golpe.com'))), false);
  assert.equal(remetenteAutenticado(m('a@friboi.com.br', gmail('dkim=pass header.i=@naofriboi.com.br'))), false);
  assert.equal(remetenteAutenticado(m('a@friboi.com.br', gmail('dmarc=pass header.from=friboi.com.br.golpe.com'))), false);
  assert.equal(remetenteAutenticado(m('a@friboi.com.br', gmail('dmarc=fail header.from=friboi.com.br'))), false);
  // cabeçalho forjado por quem mandou: fica abaixo do do Gmail, ou vem de outro servidor
  const forjado = 'Authentication-Results: falso.example; dmarc=pass header.from=friboi.com.br';
  assert.equal(remetenteAutenticado(m('a@friboi.com.br', `${forjado}\r\n${gmail('dmarc=fail header.from=friboi.com.br')}`)), false);
  assert.equal(remetenteAutenticado(m('a@friboi.com.br', `${gmail('dmarc=fail header.from=friboi.com.br')}\r\n${forjado}`)), false);
  assert.equal(remetenteAutenticado(m('a@friboi.com.br', forjado)), false);
  assert.equal(remetenteAutenticado(m('a@friboi.com.br', '')), false);
  // texto escrito por quem mandou dentro do cabeçalho do Gmail: comentário e aspas não contam
  assert.equal(remetenteAutenticado(m('a@friboi.com.br', gmail('spf=pass smtp.mailfrom="a;dmarc=pass header.from=friboi.com.br"'))), false);
  assert.equal(remetenteAutenticado(m('a@friboi.com.br', gmail('spf=pass (x; dmarc=pass header.from=friboi.com.br)'))), false);
  assert.equal(remetenteAutenticado(m('a@friboi.com.br', gmail('spf=pass (x (y) ; dmarc=pass header.from=friboi.com.br)'))), false);
  assert.equal(remetenteAutenticado(m('a@friboi.com.br', gmail('spf=pass (sem fechar; dmarc=pass header.from=friboi.com.br'))), false);
  // o método tem de ser o primeiro item da cláusula
  assert.equal(remetenteAutenticado(m('a@friboi.com.br', gmail('spf=pass dmarc=pass header.from=friboi.com.br'))), false);
  // dmarc reprovado vence um dkim aprovado
  assert.equal(remetenteAutenticado(m('a@friboi.com.br', gmail('dkim=pass header.i=@friboi.com.br; dmarc=fail header.from=friboi.com.br'))), false);
  // endereços estranhos não passam
  assert.equal(remetenteAutenticado(m('"a@x.com"@friboi.com.br', AUTENTICADA)), false);
  assert.equal(remetenteAutenticado(m('a@friboi.com.br@golpe.com', AUTENTICADA)), false);
});

test('aviso da JBS: endereço com dois "@" ou domínio parecido não é da JBS', () => {
  assert.equal(classificarEmail(msg('QUEBRA DE PESO 321295', 'a@friboi.com.br@golpe.com'), CONTA), null);
  assert.equal(classificarEmail(msg('QUEBRA DE PESO 321295', 'a@naofriboi.com.br'), CONTA), null);
  assert.ok(classificarEmail(msg('QUEBRA DE PESO 321295', 'Paulo <a@friboi.com.br>'), CONTA));
});

test('querCorpo: só e-mail de CE/anomalia autenticado, com uma NF e anomalia sem dados, e uma vez por e-mail', () => {
  const registrado: unknown[] = [];
  const anomalias: { nf: string; ce: string; peso_faltante: number | null; itens_ce: unknown[] }[] = [];
  const aoReceber = criarAoReceber({
    propriaConta: CONTA,
    listarAnomalias: () => anomalias,
    registrar: (dados: unknown) => {
      registrado.push(dados);
      return [];
    },
  });
  const jbs = (assunto: string, autenticacao = AUTENTICADA) => msg(assunto, 'Paulo <a@friboi.com.br>', assunto, autenticacao);
  assert.equal(aoReceber.querCorpo(jbs('QUEBRA DE PESO 321295')), true);
  assert.equal(aoReceber.querCorpo(jbs('QUEBRA DE PESO 321295', '')), false);
  assert.equal(aoReceber.querCorpo(jbs('QUEBRA DE PESO 321294/321295')), false);
  assert.equal(aoReceber.querCorpo(msg('bom dia', 'Paulo <a@friboi.com.br>', 'bd', AUTENTICADA)), false);
  anomalias.push({ nf: '321295', ce: '', peso_faltante: 6.8, itens_ce: [{}] });
  assert.equal(aoReceber.querCorpo(jbs('QUEBRA DE PESO 321295')), false);
  anomalias[0].peso_faltante = null;
  assert.equal(aoReceber.querCorpo(jbs('QUEBRA DE PESO 321295')), true);
  aoReceber({ ...jbs('QUEBRA DE PESO 321295'), corpoHtml: '<table><tr><td>*Placa Carreta/Cavalo</td><td>RQE4C92</td></tr></table>' });
  assert.equal((registrado[0] as { quadro: { placa: string } }).quadro.placa, 'RQE4C92');
  assert.equal(aoReceber.querCorpo(jbs('QUEBRA DE PESO 321295')), false);
});
