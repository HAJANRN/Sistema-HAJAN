/**
 * Relatório de uso do disco (só leitura): quanto ocupa cada tabela do banco, os backups e o resto da pasta
 * de dados. Serve para decidir o que limpar sem adivinhar. Nada aqui apaga nem altera arquivo.
 */
import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import { BACKUP_DIR, DATA_DIR, DB_FILE } from '../config.js';
import { gravar } from '../emissor/emissorBanco.js';

const LIMITE_ARQUIVOS = 5000;

/** Soma o tamanho de uma pasta (sem seguir links). */
export function tamanhoDaPasta(pasta, contados = { n: 0 }) {
  let total = 0;
  let entradas = [];
  try {
    entradas = fs.readdirSync(pasta, { withFileTypes: true });
  } catch {
    return 0;
  }
  for (const entrada of entradas) {
    if (++contados.n > LIMITE_ARQUIVOS) break;
    const caminho = path.join(pasta, entrada.name);
    try {
      if (entrada.isDirectory()) total += tamanhoDaPasta(caminho, contados);
      else if (entrada.isFile()) total += fs.statSync(caminho).size;
    } catch {
      // arquivo sumiu no meio da leitura
    }
  }
  return total;
}

/** Tamanho de cada tabela, somando os índices dela. Ordena da maior para a menor. */
export function tabelasDoBanco(db) {
  let paginas;
  try {
    paginas = db.prepare('SELECT name, SUM(pgsize) AS bytes FROM dbstat GROUP BY name').all();
  } catch {
    return [];
  }
  const dono = new Map(db.prepare("SELECT name, tbl_name FROM sqlite_master WHERE type IN ('table', 'index')").all().map((o) => [o.name, o.tbl_name]));
  const porTabela = new Map();
  for (const { name, bytes } of paginas) {
    const tabela = dono.get(name) ?? name;
    porTabela.set(tabela, (porTabela.get(tabela) ?? 0) + Number(bytes));
  }
  const linhas = [];
  for (const [tabela, bytes] of porTabela) {
    let registros = null;
    try {
      registros = Number(db.prepare(`SELECT COUNT(*) AS n FROM "${tabela.replace(/"/g, '""')}"`).get().n);
    } catch {
      // tabela virtual ou interna
    }
    linhas.push({ tabela, bytes, registros });
  }
  return linhas.sort((a, b) => b.bytes - a.bytes);
}

export function backupsDoDisco(pasta = BACKUP_DIR) {
  let nomes = [];
  try {
    nomes = fs.readdirSync(pasta);
  } catch {
    return [];
  }
  const lista = [];
  for (const nome of nomes) {
    try {
      const info = fs.statSync(path.join(pasta, nome));
      if (info.isFile()) lista.push({ nome, bytes: info.size, em: info.mtime.toISOString() });
    } catch {
      // sumiu
    }
  }
  return lista.sort((a, b) => b.em.localeCompare(a.em));
}

const tamanhoDe = (arquivo) => {
  try {
    return fs.statSync(arquivo).size;
  } catch {
    return 0;
  }
};

export function relatorioDeUso(db) {
  const backups = backupsDoDisco();
  const banco = tamanhoDe(DB_FILE);
  const wal = tamanhoDe(`${DB_FILE}-wal`) + tamanhoDe(`${DB_FILE}-shm`);
  const totalBackups = backups.reduce((soma, b) => soma + b.bytes, 0);
  const totalPasta = tamanhoDaPasta(DATA_DIR);
  let volume = null;
  try {
    const { blocks, bsize, bavail } = fs.statfsSync(DATA_DIR);
    volume = { total: blocks * bsize, livre: bavail * bsize };
  } catch {
    // sistema sem statfs
  }
  return {
    volume,
    pastaDeDados: totalPasta,
    banco,
    wal,
    backups: { total: totalBackups, quantidade: backups.length, lista: backups.slice(0, 30) },
    outros: Math.max(0, totalPasta - banco - wal - totalBackups),
    tabelas: tabelasDoBanco(db).slice(0, 25),
  };
}

export const router = express.Router();
router.get('/', (req, res) => {
  try {
    res.set('Cache-Control', 'no-store');
    res.json(relatorioDeUso(gravar()));
  } catch (erro) {
    console.error('uso do disco:', erro);
    res.status(500).json({ error: 'não consegui medir o uso do disco' });
  }
});
