/**
 * Conferência antes de abrir o servidor no container (Render ou outro).
 *
 * Para com uma mensagem clara em vez de subir um sistema vazio ou sem proteção:
 *  - o banco unificado precisa estar no disco persistente, íntegro e com as tabelas do Emissor;
 *  - o login precisa estar configurado: modo Firebase, ou o hash scrypt da senha do escritório
 *    em FRIBOI_SENHA_ARQUIVO (senha em texto puro na variável FRIBOI_SENHA não é aceita aqui);
 *  - a pasta de dados precisa aceitar escrita.
 */
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const falhar = (mensagem) => {
  console.error(mensagem);
  process.exit(1);
};

const dados = process.env.FRIBOI_DATA_DIR ?? '/data';
const banco = process.env.FRIBOI_DB ?? path.join(dados, 'hajan.db');

if (!fs.existsSync(banco) || fs.statSync(banco).size === 0) {
  falhar(
    `Banco não encontrado em ${banco}.\n` +
      'Copie uma cópia validada do data/hajan.db do escritório para o disco persistente antes do primeiro início.',
  );
}

const db = new DatabaseSync(banco, { readOnly: true });
const integridade = db.prepare('PRAGMA integrity_check').get()?.integrity_check;
const tabelas = new Set(
  db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all().map((linha) => linha.name),
);
db.close();
const exigidas = ['orders', 'deliveries', 'emissor_clientes', 'emissor_produtos', 'emissor_unidades_carregamento'];
const faltando = exigidas.filter((nome) => !tabelas.has(nome));
if (integridade !== 'ok' || faltando.length) {
  falhar(`Banco inválido ou incompleto em ${banco}: integridade=${integridade}, tabelas ausentes=${faltando.join(', ') || 'nenhuma'}`);
}

if (process.env.FRIBOI_AUTH === 'firebase') {
  if (!process.env.FRIBOI_FIREBASE_PROJETO) falhar('Modo Firebase: defina FRIBOI_FIREBASE_PROJETO.');
} else {
  const arquivo = process.env.FRIBOI_SENHA_ARQUIVO;
  if (!process.env.FRIBOI_USUARIO || !arquivo || !fs.existsSync(arquivo)) {
    falhar('Configure FRIBOI_USUARIO e o arquivo com o hash da senha em FRIBOI_SENHA_ARQUIVO (ou use FRIBOI_AUTH=firebase).');
  }
  if (!fs.readFileSync(arquivo, 'utf8').trim().startsWith('scrypt$')) {
    falhar('O arquivo de FRIBOI_SENHA_ARQUIVO não tem o formato scrypt esperado; use o senha-admin.txt do escritório.');
  }
  if (process.env.FRIBOI_SENHA) {
    falhar('Não use FRIBOI_SENHA (senha em texto puro) no servidor publicado; use só o arquivo com o hash.');
  }
}

try {
  fs.accessSync(banco, fs.constants.W_OK);
  fs.accessSync(dados, fs.constants.W_OK);
} catch {
  falhar(`Sem permissão de escrita em ${dados}: confira o disco persistente.`);
}

console.log(`Conferência ok: banco ${banco}, login ${process.env.FRIBOI_AUTH === 'firebase' ? 'Firebase' : 'senha do escritório'}.`);
