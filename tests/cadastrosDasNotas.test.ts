import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DatabaseSync as Database } from 'node:sqlite';
import { prepararTabelas } from '../server/faturamento/driveNotas.js';
import { cadastrosDasNotas } from '../server/cadastros/cadastrosDasNotas.js';

// Dados fictícios: CNPJ e CPFs válidos de teste, sem relação com pessoas reais.
const CNPJ = '11222333000181';
const CPF_NOVO = '52998224725';
const CPF_CADASTRADO = '11144477735';
const AGORA = '2026-12-07T12:00:00.000Z';

function bancoComNotas() {
  const db = new Database(':memory:');
  prepararTabelas(db);
  const nota = db.prepare(`INSERT INTO notas_drive (chave, emissao, situacao, atualizado_em, transportadora,
    cpf_motorista, placa_veiculo, transp_cnpj, transp_ie, transp_cidade, transp_uf)
    VALUES (?, ?, 'autorizada', ?, 'TRANSPORTES TESTE LTDA', ?, ?, ?, '123456', 'CIDADE TESTE', 'GO')`);
  nota.run('a', '2026-12-01', AGORA, CPF_NOVO, 'AAA-1B22', CNPJ);
  nota.run('b', '2026-12-05', AGORA, CPF_NOVO, 'BBB-2C33', CNPJ);
  nota.run('c', '2026-12-02', AGORA, CPF_CADASTRADO, 'CCC-3D44', CNPJ);
  return db;
}

test('cria transportadora e motorista novo com nome provisório e placa da nota mais recente', () => {
  const db = bancoComNotas();
  const resumo = cadastrosDasNotas(db, AGORA);

  const transp = db.prepare('SELECT * FROM cad_transportadoras').get();
  assert.equal(transp.nome, 'TRANSPORTES TESTE LTDA');
  assert.equal(transp.cnpj, '11.222.333/0001-81');
  assert.equal(transp.uf, 'GO');
  assert.equal(transp.origem, 'notas');

  const novo = db.prepare("SELECT * FROM cad_motoristas WHERE cpf = '529.982.247-25'").get();
  assert.equal(novo.nome, 'Motorista CPF 529.982.247-25');
  assert.equal(novo.placa_padrao, 'BBB2C33');
  assert.equal(novo.transportadora_id, transp.id);
  assert.deepEqual(resumo, {
    transportadoras: { criadas: 1, atualizadas: 0 },
    motoristas: { criados: 2, atualizados: 0 },
  });
});

test('não apaga o que já foi digitado e só completa campos vazios', () => {
  const db = bancoComNotas();
  cadastrosDasNotas(db, AGORA);
  db.prepare("UPDATE cad_motoristas SET nome = 'NOME DIGITADO', placa_padrao = NULL WHERE cpf = '111.444.777-35'").run();
  db.prepare("UPDATE cad_transportadoras SET telefone = '84 0000-0000', cidade = NULL").run();

  const resumo = cadastrosDasNotas(db, AGORA);

  const motorista = db.prepare("SELECT * FROM cad_motoristas WHERE cpf = '111.444.777-35'").get();
  assert.equal(motorista.nome, 'NOME DIGITADO');
  assert.equal(motorista.placa_padrao, 'CCC3D44');
  const transp = db.prepare('SELECT * FROM cad_transportadoras').get();
  assert.equal(transp.telefone, '84 0000-0000');
  assert.equal(transp.cidade, 'CIDADE TESTE');
  assert.deepEqual(resumo, {
    transportadoras: { criadas: 0, atualizadas: 1 },
    motoristas: { criados: 0, atualizados: 1 },
  });
  assert.equal(db.prepare('SELECT COUNT(*) n FROM cad_motoristas').get().n, 2);
});

test('ignora CPF e CNPJ inválidos e notas canceladas', () => {
  const db = new Database(':memory:');
  prepararTabelas(db);
  const nota = db.prepare(`INSERT INTO notas_drive (chave, situacao, atualizado_em, transportadora, cpf_motorista, transp_cnpj)
    VALUES (?, ?, ?, 'X', ?, ?)`);
  nota.run('a', 'autorizada', AGORA, '12345678900', '11111111111111');
  nota.run('b', 'cancelada', AGORA, CPF_NOVO, CNPJ);
  assert.deepEqual(cadastrosDasNotas(db, AGORA), {
    transportadoras: { criadas: 0, atualizadas: 0 },
    motoristas: { criados: 0, atualizados: 0 },
  });
});
