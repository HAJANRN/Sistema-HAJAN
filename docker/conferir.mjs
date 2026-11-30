/**
 * Conferência antes de abrir o servidor no container (Render, Railway ou outro).
 *
 * Para com uma mensagem clara em vez de subir um sistema vazio ou sem proteção:
 *  - o banco unificado precisa estar no disco persistente, íntegro e com as tabelas do Emissor;
 *  - o login precisa estar configurado: modo Firebase, ou o hash scrypt da senha do escritório
 *    em FRIBOI_SENHA_ARQUIVO (senha em texto puro na variável FRIBOI_SENHA não é aceita aqui);
 *  - a pasta de dados precisa aceitar escrita.
 *
 * Modo de carga: quando falta o banco ou o arquivo da senha e FRIBOI_TOKEN_CARGA está definido
 * (32+ caracteres), em vez de sair o container fica esperando os dois arquivos na porta do serviço:
 *   POST /carga/banco  (corpo: o hajan.db)          cabeçalho x-token-carga: <token>
 *   POST /carga/senha  (corpo: a linha scrypt$...)  cabeçalho x-token-carga: <token>
 * Cada arquivo é validado antes de ser gravado. Com tudo certo, a conferência termina e o servidor
 * abre normalmente. Depois da carga, apague FRIBOI_TOKEN_CARGA das variáveis do serviço.
 */
import { timingSafeEqual } from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const dados = process.env.FRIBOI_DATA_DIR ?? '/data';
const banco = process.env.FRIBOI_DB ?? path.join(dados, 'hajan.db');
const modoFirebase = process.env.FRIBOI_AUTH === 'firebase';
const arquivoSenha = process.env.FRIBOI_SENHA_ARQUIVO;
const EXIGIDAS = ['orders', 'deliveries', 'emissor_clientes', 'emissor_produtos', 'emissor_unidades_carregamento'];
const MAX_BANCO = 512 * 1024 * 1024;

/** Problema do arquivo de banco em `arquivo`, ou null quando está bom. */
function problemaDoBanco(arquivo) {
  if (!fs.existsSync(arquivo) || fs.statSync(arquivo).size === 0) {
    return (
      `Banco não encontrado em ${arquivo}.\n` +
      'Copie uma cópia validada do data/hajan.db do escritório para o disco persistente antes do primeiro início.'
    );
  }
  let db;
  try {
    db = new DatabaseSync(arquivo, { readOnly: true });
    const integridade = db.prepare('PRAGMA integrity_check').get()?.integrity_check;
    const tabelas = new Set(
      db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all().map((linha) => linha.name),
    );
    const faltando = EXIGIDAS.filter((nome) => !tabelas.has(nome));
    if (integridade !== 'ok' || faltando.length) {
      return `Banco inválido ou incompleto em ${arquivo}: integridade=${integridade}, tabelas ausentes=${faltando.join(', ') || 'nenhuma'}`;
    }
    return null;
  } catch (erro) {
    return `Não consegui abrir o banco em ${arquivo}: ${erro.message}`;
  } finally {
    db?.close();
  }
}

/** Problema da configuração de login, ou null quando está boa. */
function problemaDoLogin() {
  if (modoFirebase) {
    return process.env.FRIBOI_FIREBASE_PROJETO ? null : 'Modo Firebase: defina FRIBOI_FIREBASE_PROJETO.';
  }
  if (process.env.FRIBOI_SENHA) {
    return 'Não use FRIBOI_SENHA (senha em texto puro) no servidor publicado; use só o arquivo com o hash.';
  }
  if (!process.env.FRIBOI_USUARIO || !arquivoSenha || !fs.existsSync(arquivoSenha)) {
    return 'Configure FRIBOI_USUARIO e o arquivo com o hash da senha em FRIBOI_SENHA_ARQUIVO (ou use FRIBOI_AUTH=firebase).';
  }
  if (!fs.readFileSync(arquivoSenha, 'utf8').trim().startsWith('scrypt$')) {
    return 'O arquivo de FRIBOI_SENHA_ARQUIVO não tem o formato scrypt esperado; use o senha-admin.txt do escritório.';
  }
  return null;
}

function problemaDeEscrita() {
  try {
    fs.mkdirSync(dados, { recursive: true });
    fs.accessSync(dados, fs.constants.W_OK);
    if (fs.existsSync(banco)) fs.accessSync(banco, fs.constants.W_OK);
    return null;
  } catch {
    return `Sem permissão de escrita em ${dados}: confira o disco persistente.`;
  }
}

const problemas = () => [problemaDeEscrita(), problemaDoBanco(banco), problemaDoLogin()].filter(Boolean);

const tokenCarga = process.env.FRIBOI_TOKEN_CARGA ?? '';
let pendentes = problemas();

if (!pendentes.length) {
  console.log(`Conferência ok: banco ${banco}, login ${modoFirebase ? 'Firebase' : 'senha do escritório'}.`);
  process.exit(0);
}

// a carga só resolve banco e senha; outros problemas (escrita, FRIBOI_SENHA, variáveis) param aqui
const resolvivelPorCarga =
  !problemaDeEscrita() &&
  !modoFirebase &&
  !process.env.FRIBOI_SENHA &&
  process.env.FRIBOI_USUARIO &&
  arquivoSenha &&
  path.resolve(arquivoSenha).startsWith(path.resolve(dados) + path.sep);

if (tokenCarga.length < 32 || !resolvivelPorCarga) {
  console.error(pendentes.join('\n'));
  if (tokenCarga && tokenCarga.length < 32) console.error('FRIBOI_TOKEN_CARGA precisa ter pelo menos 32 caracteres.');
  if (tokenCarga.length >= 32 && !resolvivelPorCarga) {
    console.error('Modo de carga exige FRIBOI_USUARIO e FRIBOI_SENHA_ARQUIVO dentro da pasta de dados.');
  }
  process.exit(1);
}

// ---------------------------------------------------------------- modo de carga

const tokenOk = (valor) => {
  const a = Buffer.from(String(valor ?? ''));
  const b = Buffer.from(tokenCarga);
  return a.length === b.length && timingSafeEqual(a, b);
};
let falhas = 0;

const responder = (res, status, corpo) => {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
  res.end(JSON.stringify(corpo));
};

/** Grava o corpo da requisição num arquivo temporário, com limite de tamanho. */
function receber(req, destino, limite) {
  return new Promise((ok, erro) => {
    let total = 0;
    const saida = fs.createWriteStream(destino);
    req.on('data', (parte) => {
      total += parte.length;
      if (total > limite) {
        req.destroy();
        saida.destroy();
        erro(new Error('arquivo grande demais'));
      }
    });
    req.pipe(saida);
    saida.on('finish', () => ok(total));
    saida.on('error', erro);
    req.on('error', erro);
  });
}

const servidor = http.createServer(async (req, res) => {
  const url = new URL(req.url ?? '/', 'http://local');
  if (req.method === 'GET' && url.pathname === '/api/health') {
    return responder(res, 200, { ok: true, aguardandoCarga: true, pendentes });
  }
  if (req.method !== 'POST' || !['/carga/banco', '/carga/senha'].includes(url.pathname)) {
    return responder(res, 404, { error: 'aguardando a carga do banco e da senha' });
  }
  if (!tokenOk(req.headers['x-token-carga'])) {
    falhas += 1;
    if (falhas >= 10) {
      console.error('Muitas tentativas com token errado: encerrando o modo de carga.');
      responder(res, 403, { error: 'token inválido' });
      return setTimeout(() => process.exit(1), 100);
    }
    return responder(res, 403, { error: 'token inválido' });
  }

  const temporario = path.join(dados, `.carga-${Date.now()}.tmp`);
  try {
    if (url.pathname === '/carga/banco') {
      await receber(req, temporario, MAX_BANCO);
      const problema = problemaDoBanco(temporario);
      if (problema) throw new Error(problema);
      fs.renameSync(temporario, banco);
      console.log(`Carga: banco recebido e validado em ${banco}.`);
    } else {
      await receber(req, temporario, 4096);
      const texto = fs.readFileSync(temporario, 'utf8').trim();
      if (!texto.startsWith('scrypt$') || texto.split('$').length !== 3) {
        throw new Error('o conteúdo não é um hash scrypt$… válido');
      }
      fs.writeFileSync(arquivoSenha, `${texto}\n`, { mode: 0o600 });
      fs.rmSync(temporario, { force: true });
      console.log(`Carga: hash da senha recebido em ${arquivoSenha}.`);
    }
  } catch (erro) {
    fs.rmSync(temporario, { force: true });
    return responder(res, 400, { error: erro.message });
  }

  pendentes = problemas();
  responder(res, 200, { recebido: url.pathname, pendentes });
  if (!pendentes.length) {
    console.log('Carga completa: conferência ok, abrindo o servidor.');
    // sai logo depois de responder: a porta fica livre para o servidor do sistema
    servidor.close();
    setTimeout(() => process.exit(0), 300);
  }
});

const porta = Number(process.env.PORT ?? 10000);
servidor.listen(porta, '0.0.0.0', () => {
  console.log(`Modo de carga: aguardando o banco e a senha na porta ${porta}.`);
  console.log(`Pendente: ${pendentes.join(' | ')}`);
});
