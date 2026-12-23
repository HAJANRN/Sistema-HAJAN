import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { test } from 'node:test';
import { DatabaseSync } from 'node:sqlite';
import {
  criarCliente,
  itensDaNota,
  lerCredenciais,
  montarJwt,
  notasDoPedido,
  pdfsPorCasamento,
  placaDasObservacoes,
  prepararTabelas,
  sincronizarNotas,
} from '../server/faturamento/driveNotas.js';

/** Chave com dígito verificador calculado aqui (dados fictícios). */
function montarChave({ serie = 1, numero = 12345 } = {}) {
  const base = '24' + '2612' + '02916265009209' + '55' + String(serie).padStart(3, '0') + String(numero).padStart(9, '0') + '1' + '12345678';
  const pesos: number[] = [];
  for (let i = 0; i < 43; i += 1) pesos.push(2 + (i % 8));
  const soma = base
    .split('')
    .reverse()
    .reduce((total, d, i) => total + Number(d) * pesos[i], 0);
  const resto = soma % 11;
  return base + String(resto < 2 ? 0 : 11 - resto);
}

const xmlNota = (chave: string, { complementar = 'LACRE 123, PLACA ABC1D23' } = {}) => `<?xml version="1.0" encoding="UTF-8"?>
<nfeProc xmlns="http://www.portalfiscal.inf.br/nfe" versao="4.00">
  <NFe><infNFe Id="NFe${chave}" versao="4.00">
    <ide><cUF>24</cUF><natOp>VENDA</natOp><mod>55</mod><serie>${Number(chave.slice(22, 25))}</serie><nNF>${Number(chave.slice(25, 34))}</nNF>
      <dhEmi>2026-12-01T08:15:00-03:00</dhEmi><tpNF>1</tpNF></ide>
    <emit><CNPJ>02916265009209</CNPJ><xNome>EMITENTE EXEMPLO</xNome><enderEmit><xMun>REDENCAO</xMun><UF>PA</UF></enderEmit></emit>
    <dest><CNPJ>11222333000181</CNPJ><xNome>CLIENTE EXEMPLO</xNome><enderDest><xMun>Natal</xMun><UF>RN</UF></enderDest></dest>
    <det nItem="1"><prod><cProd>1</cProd><xProd>ITEM</xProd><uCom>KG</uCom><qCom>10.000</qCom><vUnCom>10.00</vUnCom><vProd>100.00</vProd></prod></det>
    <total><ICMSTot><vProd>100.00</vProd><vNF>100.00</vNF></ICMSTot></total>
    <transp><vol><pesoL>10.000</pesoL><pesoB>11.000</pesoB></vol></transp>
    <infAdic><infCpl>${complementar}</infCpl></infAdic>
  </infNFe></NFe>
  <protNFe><infProt><chNFe>${chave}</chNFe><nProt>1</nProt><cStat>100</cStat></infProt></protNFe>
</nfeProc>`;

const xmlCancelamento = (chave: string) => `<?xml version="1.0"?>
<procEventoNFe><evento><infEvento><chNFe>${chave}</chNFe><tpEvento>110111</tpEvento></infEvento></evento></procEventoNFe>`;

/** Drive falso: pastas, arquivos e conteúdo em memória. */
function driveFalso() {
  const raiz = 'RAIZ';
  const chave1 = montarChave({ numero: 107096 });
  const chave2 = montarChave({ numero: 107097 });
  const chave3 = montarChave({ serie: 3, numero: 253590 });
  const pastas: Record<string, { name: string; parents: string[] }> = {
    SUB1: { name: '432253', parents: [raiz] },
    FORA: { name: 'outra pasta', parents: ['OUTRA'] },
  };
  const arquivos = [
    { id: 'x1', name: `107096_${chave1}-procNFe.xml`, mimeType: 'text/xml', parents: ['SUB1'], modifiedTime: '2026-12-01T10:00:00Z' },
    { id: 'p1', name: `107096_DANFE-NFe${chave1}-01.12.2026.pdf`, mimeType: 'application/pdf', parents: ['SUB1'], modifiedTime: '2026-12-01T10:00:01Z' },
    { id: 'x2', name: `107097_${chave2}-procNFe.xml`, mimeType: 'text/xml', parents: ['SUB1'], modifiedTime: '2026-12-01T10:00:02Z' },
    { id: 'c2', name: `canc_${chave2}.xml`, mimeType: 'text/xml', parents: ['SUB1'], modifiedTime: '2026-12-01T10:00:03Z' },
    { id: 'p3', name: `253590_DANFE-NFe${chave3}.pdf`, mimeType: 'application/pdf', parents: [raiz], modifiedTime: '2026-12-01T10:00:04Z' },
    { id: 'fora', name: `x_${chave1}.xml`, mimeType: 'text/xml', parents: ['FORA'], modifiedTime: '2026-12-01T10:00:05Z' },
  ];
  const conteudo: Record<string, string> = {
    x1: xmlNota(chave1),
    x2: xmlNota(chave2, { complementar: 'SEM PLACA' }),
    c2: xmlCancelamento(chave2),
  };
  const baixados: string[] = [];
  const consultas: (string | null)[] = [];
  const cliente = {
    async pasta(id: string) {
      return { id, ...pastas[id] };
    },
    async *subpastas(id: string) {
      yield* Object.entries(pastas)
        .filter(([, p]) => p.parents.includes(id))
        .map(([pid, p]) => ({ id: pid, name: p.name }));
    },
    async *arquivosEm(ids: string[], desde: string | null) {
      consultas.push(desde);
      yield* arquivos.filter((a) => a.parents.some((p) => ids.includes(p)) && (!desde || a.modifiedTime > desde));
    },
    async baixar(id: string) {
      baixados.push(id);
      return Buffer.from(conteudo[id] ?? '', 'utf8');
    },
  };
  return { raiz, cliente, chave1, chave2, chave3, baixados, consultas };
}

test('sincroniza: XML com dados, DANFE pela chave do nome, cancelamento e só arquivos da pasta', async () => {
  const db = prepararTabelas(new DatabaseSync(':memory:'));
  const drive = driveFalso();
  const resumo = await sincronizarNotas(drive.cliente, drive.raiz, { db });
  const { cadastros, ...contagem } = resumo;
  assert.deepEqual(contagem, { vistos: 5, xml: 3, pdf: 2, ignorados: 0, erros: 0 });
  assert.ok(cadastros, "resumo traz o que mudou nos cadastros");
  // DANFE com a chave no nome não é baixado; o arquivo de fora da pasta também não.
  assert.deepEqual(drive.baixados.sort(), ['c2', 'x1', 'x2']);

  const notas = notasDoPedido({ casamentos: ['107096-1', '253590-3'], instFiliais: [] }, db);
  assert.deepEqual(
    notas.map((n: { numero: string; temXml: boolean; temPdf: boolean; placa: string | null; instFilial: string | null }) => [
      n.numero,
      n.temXml,
      n.temPdf,
      n.placa,
      n.instFilial,
    ]),
    [
      ['107096', true, true, 'ABC1D23', '432253'],
      ['253590', false, true, null, null],
    ],
  );
  const pelaInst = notasDoPedido({ casamentos: [], instFiliais: ['432.253'] }, db);
  assert.deepEqual(
    pelaInst.map((n: { numero: string; situacao: string }) => [n.numero, n.situacao]),
    [
      ['107096', 'autorizada'],
      ['107097', 'cancelada'],
    ],
  );
  assert.equal(pelaInst[0].destinatario, 'CLIENTE EXEMPLO');
  assert.deepEqual(
    { ...db.prepare("SELECT emit_cidade, emit_uf FROM notas_drive WHERE numero = '107096'").get() },
    { emit_cidade: 'REDENCAO', emit_uf: 'PA' },
  );
  assert.equal(db.prepare("SELECT itens_valor FROM notas_drive WHERE numero = '107096'").get()!.itens_valor, '{"1":100}');
  assert.equal(pelaInst[0].valor, 100);

  // Só as notas com DANFE viram link: 107097 tem só XML.
  assert.deepEqual(pdfsPorCasamento(db), { '107096-1': drive.chave1, '253590-3': drive.chave3 });
});

test('a próxima rodada só pede o que mudou depois da última', async () => {
  const db = prepararTabelas(new DatabaseSync(':memory:'));
  const drive = driveFalso();
  await sincronizarNotas(drive.cliente, drive.raiz, { db });
  const segunda = await sincronizarNotas(drive.cliente, drive.raiz, { db });
  assert.deepEqual(drive.consultas, [null, '2026-12-01T10:00:04Z']);
  assert.equal(segunda.vistos, 0);
});

test('com erro numa nota a marca não avança (tenta de novo depois)', async () => {
  const db = prepararTabelas(new DatabaseSync(':memory:'));
  const drive = driveFalso();
  const original = drive.cliente.baixar;
  drive.cliente.baixar = async (id: string) => {
    if (id === 'x2') throw new Error('rede caiu');
    return original(id);
  };
  const resumo = await sincronizarNotas(drive.cliente, drive.raiz, { db });
  assert.equal(resumo.erros, 1);
  drive.cliente.baixar = original;
  await sincronizarNotas(drive.cliente, drive.raiz, { db });
  assert.deepEqual(drive.consultas, [null, null]);
});

test('placa nas informações complementares', () => {
  assert.equal(placaDasObservacoes('LACRE SIF 1, PLACA BAG9E61'), 'BAG9E61');
  assert.equal(placaDasObservacoes('placa: abc-1234 motorista'), 'ABC1234');
  assert.equal(placaDasObservacoes('sem placa informada'), null);
});

test('itensDaNota agrupa códigos repetidos, tira espaços e ignora vazio ou quantidade 0', () => {
  const json = itensDaNota([
    { codigo: ' 151 ', quantidade: 1000 },
    { codigo: '151', quantidade: 535.64 },
    { codigo: '', quantidade: 5 },
    { codigo: '9', quantidade: 0 },
  ]);
  assert.deepEqual(JSON.parse(json), [{ codigo: '151', quantidade: 1535.64 }]);
});

test('itensDaNota devolve "[]" para lista ausente', () => {
  assert.equal(itensDaNota(undefined), '[]');
});

test('sincronizar grava os itens da nota', async () => {
  const db = prepararTabelas(new DatabaseSync(':memory:'));
  const drive = driveFalso();
  await sincronizarNotas(drive.cliente, drive.raiz, { db });
  const linha = db.prepare("SELECT itens FROM notas_drive WHERE numero = '107096'").get() as { itens: string };
  assert.deepEqual(JSON.parse(linha.itens), [{ codigo: '1', quantidade: 10 }]);
});

test('tabela antiga ganha a coluna itens e a próxima sincronização relê tudo', () => {
  const db = new DatabaseSync(':memory:');
  db.exec('CREATE TABLE notas_drive (chave TEXT PRIMARY KEY, numero TEXT, casamento TEXT, inst_filial TEXT, atualizado_em TEXT NOT NULL)');
  db.exec('CREATE TABLE notas_drive_meta (chave TEXT PRIMARY KEY, valor TEXT)');
  db.exec("INSERT INTO notas_drive_meta VALUES ('drive_notas_desde', '2026-12-01T00:00:00Z')");
  prepararTabelas(db);
  const colunas = db.prepare('PRAGMA table_info(notas_drive)').all().map((c) => (c as { name: string }).name);
  assert.ok(colunas.includes('itens'));
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM notas_drive_meta').get()?.n, 0);
});

test('credenciais e JWT da conta de serviço', () => {
  const { privateKey, publicKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
  const pem = privateKey.export({ type: 'pkcs8', format: 'pem' }).toString();
  const cred = lerCredenciais(JSON.stringify({ client_email: 'leitor@projeto.iam.gserviceaccount.com', private_key: pem }));
  assert.equal(cred.email, 'leitor@projeto.iam.gserviceaccount.com');
  assert.equal(cred.tokenUri, 'https://oauth2.googleapis.com/token');
  assert.equal(lerCredenciais(''), null);
  assert.throws(() => lerCredenciais('{"client_email":"x"}'), /private_key/);

  const jwt = montarJwt(cred, 1_000_000);
  const [cabecalho, corpo, assinatura] = jwt.split('.');
  assert.deepEqual(JSON.parse(Buffer.from(corpo, 'base64url').toString()), {
    iss: cred.email,
    scope: 'https://www.googleapis.com/auth/drive.readonly',
    aud: cred.tokenUri,
    iat: 1_000_000,
    exp: 1_003_600,
  });
  assert.equal(
    crypto.verify('RSA-SHA256', Buffer.from(`${cabecalho}.${corpo}`), publicKey, Buffer.from(assinatura, 'base64url')),
    true,
  );
});

test('cliente: troca o JWT por token, reaproveita e monta a consulta do Drive', async () => {
  const { privateKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
  const cred = lerCredenciais(
    JSON.stringify({ client_email: 'a@b.iam.gserviceaccount.com', private_key: privateKey.export({ type: 'pkcs8', format: 'pem' }).toString() }),
  );
  const chamadas: string[] = [];
  const buscar = async (url: string | URL, init?: { headers?: Record<string, string> }) => {
    const texto = String(url);
    chamadas.push(texto);
    if (texto.includes('oauth2')) return new Response(JSON.stringify({ access_token: 'tok', expires_in: 3600 }), { status: 200 });
    assert.equal(init?.headers?.Authorization, 'Bearer tok');
    if (texto.includes('pageToken=p2')) return new Response(JSON.stringify({ files: [{ id: 'b' }] }), { status: 200 });
    return new Response(JSON.stringify({ files: [{ id: 'a' }], nextPageToken: 'p2' }), { status: 200 });
  };
  const cliente = criarCliente(cred, { buscar });
  const ids: string[] = [];
  for await (const arquivo of cliente.arquivosEm(['P1', 'P2'], '2026-12-01T00:00:00Z')) ids.push(arquivo.id);
  assert.deepEqual(ids, ['a', 'b']);
  assert.equal(chamadas.filter((c) => c.includes('oauth2')).length, 1);
  const consulta = new URL(chamadas[1]).searchParams.get('q');
  assert.match(consulta ?? '', /modifiedTime > '2026-12-01T00:00:00Z'/);
  assert.match(consulta ?? '', /'P1' in parents or 'P2' in parents/);
  assert.match(consulta ?? '', /trashed = false/);
});
