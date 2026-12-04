// Gera src/montagem/municipios.ts a partir da lista pública de municípios (IBGE) do repositório
// github.com/kelvins/municipios-brasileiros (csv/municipios.csv e csv/estados.csv).
// Uso: node scripts/gerar-municipios.mjs <municipios.csv> <estados.csv>
import { readFileSync, writeFileSync } from 'node:fs';

const [arqMunicipios, arqEstados] = process.argv.slice(2);
if (!arqMunicipios || !arqEstados) {
  console.error('Uso: node scripts/gerar-municipios.mjs <municipios.csv> <estados.csv>');
  process.exit(1);
}

const linhas = (arquivo) => readFileSync(arquivo, 'utf8').replace(/^﻿/, '').trim().split(/\r?\n/);
const colunas = (cabecalho) => Object.fromEntries(cabecalho.split(',').map((nome, i) => [nome, i]));

const [cabEstados, ...estados] = linhas(arqEstados);
const ce = colunas(cabEstados);
const ufPorCodigo = new Map(estados.map((l) => l.split(',')).map((c) => [c[ce.codigo_uf], c[ce.uf]]));

const [cabMunicipios, ...municipios] = linhas(arqMunicipios);
const cm = colunas(cabMunicipios);
const saida = municipios.map((linha) => {
  const c = linha.split(',');
  const uf = ufPorCodigo.get(c[cm.codigo_uf]);
  const lat = Number(c[cm.latitude]);
  const lon = Number(c[cm.longitude]);
  if (!uf || !Number.isFinite(lat) || !Number.isFinite(lon)) throw new Error(`Linha inválida: ${linha}`);
  return [c[cm.nome], uf, Math.round(lat * 1e4) / 1e4, Math.round(lon * 1e4) / 1e4];
});

const corpo = saida.map((m) => JSON.stringify(m)).join(',\n');
writeFileSync(
  'src/montagem/municipios.ts',
  `// Gerado por scripts/gerar-municipios.mjs — não editar à mão.\n` +
    `// Fonte: lista de municípios do IBGE (github.com/kelvins/municipios-brasileiros), ${saida.length} municípios.\n` +
    `export const MUNICIPIOS: readonly (readonly [nome: string, uf: string, lat: number, lon: number])[] = [\n${corpo},\n];\n`,
);
console.log(`${saida.length} municípios`);
