// Sobe uma cópia do sistema só para fotografar: banco vazio, pastas temporárias, sem S:, Gmail ou Drive.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';
import { marcarSenhaAtualizada, prepararUsuarios } from '../../server/usuarios/usuarios.js';

const RAIZ = fileURLToPath(new URL('../..', import.meta.url));
/** Banco do PC do escritório, lido só para copiar a estrutura das tabelas (nenhuma linha). */
const BANCO_MODELO =
  process.env.HAJAN_BANCO_MODELO ?? path.join(os.homedir(), 'Desktop', 'sistemas_Hajan', 'data', 'hajan.db');
const SENHA_MESTRE = 'Demo-Manual-Mestre-7931';
const SENHA_CONTAS = 'Demo-Conta-Exemplo-4826';

export const CONTAS = {
  administracao: { usuario: 'ana.adm', nome: 'Ana Exemplo', senha: SENHA_CONTAS },
  logistica: { usuario: 'leo.log', nome: 'Leo Exemplo', senha: SENHA_CONTAS },
  vendas: { usuario: 'vera.vendas', nome: 'Vera Exemplo', senha: SENHA_CONTAS },
};
/** Conta recém-criada, para fotografar a troca de senha do primeiro acesso. */
export const CONTA_NOVA = { usuario: 'nina.nova', nome: 'Nina Exemplo', senha: SENHA_CONTAS, papel: 'logistica' };

function copiarEstrutura(origem, destino) {
  const de = new DatabaseSync(origem, { readOnly: true });
  const para = new DatabaseSync(destino);
  try {
    const itens = de
      .prepare("select sql from sqlite_master where sql is not null and name not like 'sqlite_%' order by type = 'table' desc")
      .all();
    for (const { sql } of itens) para.exec(sql);
    // Sem esta linha o sistema trata a senha mestre como vencida e não deixa criar contas.
    prepararUsuarios(para);
    marcarSenhaAtualizada(para, null);
  } finally {
    de.close();
    para.close();
  }
}

const portaLivre = () =>
  new Promise((resolve) => {
    const sonda = net.createServer().listen(0, '127.0.0.1', () => {
      const { port } = sonda.address();
      sonda.close(() => resolve(port));
    });
  });

export async function iniciarDemo() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hajan-demo-'));
  const pasta = (nome) => {
    const caminho = path.join(dir, nome);
    fs.mkdirSync(caminho, { recursive: true });
    return caminho;
  };
  const banco = path.join(dir, 'hajan.db');
  copiarEstrutura(BANCO_MODELO, banco);
  const porta = await portaLivre();
  const url = `http://127.0.0.1:${porta}`;
  // Montado do zero: nada do ambiente desta máquina passa para o servidor.
  const ambiente = {
    SystemRoot: process.env.SystemRoot,
    PATH: process.env.PATH,
    TEMP: dir,
    TMP: dir,
    PORT: String(porta),
    FRIBOI_HOST: '127.0.0.1',
    FRIBOI_DB: banco,
    FRIBOI_DATA_DIR: dir,
    FRIBOI_SENHA: SENHA_MESTRE,
    FRIBOI_TUNEL_TAILSCALE: 'off',
    FRIBOI_NET_ROOT: pasta('rede'),
    FRIBOI_PEDIDOS_ROOT: pasta('pedidos'),
    FRIBOI_ANEXO_ROOT: pasta('relatorios'),
    FRIBOI_PDF_LOCAL_DIR: pasta('pdfs'),
    FRIBOI_PDF_DIRS: pasta('pdfs'),
    FRIBOI_CLONES_DIR: pasta('clones'),
    FRIBOI_CARTEIRA_DIR: pasta('carteira'),
    FRIBOI_XLSX_DIRS: pasta('planilhas'),
    FRIBOI_FATURAMENTO_DIRS: pasta('faturamento'),
    FRIBOI_CREDITO_JSON: path.join(dir, 'credito.json'), // sem isto leria o crédito real do projeto
  };
  let saida = '';
  const servidor = spawn(process.execPath, [path.join(RAIZ, 'server', 'index.js')], { env: ambiente });
  servidor.stdout.on('data', (d) => (saida = (saida + d).slice(-2000)));
  servidor.stderr.on('data', (d) => (saida = (saida + d).slice(-2000)));

  const parar = async () => {
    if (servidor.exitCode === null) {
      const saiu = new Promise((resolve) => servidor.once('exit', resolve));
      servidor.kill();
      await saiu;
    }
    fs.rmSync(dir, { recursive: true, force: true });
  };

  const chamar = (rota, corpo, cookie = '') =>
    fetch(url + rota, { method: 'POST', headers: { 'content-type': 'application/json', cookie }, body: JSON.stringify(corpo) });
  const logar = async (usuario, senha) => {
    const resposta = await chamar('/api/entrada', { usuario, senha });
    if (!resposta.ok) throw new Error(`login de ${usuario} falhou: ${resposta.status}`);
    return String(resposta.headers.get('set-cookie')).split(';')[0];
  };

  try {
    let no_ar = false;
    for (let i = 0; i < 100 && !no_ar; i += 1) {
      no_ar = await fetch(`${url}/api/health`).then((r) => r.ok, () => false);
      if (!no_ar) await new Promise((resolve) => setTimeout(resolve, 100));
    }
    if (!no_ar) throw new Error(`a demonstração não subiu:\n${saida}`);
    const mestre = await logar('admin', SENHA_MESTRE);
    const criar = async (conta) => {
      const criada = await chamar('/api/usuarios', conta, mestre);
      if (criada.status !== 201) throw new Error(`não criou ${conta.usuario}: ${criada.status} ${await criada.text()}`);
    };
    for (const [papel, conta] of Object.entries(CONTAS)) await criar({ ...conta, papel });
    // Contas novas trocam a senha no primeiro acesso; as três do dia a dia já passaram por isso.
    const escrita = new DatabaseSync(banco);
    try {
      escrita.prepare('UPDATE usuarios SET senha_alterada_em = ?').run(new Date().toISOString());
    } finally {
      escrita.close();
    }
    await criar(CONTA_NOVA);
  } catch (erro) {
    await parar();
    throw erro;
  }

  return { url, dir, banco, ambiente, contas: CONTAS, entrar: (equipe) => logar(CONTAS[equipe].usuario, CONTAS[equipe].senha), parar };
}
