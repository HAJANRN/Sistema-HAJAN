import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { randomBytes } from 'node:crypto';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));

export const ROOT = path.resolve(here, '..');

const NET_ROOT = process.env.FRIBOI_NET_ROOT ?? 'S:\\FRIBOI\\zzz Gestão Pedidos';
const PEDIDOS_ROOT = process.env.FRIBOI_PEDIDOS_ROOT ?? 'S:\\FRIBOI\\Pedidos';

const splitDirs = (value) =>
  value
    ? value
        .split(';')
        .map((p) => p.trim())
        .filter(Boolean)
    : null;

export const XLSX_DIRS = splitDirs(process.env.FRIBOI_XLSX_DIRS) ?? [
  path.join(NET_ROOT, '@ Acompanhamento Pedido CXS'),
  path.join(NET_ROOT, '@@ ResumoSemanal CXS'),
  path.join(NET_ROOT, '@@ ResumoSemanal PÇS'),
  path.join(PEDIDOS_ROOT, 'CHQ'),
];

/**
 * Pasta local (nesta máquina) do PDF do pedido: é de onde o download serve o arquivo, porque a
 * pasta de rede pode estar fora do ar na hora do GET. Nos testes aponta para um diretório
 * temporário, para a suíte não espalhar PDFs dentro do repositório.
 */
export const PDF_LOCAL_DIR = process.env.FRIBOI_PDF_LOCAL_DIR ?? path.join(ROOT, 'pedidos-pdf');

export const PDF_DIRS = splitDirs(process.env.FRIBOI_PDF_DIRS) ?? [
  path.join(NET_ROOT, 'Pedidos Ped+'),
  PDF_LOCAL_DIR,
];

/** Pasta onde o ERP exporta "CARTEIRA DE TERCEIRO*.xlsx". */
export const CARTEIRA_DIR = process.env.FRIBOI_CARTEIRA_DIR ?? 'S:\\FRIBOI\\financeiro\\carteira clientes';

/**
 * Importação JBS no Novo pedido: pastas olhadas para achar o próximo nº da série (as mesmas do
 * Emissor Local) e a das planilhas de anotações CXS, que contam como pedido já gerado.
 */
export const ANOTACOES_CXS_DIR =
  process.env.FRIBOI_ANOTACOES_CXS_DIR ?? path.join(NET_ROOT, '@ Acompanhamento Pedido CXS');
export const NUMERACAO_DIRS = splitDirs(process.env.FRIBOI_NUMERACAO_DIRS) ?? [
  ...PDF_DIRS,
  ANOTACOES_CXS_DIR,
  path.join(NET_ROOT, '@@ ResumoSemanal PÇS'),
  path.join(NET_ROOT, 'Texto Dados Faturamento'),
  path.join(PEDIDOS_ROOT, 'CHQ'),
];

/** Clone em JSON ao lado dos PDFs, para quando o banco não tiver o pedido. */
export const CLONES_DIR = process.env.FRIBOI_CLONES_DIR ?? path.join(NET_ROOT, 'Pedidos Ped+', '_clone_data');

/** Média de compras por cliente (JSON exportado pela análise de crédito); ausente = regra de média omitida. */
export const CREDITO_JSON =
  process.env.FRIBOI_CREDITO_JSON ?? path.join(ROOT, 'credito', 'decisao_credito.json');

/** Faturamento do ERP: só leitura, usado para mostrar as NFs e o valor de cada pedido. */
export const FATURAMENTO_DIRS = splitDirs(process.env.FRIBOI_FATURAMENTO_DIRS) ?? [
  path.join(NET_ROOT, 'Dados de faturamento'),
];

/**
 * Pasta dos dados que o sistema grava (banco, fila de anexos, backups, chave e senha). No PC é
 * <projeto>/data; no container aponta para o disco persistente (ex.: /data no Render).
 */
export const DATA_DIR = process.env.FRIBOI_DATA_DIR ?? path.join(ROOT, 'data');

/** Modelo da planilha do formulário de prorrogação (enviado pela administração; fica só no servidor). */
export const MODELO_PRORROGACAO =
  process.env.FRIBOI_MODELO_PRORROGACAO ?? path.join(DATA_DIR, 'modelo-formulario-prorrogacao.xlsx');

/**
 * Banco único do sistema (Acompanhamento + Emissor). Enquanto a unificação não é
 * aplicada na máquina, cai no banco antigo do Acompanhamento.
 */
const bancoUnificado = path.join(DATA_DIR, 'hajan.db');
const bancoPadrao = fs.existsSync(bancoUnificado)
  ? bancoUnificado
  : path.join(DATA_DIR, 'expedicao.db');

export const DB_FILE = process.env.FRIBOI_DB ?? bancoPadrao;
export const DIST_DIR = path.join(ROOT, 'dist');
export const PORT = Number(process.env.PORT ?? 8787);
export const HOST = process.env.FRIBOI_HOST ?? '0.0.0.0';
export const POLL_INTERVAL = Number(process.env.FRIBOI_POLL_MS ?? 15000);

/** Pasta de relatórios onde as anomalias são arquivadas (criamos arquivos novos, nunca editamos os existentes). */
export const ANEXO_ROOT = process.env.FRIBOI_ANEXO_ROOT ?? 'S:\\FRIBOI\\infos relatorios';
export const SPOOL_DIR = path.join(DATA_DIR, 'anexos-fila');
export const ANEXO_MAX_BYTES = Number(process.env.FRIBOI_ANEXO_MAX ?? 25 * 1024 * 1024);

/** Snapshots do banco antes de cada importação (mantém os 10 mais recentes). */
export const BACKUP_DIR = process.env.FRIBOI_BACKUP_DIR ?? path.join(DATA_DIR, 'backups');

/**
 * Chave do acesso de fora (rede privada). Pode vir da variável de ambiente; sem ela geramos uma
 * na primeira execução e guardamos em data/chave-visita.txt, para o link continuar válido depois de
 * reiniciar o servidor.
 */
export const VISITA_CHAVE_ARQUIVO = path.join(DATA_DIR, 'chave-visita.txt');

function chaveVisita() {
  if (process.env.FRIBOI_TOKEN_VISITA) return process.env.FRIBOI_TOKEN_VISITA;
  try {
    const guardada = fs.readFileSync(VISITA_CHAVE_ARQUIVO, 'utf8').trim();
    if (guardada) return guardada;
  } catch {
    // ainda não existe
  }
  const nova = randomBytes(24).toString('hex');
  try {
    fs.mkdirSync(path.dirname(VISITA_CHAVE_ARQUIVO), { recursive: true });
    fs.writeFileSync(VISITA_CHAVE_ARQUIVO, `${nova}\n`);
  } catch {
    console.warn('não consegui guardar a chave de visita em data/chave-visita.txt');
  }
  return nova;
}

export const VISITA_TOKEN = chaveVisita();

/**
 * Regra do túnel Tailscale do escritório (endereços 100.64/10 exigem o link de visita). Em container
 * (Render, Railway) a rede interna da plataforma usa essa mesma faixa, e todo acesso seria negado:
 * lá a regra fica desligada com FRIBOI_TUNEL_TAILSCALE=off e vale só o login.
 */
export const TUNEL_TAILSCALE = process.env.FRIBOI_TUNEL_TAILSCALE !== 'off';

/**
 * Atrás do proxy da nuvem (Railway): confia em um salto para enxergar o IP real do visitante e
 * marca os cookies como Secure. Só o texto '1' liga; na rede do escritório (HTTP puro) fica desligado.
 */
export const PROXY_CONFIAVEL = process.env.FRIBOI_PROXY_CONFIAVEL === '1';
export const VISITA_DIAS = Number(process.env.FRIBOI_VISITA_DIAS ?? 30);

/**
 * Senha da área administrativa (importação, ajustes, servidor). Guardamos só o hash (scrypt$…).
 * FRIBOI_SENHA_ARQUIVO aponta para um arquivo montado de fora (ex.: Secret File do Render).
 */
export const SENHA_ARQUIVO =
  process.env.FRIBOI_SENHA_ARQUIVO ?? path.join(DATA_DIR, 'senha-admin.txt');
export const SENHA_AMBIENTE = process.env.FRIBOI_SENHA ?? '';
export const USUARIO_AMBIENTE = process.env.FRIBOI_USUARIO ?? 'admin';
/**
 * Horas vindas do ambiente: só vale número finito maior que zero; qualquer outra coisa (vazio, "2h",
 * 0, negativo, NaN) volta ao padrão, com um aviso, para um erro de digitação não derrubar a sessão.
 */
export function horasDoAmbiente(nome, padrao, ambiente = process.env) {
  const bruto = ambiente[nome];
  if (bruto === undefined) return padrao;
  const horas = bruto.trim() === '' ? Number.NaN : Number(bruto);
  if (Number.isFinite(horas) && horas > 0) return horas;
  console.warn(`${nome} precisa ser um número maior que zero; usando ${padrao}`);
  return padrao;
}

/**
 * Milissegundos vindos do ambiente: ausente ou inválido (vazio, texto, 0, negativo) volta ao padrão;
 * número válido é preso entre o mínimo e o máximo (o setInterval do Node trata valores enormes como 1 ms).
 */
export function milissegundosDoAmbiente(nome, padrao, minimo, maximo, ambiente = process.env) {
  const bruto = ambiente[nome];
  if (bruto === undefined) return padrao;
  const valor = bruto.trim() === '' ? Number.NaN : Number(bruto);
  if (!Number.isFinite(valor) || valor <= 0) {
    console.warn(`${nome} precisa ser um número de milissegundos maior que zero; usando ${padrao}`);
    return padrao;
  }
  return Math.min(maximo, Math.max(minimo, valor));
}

/** Caixa do Gmail lida para avisar quando respondem uma prorrogação (senha de app, nunca a senha da conta). */
export const GMAIL_USUARIO = (process.env.FRIBOI_GMAIL_USUARIO ?? '').trim();
/** Opcional: só respostas destes endereços ou domínios contam (lista separada por vírgula). */
export const listaDoAmbiente = (valor) =>
  String(valor ?? '')
    .split(',')
    .map((item) => item.trim().toLowerCase())
    .filter(Boolean);
export const GMAIL_REMETENTES = listaDoAmbiente(process.env.FRIBOI_GMAIL_REMETENTES);
/** Contas da equipe que mandam CE à JBS (endereços ou @domínios, separados por vírgula); sem isto só a própria caixa conta. */
export const GMAIL_EQUIPE = listaDoAmbiente(process.env.FRIBOI_GMAIL_EQUIPE);
export const GMAIL_SENHA_APP = process.env.FRIBOI_GMAIL_SENHA_APP ?? '';
/** Contas que mandam pedidos de abatimento à JBS, além da própria caixa. */
export const GMAIL_ABATIMENTO_REMETENTES = listaDoAmbiente(
  process.env.FRIBOI_GMAIL_ABATIMENTO_REMETENTES ?? 'hajan.rn@gmail.com,hajan.rn.comercial1@gmail.com',
);
/** Endereço de quem manda a tabela de preços; vazio = qualquer remetente @friboi.com.br autenticado. */
export const GMAIL_PRECOS_REMETENTE = (process.env.FRIBOI_GMAIL_PRECOS_REMETENTE ?? '').trim().toLowerCase();
export const GMAIL_INTERVALO_MS = milissegundosDoAmbiente('FRIBOI_GMAIL_INTERVALO_MS', 300000, 60000, 3600000);

export const ADMIN_HORAS = horasDoAmbiente('FRIBOI_SESSAO_ADMIN_HORAS', 12);
export const SESSAO_OCIOSA_HORAS = horasDoAmbiente('FRIBOI_SESSAO_OCIOSA_HORAS', 2);

/**
 * Como as pessoas entram: 'senha' (senha única do escritório, o padrão) ou 'firebase' (uma conta
 * por pessoa no Firebase Authentication, com o papel numa custom claim `papel`).
 */
export const AUTH_MODO = process.env.FRIBOI_AUTH === 'firebase' ? 'firebase' : 'senha';
/** Projeto do Firebase cujos tokens o servidor aceita (no emulador, um id "demo-…"). */
export const FIREBASE_PROJETO = process.env.FRIBOI_FIREBASE_PROJETO ?? 'sistema-hajan';

/** Endereço que as outras máquinas da rede usam para chegar neste servidor. */
const rangePrivada = (ip) =>
  /^10\./.test(ip) || /^192\.168\./.test(ip) || /^172\.(1[6-9]|2\d|3[01])\./.test(ip);

export function lanUrl() {
  const adapters = Object.values(os.networkInterfaces())
    .flat()
    .filter((item) => item && !item.internal && item.family === 'IPv4');
  // o túnel (100.64/10) não é a rede do escritório: link LAN continua apontando para o adaptador físico
  const fisicas = adapters.filter(
    (item) => !/^100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\./.test(item.address),
  );
  const adapter = fisicas.find((item) => rangePrivada(item.address)) ?? fisicas[0] ?? adapters[0];
  return adapter ? `http://${adapter.address}:${PORT}` : null;
}

/** Endereços do túnel, para o painel mostrar o link que a pessoa de fora deve usar. */
export function tunnelUrl() {
  const adapter = Object.values(os.networkInterfaces())
    .flat()
    .find(
      (item) => item && !item.internal && item.family === 'IPv4' && /^100\./.test(item.address),
    );
  return adapter ? `http://${adapter.address}:${PORT}` : null;
}
