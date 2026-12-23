import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DatabaseSync } from 'node:sqlite';
import { historicoCargas, prepararTabelas, sincronizarNotas, transportePorInstFilial } from '../server/faturamento/driveNotas.js';

/** Chave com dígito verificador (dados fictícios). */
function chave(numero: number) {
  const base = '24' + '2612' + '02916265009209' + '55' + '001' + String(numero).padStart(9, '0') + '1' + '12345678';
  const soma = base
    .split('')
    .reverse()
    .reduce((t, d, i) => t + Number(d) * (2 + (i % 8)), 0);
  const resto = soma % 11;
  return base + String(resto < 2 ? 0 : 11 - resto);
}

type Opcoes = { emissao?: string; cliente?: string; kg?: string; valor?: string; transp?: string; obs?: string };
const xml = (c: string, o: Opcoes = {}) => `<?xml version="1.0"?>
<nfeProc xmlns="http://www.portalfiscal.inf.br/nfe"><NFe><infNFe Id="NFe${c}" versao="4.00">
  <ide><mod>55</mod><serie>1</serie><nNF>${Number(c.slice(25, 34))}</nNF><dhEmi>${o.emissao ?? '2026-12-01T08:00:00-03:00'}</dhEmi><tpNF>1</tpNF></ide>
  <dest><xNome>${o.cliente ?? 'CLIENTE A'}</xNome><enderDest><xMun>Natal</xMun><UF>RN</UF></enderDest></dest>
  <total><ICMSTot><vNF>${o.valor ?? '100.00'}</vNF></ICMSTot></total>
  <transp>${o.transp ?? '<transporta><CNPJ>11222333000181</CNPJ><xNome>TRANSPORTES TESTE LTDA</xNome></transporta>'}<vol><pesoL>${o.kg ?? '10.000'}</pesoL></vol></transp>
  <infAdic><infCpl>LACRE 1 PLACA AAA1B22</infCpl>${o.obs ?? '<obsCont xCampo="nCdInstrucao"><xTexto>900001</xTexto></obsCont><obsCont xCampo="CPFMOTORISTA"><xTexto>529.982.247-25</xTexto></obsCont><obsCont xCampo="PLACA"><xTexto>BBB-2C33</xTexto></obsCont>'}</infAdic>
</infNFe></NFe><protNFe><infProt><chNFe>${c}</chNFe><cStat>100</cStat></infProt></protNFe></nfeProc>`;

function driveCom(conteudos: Record<string, { pasta: string; xml: string }>) {
  const pastas = [...new Set(Object.values(conteudos).map((c) => c.pasta))];
  return {
    async *subpastas() {
      yield* pastas.map((p) => ({ id: p, name: p }));
    },
    async *arquivosEm(ids: string[]) {
      yield* Object.entries(conteudos)
        .filter(([, c]) => ids.includes(c.pasta))
        .map(([id, c]) => ({ id, name: `${id}-procNFe.xml`, mimeType: 'text/xml', parents: [c.pasta], modifiedTime: '2026-12-01T10:00:00Z' }));
    },
    async baixar(id: string) {
      return Buffer.from(conteudos[id].xml, 'utf8');
    },
  };
}

async function bancoComNotas() {
  const db = prepararTabelas(new DatabaseSync(':memory:'));
  db.exec('CREATE TABLE cad_motoristas (id INTEGER PRIMARY KEY, nome TEXT, cpf TEXT)');
  db.prepare('INSERT INTO cad_motoristas (nome, cpf) VALUES (?, ?)').run('MOTORISTA TESTE', '529.982.247-25');
  const drive = driveCom({
    a: { pasta: '500001', xml: xml(chave(1), { kg: '10.5', valor: '100' }) },
    b: { pasta: '500001', xml: xml(chave(2), { cliente: 'CLIENTE B', kg: '4.5', valor: '50' }) },
    c: {
      pasta: '500002',
      xml: xml(chave(3), {
        emissao: '2026-12-03T08:00:00-03:00',
        transp: '',
        obs: '<obsCont xCampo="CPFMOTORISTA"><xTexto>111.444.777-35</xTexto></obsCont>',
      }),
    },
  });
  await sincronizarNotas(drive, 'RAIZ', { db });
  return db;
}

test('sincronizar grava transportadora, CPF do motorista, placa e instrução da nota', async () => {
  const db = await bancoComNotas();
  const n = db.prepare('SELECT transportadora, cpf_motorista, placa_veiculo, instrucao, placa FROM notas_drive WHERE numero = ?').get('1');
  assert.deepEqual({ ...n }, {
    transportadora: 'TRANSPORTES TESTE LTDA',
    cpf_motorista: '52998224725',
    placa_veiculo: 'BBB2C33',
    instrucao: '900001',
    placa: 'AAA1B22',
  });
});

test('histórico agrupa as notas por Inst. Filial, mais recente primeiro', async () => {
  const db = await bancoComNotas();
  const lista = historicoCargas({}, db);
  assert.equal(lista.length, 2);
  assert.equal(lista[0].instFilial, '500002');
  assert.deepEqual(lista[0].motoristas, ['CPF 111.444.777-35']);
  assert.deepEqual(lista[0].transportadoras, []);
  const carga = lista[1];
  assert.equal(carga.instFilial, '500001');
  assert.equal(carga.data, '2026-12-01');
  assert.equal(carga.instrucao, '900001');
  assert.deepEqual(carga.placas, ['BBB2C33', 'AAA1B22']);
  assert.deepEqual(carga.transportadoras, ['TRANSPORTES TESTE LTDA']);
  assert.deepEqual(carga.motoristas, ['MOTORISTA TESTE']);
  assert.equal(carga.notas, 2);
  assert.equal(carga.clientes, 2);
  assert.equal(carga.kg, 15);
  assert.equal(carga.valor, 150);
});

test('histórico filtra por período e por busca', async () => {
  const db = await bancoComNotas();
  assert.deepEqual(historicoCargas({ de: '2026-12-02' }, db).map((c) => c.instFilial), ['500002']);
  assert.deepEqual(historicoCargas({ ate: '2026-12-02' }, db).map((c) => c.instFilial), ['500001']);
  assert.deepEqual(historicoCargas({ q: 'bbb2c' }, db).map((c) => c.instFilial), ['500001']);
  assert.deepEqual(historicoCargas({ q: 'motorista teste' }, db).map((c) => c.instFilial), ['500001']);
  assert.deepEqual(historicoCargas({ q: 'transportes' }, db).map((c) => c.instFilial), ['500001']);
  assert.deepEqual(historicoCargas({ q: '%' }, db), []);
  assert.throws(() => historicoCargas({ de: '01/12/2026' }, db), /AAAA-MM-DD/);
});

test('banco antigo ganha as colunas e relê as notas na próxima sincronização', () => {
  const db = prepararTabelas(new DatabaseSync(':memory:'));
  db.exec('ALTER TABLE notas_drive DROP COLUMN transportadora');
  db.prepare("INSERT OR REPLACE INTO notas_drive_meta (chave, valor) VALUES ('drive_notas_desde', '2026-12-01T00:00:00Z')").run();
  prepararTabelas(db);
  const cols = db.prepare('PRAGMA table_info(notas_drive)').all().map((c) => (c as { name: string }).name);
  for (const c of ['transportadora', 'cpf_motorista', 'placa_veiculo', 'instrucao']) assert.ok(cols.includes(c), c);
  assert.equal(db.prepare("SELECT valor FROM notas_drive_meta WHERE chave = 'drive_notas_desde'").get(), undefined);
});

test('transporte por Inst. Filial para as cargas do dia', async () => {
  const db = await bancoComNotas();
  const mapa = transportePorInstFilial(['500.001', '500002', '999999', ''], db);
  assert.deepEqual(Object.keys(mapa).sort(), ['500001', '500002']);
  assert.deepEqual(mapa['500001'], {
    placas: ['BBB2C33', 'AAA1B22'],
    transportadoras: ['TRANSPORTES TESTE LTDA'],
    motoristas: ['MOTORISTA TESTE'],
  });
  assert.deepEqual(transportePorInstFilial([], db), {});
});
