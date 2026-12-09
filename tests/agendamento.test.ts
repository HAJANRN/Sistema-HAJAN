import assert from 'node:assert/strict';
import { test } from 'node:test';
import { exigeAgendamento } from '../src/cargas/agendamento.ts';

test('reconhece os clientes da lista pelos nomes reais dos pedidos', () => {
  const casos: Array<[string, string]> = [
    ['CXS', 'R A B DA SILVA LTDA'],
    ['CXS', 'ÁGIL DIST ALIMENTOS SÃO GONÇALO'],
    ['CHQ', 'CENTRAL DE DISTRIBUICAO SHOW DE PREÇO LTDA'],
    ['CXS', 'COM. ATACADISTA SBC'],
    ['SPG', 'SUPERCOP ATACADO (N (Ag)/R-W/)'],
    ['CXS', 'MAR VERMELHO ATACADISTA ALIMENTOS'],
    ['CXS', 'CENTRAL DIST. REDE MAIS'],
    ['CXS', 'CEREALISTA QUEIROZ CD'],
    ['SPG', 'MIRASSOL ATACADO'],
    ['CXS', 'SUPERSHOW ATACADISTA'],
    ['CXS', 'J L MEDEIROS COMERCIO'],
    ['CXS', 'JL MEDEIROS'],
  ];
  for (const [tipo, nome] of casos) assert.equal(exigeAgendamento(tipo, nome), true, nome);
});

test('não confunde nomes parecidos, ESC, PCS nem entradas vazias', () => {
  const casos: Array<[string, string | null | undefined]> = [
    ['CHQ', 'SERRABOI COMERCIO DE CARNES E LATICINIOS LTDA'],
    ['CXS', 'SHOW ALIMENTOS'],
    ['CXS', 'ESC CAMPINA'],
    ['PCS', 'SUPERSHOW ATACADISTA'],
    ['CXS', ''],
    ['CXS', null],
    ['CXS', undefined],
    ['CXS', 'VAREJISTA B. PREÇO'],
  ];
  for (const [tipo, nome] of casos) assert.equal(exigeAgendamento(tipo, nome), false, String(nome));
});
