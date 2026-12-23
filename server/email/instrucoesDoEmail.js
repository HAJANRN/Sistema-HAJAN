/**
 * O relatório de faturamento que chega por e-mail também alimenta as instruções do relatório
 * (cards "sem instrução fechada"), sem depender de o arquivo ser copiado para a pasta do S:.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { parseFaturamentoFile } from '../parsers/faturamento.js';
import { guardarInstrucoesDoRelatorio } from '../faturamento/instrucoesDoRelatorio.js';

/** @returns {{ guardadas: number, motivo?: string }} nunca lança: o e-mail segue o seu caminho. */
export function guardarInstrucoesDoAnexo(db, buffer, alvos = {}) {
  const pasta = fs.mkdtempSync(path.join(os.tmpdir(), 'hajan-fat-'));
  try {
    const arquivo = path.join(pasta, 'faturamento.xlsx');
    fs.writeFileSync(arquivo, buffer);
    const lido = parseFaturamentoFile(arquivo, alvos);
    if (!lido.ok) return { guardadas: 0, motivo: lido.reason };
    guardarInstrucoesDoRelatorio(db, lido.groups);
    return { guardadas: lido.groups.length };
  } catch (erro) {
    return { guardadas: 0, motivo: erro.message };
  } finally {
    fs.rmSync(pasta, { recursive: true, force: true });
  }
}
