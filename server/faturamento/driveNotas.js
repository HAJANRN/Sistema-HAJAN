/**
 * Notas fiscais da pasta do Google Drive ("NFs_Baixadas": uma subpasta por Inst. Filial, com o
 * XML e o DANFE de cada nota).
 *
 * O acesso é por uma conta de serviço do Google com leitura na pasta. Nada de pacote novo: o
 * token sai de um JWT assinado aqui (RS256) e as chamadas são REST com fetch. Sem as variáveis
 * abaixo o módulo fica desligado e as rotas só dizem que não está configurado.
 *
 * - FRIBOI_DRIVE_CREDENCIAIS: o JSON da chave da conta de serviço, ou o caminho do arquivo.
 * - FRIBOI_DRIVE_NOTAS_PASTA: id da pasta (o trecho depois de /folders/ no link).
 * - FRIBOI_DRIVE_INTERVALO_MIN: de quantos em quantos minutos procurar notas novas (padrão 15).
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import { cadastrosDasNotas } from '../cadastros/cadastrosDasNotas.js';
import { gravar } from '../emissor/emissorBanco.js';
import { chaveDeCasamento, decodificarChave, encontrarChave, lerDanfe, lerXmlNota } from '../parsers/notaFiscal.js';

const ESCOPO = 'https://www.googleapis.com/auth/drive.readonly';
const API = 'https://www.googleapis.com/drive/v3';
const META_DESDE = 'drive_notas_desde';

/** Lê as credenciais da conta de serviço (JSON direto na variável ou caminho de arquivo). */
export function lerCredenciais(valor = process.env.FRIBOI_DRIVE_CREDENCIAIS) {
  const bruto = String(valor ?? '').trim();
  if (!bruto) return null;
  let texto = bruto;
  if (!bruto.startsWith('{')) {
    if (!fs.existsSync(bruto)) throw new Error('arquivo de credenciais do Drive não encontrado');
    texto = fs.readFileSync(bruto, 'utf8');
  }
  const json = JSON.parse(texto);
  if (!json.client_email || !json.private_key) {
    throw new Error('credenciais do Drive sem client_email/private_key (use a chave JSON da conta de serviço)');
  }
  return { email: json.client_email, chave: json.private_key, tokenUri: json.token_uri || 'https://oauth2.googleapis.com/token' };
}

const base64url = (dados) => Buffer.from(dados).toString('base64url');

/** JWT assinado (RS256) que a conta de serviço troca por um token de acesso. */
export function montarJwt({ email, chave, tokenUri }, agora = Math.floor(Date.now() / 1000)) {
  const cabecalho = base64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const corpo = base64url(
    JSON.stringify({ iss: email, scope: ESCOPO, aud: tokenUri, iat: agora, exp: agora + 3600 }),
  );
  const assinatura = crypto.sign('RSA-SHA256', Buffer.from(`${cabecalho}.${corpo}`), chave).toString('base64url');
  return `${cabecalho}.${corpo}.${assinatura}`;
}

/** Placa que a JBS escreve nas informações complementares ("... PLACA BAG9E61"). */
export function placaDasObservacoes(texto) {
  const achado = /PLACA[:\s]+([A-Z]{3}-?\d[A-Z0-9]\d{2})\b/i.exec(String(texto ?? ''));
  return achado ? achado[1].replace('-', '').toUpperCase() : null;
}

/** Só os dígitos da Inst. Filial ("362.688" → "362688"). */
export const soDigitos = (texto) => String(texto ?? '').replace(/\D/g, '');

const TABELA = `CREATE TABLE IF NOT EXISTS notas_drive (
  chave TEXT PRIMARY KEY,
  numero TEXT,
  serie TEXT,
  casamento TEXT,
  inst_filial TEXT,
  pasta_id TEXT,
  emissao TEXT,
  natureza TEXT,
  destinatario TEXT,
  documento TEXT,
  cidade TEXT,
  uf TEXT,
  valor REAL,
  peso_liquido REAL,
  peso_bruto REAL,
  placa TEXT,
  situacao TEXT,
  xml_id TEXT,
  pdf_id TEXT,
  atualizado_em TEXT NOT NULL
)`;

/** Dados de transporte lidos do XML, acrescentados depois da tabela original. */
const COLUNAS_TRANSPORTE = [
  'transportadora', 'cpf_motorista', 'placa_veiculo', 'instrucao',
  'transp_cnpj', 'transp_ie', 'transp_cidade', 'transp_uf',
  'itens',
  'emit_cidade', 'emit_uf',
  'itens_valor',
];

/** Itens da nota em JSON [{codigo, quantidade}]: um por código (somados), sem código vazio nem quantidade 0. */
export function itensDaNota(itens) {
  const porCodigo = new Map();
  for (const item of itens ?? []) {
    const codigo = String(item?.codigo ?? '').trim();
    const quantidade = Number(item?.quantidade);
    if (!codigo || !(quantidade > 0)) continue;
    porCodigo.set(codigo, (porCodigo.get(codigo) ?? 0) + quantidade);
  }
  const arredonda = (n) => Math.round(n * 1000) / 1000;
  return JSON.stringify([...porCodigo].map(([codigo, quantidade]) => ({ codigo, quantidade: arredonda(quantidade) })));
}

/** Valor de cada produto na nota, {codigo: valor}: tirar um produto da anomalia desconta o dele. */
export function valoresDosItens(itens) {
  const porCodigo = {};
  for (const item of itens ?? []) {
    const codigo = String(item?.codigo ?? '').trim();
    const valor = Number(item?.valor);
    if (codigo && valor > 0) porCodigo[codigo] = Math.round(((porCodigo[codigo] ?? 0) + valor) * 100) / 100;
  }
  return JSON.stringify(porCodigo);
}

/** Cria as tabelas das notas do Drive no banco dado (idempotente). */
export function prepararTabelas(db) {
  db.exec(TABELA);
  const existentes = new Set(db.prepare('PRAGMA table_info(notas_drive)').all().map((c) => c.name));
  const faltando = COLUNAS_TRANSPORTE.filter((c) => !existentes.has(c));
  for (const coluna of faltando) db.exec(`ALTER TABLE notas_drive ADD COLUMN ${coluna} TEXT`);
  db.exec('CREATE INDEX IF NOT EXISTS notas_drive_casamento ON notas_drive (casamento)');
  db.exec('CREATE INDEX IF NOT EXISTS notas_drive_inst ON notas_drive (inst_filial)');
  db.exec('CREATE TABLE IF NOT EXISTS notas_drive_meta (chave TEXT PRIMARY KEY, valor TEXT)');
  // Colunas novas: a próxima sincronização relê todas as notas para preenchê-las.
  if (faltando.length && existentes.size) db.prepare('DELETE FROM notas_drive_meta WHERE chave = ?').run(META_DESDE);
  return db;
}

let tabelaPronta = false;
function banco() {
  const db = gravar();
  if (!tabelaPronta) {
    prepararTabelas(db);
    tabelaPronta = true;
  }
  return db;
}

const lerMeta = (db, chave) => db.prepare('SELECT valor FROM notas_drive_meta WHERE chave = ?').get(chave)?.valor ?? null;
const gravarMeta = (db, chave, valor) =>
  db
    .prepare('INSERT INTO notas_drive_meta (chave, valor) VALUES (?, ?) ON CONFLICT(chave) DO UPDATE SET valor = excluded.valor')
    .run(chave, String(valor));

/**
 * Cliente da API do Drive. `fetch` e o relógio entram por parâmetro para os testes não saírem
 * para a internet.
 */
export function criarCliente(credenciais, { buscar = fetch, agora = () => Date.now() } = {}) {
  let token = null;
  let expiraEm = 0;

  async function tokenDeAcesso() {
    if (token && agora() < expiraEm - 60_000) return token;
    const resposta = await buscar(credenciais.tokenUri, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
        assertion: montarJwt(credenciais, Math.floor(agora() / 1000)),
      }),
    });
    const dados = await resposta.json().catch(() => ({}));
    if (!resposta.ok || !dados.access_token) {
      throw new Error(`o Google recusou a conta de serviço (${dados.error_description ?? dados.error ?? resposta.status})`);
    }
    token = dados.access_token;
    expiraEm = agora() + Number(dados.expires_in ?? 3600) * 1000;
    return token;
  }

  async function chamar(caminho, parametros = {}) {
    const url = new URL(`${API}${caminho}`);
    for (const [nome, valor] of Object.entries(parametros)) url.searchParams.set(nome, String(valor));
    const resposta = await buscar(url, { headers: { Authorization: `Bearer ${await tokenDeAcesso()}` } });
    if (!resposta.ok) {
      const erro = await resposta.json().catch(() => ({}));
      const motivo = erro?.error?.message ?? resposta.status;
      throw Object.assign(new Error(`Drive respondeu ${resposta.status}: ${motivo}`), { status: resposta.status });
    }
    return resposta;
  }

  async function* listar(filtro, campos) {
    let pagina;
    do {
      const resposta = await chamar('/files', {
        q: filtro,
        fields: `nextPageToken,${campos}`,
        pageSize: 1000,
        includeItemsFromAllDrives: true,
        supportsAllDrives: true,
        ...(pagina ? { pageToken: pagina } : {}),
      });
      const dados = await resposta.json();
      yield* dados.files ?? [];
      pagina = dados.nextPageToken;
    } while (pagina);
  }

  return {
    async pasta(id) {
      const resposta = await chamar(`/files/${encodeURIComponent(id)}`, {
        fields: 'id,name,parents,mimeType',
        supportsAllDrives: true,
      });
      return resposta.json();
    },
    /** Subpastas diretas da pasta (uma por Inst. Filial), todas as páginas. */
    async *subpastas(id) {
      yield* listar(`'${id}' in parents and trashed = false and mimeType = 'application/vnd.google-apps.folder'`, 'files(id,name)');
    },
    /**
     * Arquivos XML/PDF dentro destas pastas, criados ou alterados depois de `desde` (ISO).
     * A busca é por pasta porque a busca geral do Drive não devolve tudo o que a conta enxerga
     * só por herança do compartilhamento da pasta de cima.
     */
    async *arquivosEm(ids, desde) {
      const filtro = [
        `(${ids.map((id) => `'${id}' in parents`).join(' or ')})`,
        'trashed = false',
        "(mimeType = 'text/xml' or mimeType = 'application/xml' or mimeType = 'application/pdf')",
        desde ? `(modifiedTime > '${desde}' or createdTime > '${desde}')` : null,
      ]
        .filter(Boolean)
        .join(' and ');
      yield* listar(filtro, 'files(id,name,mimeType,parents,modifiedTime,createdTime,size)');
    },
    async baixar(id) {
      const resposta = await chamar(`/files/${encodeURIComponent(id)}`, { alt: 'media', supportsAllDrives: true });
      return Buffer.from(await resposta.arrayBuffer());
    },
  };
}

async function emParalelo(itens, limite, tarefa) {
  let proximo = 0;
  const trabalhador = async () => {
    while (proximo < itens.length) {
      const item = itens[proximo];
      proximo += 1;
      await tarefa(item);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limite, itens.length) }, trabalhador));
}

/**
 * Procura no Drive as notas alteradas desde a última vez, lê e guarda no banco. Devolve um resumo.
 * Só entram arquivos dentro da pasta configurada (direto nela ou numa subpasta dela).
 */
export async function sincronizarNotas(cliente, pastaRaiz, { db = banco(), log = () => {} } = {}) {
  const desde = lerMeta(db, META_DESDE);
  // Pasta → nome (o nome da subpasta é a Inst. Filial); a raiz não tem Inst. Filial.
  const pastas = new Map([[pastaRaiz, '']]);
  for await (const sub of cliente.subpastas(pastaRaiz)) pastas.set(sub.id, sub.name ?? '');

  const arquivos = [];
  let maisNovo = desde;
  const ids = [...pastas.keys()];
  // Várias pastas por consulta (o filtro tem limite de tamanho): ~20 consultas para 700 pastas.
  for (let i = 0; i < ids.length; i += 40) {
    for await (const arquivo of cliente.arquivosEm(ids.slice(i, i + 40), desde)) {
      arquivos.push(arquivo);
      for (const data of [arquivo.modifiedTime, arquivo.createdTime]) {
        if (data && (!maisNovo || data > maisNovo)) maisNovo = data;
      }
    }
  }

  const resumo = { vistos: arquivos.length, xml: 0, pdf: 0, ignorados: 0, erros: 0 };
  const agora = new Date().toISOString();
  const inserirXml = db.prepare(`
    INSERT INTO notas_drive (chave, numero, serie, casamento, inst_filial, pasta_id, emissao, natureza,
      destinatario, documento, cidade, uf, valor, peso_liquido, peso_bruto, placa, situacao, xml_id, atualizado_em,
      transportadora, cpf_motorista, placa_veiculo, instrucao, transp_cnpj, transp_ie, transp_cidade, transp_uf, itens,
      emit_cidade, emit_uf, itens_valor)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(chave) DO UPDATE SET numero = excluded.numero, serie = excluded.serie,
      casamento = excluded.casamento, inst_filial = excluded.inst_filial, pasta_id = excluded.pasta_id,
      emissao = excluded.emissao, natureza = excluded.natureza, destinatario = excluded.destinatario,
      documento = excluded.documento, cidade = excluded.cidade, uf = excluded.uf, valor = excluded.valor,
      peso_liquido = excluded.peso_liquido, peso_bruto = excluded.peso_bruto, placa = excluded.placa,
      situacao = CASE WHEN notas_drive.situacao = 'cancelada' THEN 'cancelada' ELSE excluded.situacao END,
      xml_id = excluded.xml_id, atualizado_em = excluded.atualizado_em,
      transportadora = excluded.transportadora, cpf_motorista = excluded.cpf_motorista,
      placa_veiculo = excluded.placa_veiculo, instrucao = excluded.instrucao,
      transp_cnpj = excluded.transp_cnpj, transp_ie = excluded.transp_ie,
      transp_cidade = excluded.transp_cidade, transp_uf = excluded.transp_uf,
      itens = excluded.itens, emit_cidade = excluded.emit_cidade, emit_uf = excluded.emit_uf,
      itens_valor = excluded.itens_valor`);
  const inserirPdf = db.prepare(`
    INSERT INTO notas_drive (chave, numero, serie, casamento, inst_filial, pasta_id, pdf_id, atualizado_em)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(chave) DO UPDATE SET pdf_id = excluded.pdf_id, atualizado_em = excluded.atualizado_em,
      inst_filial = COALESCE(notas_drive.inst_filial, excluded.inst_filial)`);
  const cancelar = db.prepare(`
    INSERT INTO notas_drive (chave, situacao, atualizado_em) VALUES (?, 'cancelada', ?)
    ON CONFLICT(chave) DO UPDATE SET situacao = 'cancelada', atualizado_em = excluded.atualizado_em`);

  await emParalelo(arquivos, 4, async (arquivo) => {
    try {
      const paiId = (arquivo.parents ?? []).find((id) => pastas.has(id));
      if (!paiId) {
        resumo.ignorados += 1;
        return;
      }
      const instFilial = soDigitos(pastas.get(paiId)) || null;
      const ehPdf = arquivo.mimeType === 'application/pdf' || /\.pdf$/i.test(arquivo.name);
      if (ehPdf) {
        // A chave vem no nome do DANFE; só baixa o PDF quando o nome não ajuda.
        let chave = encontrarChave(arquivo.name);
        let nota = null;
        if (!chave) {
          nota = await lerDanfe(await cliente.baixar(arquivo.id), { nome: arquivo.name });
          chave = nota.ok ? nota.chave : null;
        }
        if (!chave) {
          resumo.ignorados += 1;
          return;
        }
        const { numero, serie } = decodificarChave(chave);
        inserirPdf.run(chave, numero, serie, chaveDeCasamento(numero, serie), instFilial, paiId, arquivo.id, agora);
        resumo.pdf += 1;
        return;
      }
      const bytes = await cliente.baixar(arquivo.id);
      const nota = lerXmlNota(bytes);
      if (!nota.ok) {
        resumo.ignorados += 1;
        return;
      }
      if (nota.tipo === 'cancelamento') {
        cancelar.run(nota.chave, agora);
        resumo.xml += 1;
        return;
      }
      if (nota.tipo !== 'nfe') {
        resumo.ignorados += 1;
        return;
      }
      const texto = bytes.toString('utf8');
      // cidade de quem emitiu: diz de qual unidade a carga saiu
      const emitente = /<enderEmit>([\s\S]*?)<\/enderEmit>/.exec(texto)?.[1] ?? '';
      const complementar = /<infCpl>([\s\S]*?)<\/infCpl>/.exec(texto)?.[1] ?? '';
      inserirXml.run(
        nota.chave,
        nota.numero,
        nota.serie,
        nota.chaveDeCasamento,
        instFilial,
        paiId,
        nota.emissao ?? null,
        nota.naturezaOperacao ?? null,
        nota.destinatario?.nome ?? null,
        nota.destinatario?.documento ?? null,
        nota.destinatario?.cidade ?? null,
        nota.destinatario?.uf ?? null,
        nota.valor ?? null,
        nota.pesoLiquido ?? null,
        nota.pesoBruto ?? null,
        placaDasObservacoes(complementar),
        nota.autorizada === false ? 'nao_autorizada' : 'autorizada',
        arquivo.id,
        agora,
        nota.transportadora ?? null,
        soDigitos(nota.camposObservacao?.CPFMOTORISTA) || null,
        placaDasObservacoes(`PLACA ${nota.camposObservacao?.PLACA ?? ''}`),
        soDigitos(nota.camposObservacao?.NCDINSTRUCAO) || null,
        soDigitos(nota.transportadoraDados?.cnpj) || null,
        nota.transportadoraDados?.ie ?? null,
        nota.transportadoraDados?.cidade ?? null,
        nota.transportadoraDados?.uf ?? null,
        itensDaNota(nota.itens),
        /<xMun>([^<]*)<\/xMun>/.exec(emitente)?.[1] ?? null,
        /<UF>([^<]*)<\/UF>/.exec(emitente)?.[1] ?? null,
        valoresDosItens(nota.itens),
      );
      resumo.xml += 1;
    } catch (erro) {
      resumo.erros += 1;
      log(`nota ${arquivo.name}: ${erro.message}`);
    }
  });

  // Só avança a marca se nada falhou: com erro, a próxima rodada tenta os mesmos arquivos de novo.
  if (maisNovo && resumo.erros === 0) gravarMeta(db, META_DESDE, maisNovo);
  gravarMeta(db, 'drive_notas_ultima', agora);
  try {
    resumo.cadastros = cadastrosDasNotas(db, agora);
  } catch (erro) {
    log(`cadastros das notas: ${erro.message}`);
  }
  gravarMeta(db, 'drive_notas_resumo', JSON.stringify(resumo));
  return resumo;
}

/** Notas guardadas que casam com as NFs do faturamento (número-série) ou com a Inst. Filial. */
export function notasDoPedido({ casamentos = [], instFiliais = [] }, db = banco()) {
  const casar = [...new Set(casamentos.filter(Boolean))].slice(0, 200);
  const insts = [...new Set(instFiliais.map(soDigitos).filter((v) => v.length >= 4))].slice(0, 20);
  if (!casar.length && !insts.length) return [];
  const condicoes = [];
  const valores = [];
  if (casar.length) {
    condicoes.push(`casamento IN (${casar.map(() => '?').join(',')})`);
    valores.push(...casar);
  }
  if (insts.length) {
    condicoes.push(`inst_filial IN (${insts.map(() => '?').join(',')})`);
    valores.push(...insts);
  }
  return db
    .prepare(
      `SELECT chave, numero, serie, casamento, inst_filial AS instFilial, emissao, natureza, destinatario,
              documento, cidade, uf, valor, peso_liquido AS pesoLiquido, peso_bruto AS pesoBruto, placa,
              situacao, xml_id IS NOT NULL AS temXml, pdf_id IS NOT NULL AS temPdf
         FROM notas_drive WHERE ${condicoes.join(' OR ')}
        ORDER BY CAST(numero AS INTEGER)`,
    )
    .all(...valores)
    .map((nota) => ({ ...nota, temXml: Boolean(nota.temXml), temPdf: Boolean(nota.temPdf) }));
}

/**
 * Mapa casamento ("107096-1") → chave das notas que têm DANFE, para a tela transformar o número
 * da NF em link. Se o mesmo número tiver mais de uma nota, fica a autorizada mais recente.
 */
export function pdfsPorCasamento(db = banco()) {
  const mapa = {};
  const linhas = db
    .prepare(
      `SELECT casamento, chave FROM notas_drive
        WHERE pdf_id IS NOT NULL AND casamento IS NOT NULL
        ORDER BY situacao = 'cancelada' DESC, emissao`,
    )
    .all();
  for (const { casamento, chave } of linhas) mapa[casamento] = chave;
  return mapa;
}

export function arquivoDaNota(chave, formato, db = banco()) {
  const linha = db.prepare('SELECT xml_id, pdf_id, numero FROM notas_drive WHERE chave = ?').get(chave);
  if (!linha) return null;
  const id = formato === 'pdf' ? linha.pdf_id : linha.xml_id;
  return id ? { id, numero: linha.numero } : null;
}

// ---------------------------------------------------------------------------
// Estado do serviço (uma instância por servidor)
// ---------------------------------------------------------------------------

const estado = { configurado: false, sincronizando: false, erro: null, cliente: null, pasta: null, aposSincronizar: null };

export function iniciarNotasDrive({ log = console.log, aposSincronizar = null } = {}) {
  estado.aposSincronizar = aposSincronizar;
  // mesmo sem o Drive ligado: Cargas lê estas colunas, e um banco antigo não as tem
  try {
    banco();
  } catch (erro) {
    log(`notas do Drive: ${erro.message}`);
  }
  try {
    const credenciais = lerCredenciais();
    const pasta = String(process.env.FRIBOI_DRIVE_NOTAS_PASTA ?? '').trim();
    if (!credenciais || !pasta) return;
    estado.configurado = true;
    estado.pasta = pasta;
    estado.email = credenciais.email;
    estado.cliente = criarCliente(credenciais);
  } catch (erro) {
    estado.erro = erro.message;
    log(`notas do Drive: ${erro.message}`);
    return;
  }
  const minutos = Math.max(5, Number(process.env.FRIBOI_DRIVE_INTERVALO_MIN) || 15);
  const rodar = () => sincronizarAgora({ log }).catch(() => {});
  setTimeout(rodar, 5_000).unref();
  setInterval(rodar, minutos * 60_000).unref();
}

export async function sincronizarAgora({ log = console.log } = {}) {
  if (!estado.configurado) throw Object.assign(new Error('notas do Drive não configuradas neste servidor'), { status: 400 });
  if (estado.sincronizando) return null;
  estado.sincronizando = true;
  try {
    const resumo = await sincronizarNotas(estado.cliente, estado.pasta, { log });
    estado.erro = null;
    try {
      estado.aposSincronizar?.(resumo);
    } catch (erro) {
      log(`notas do Drive: falha ao preencher pedidos: ${erro.message}`);
    }
    if (resumo.vistos) log(`notas do Drive: ${resumo.xml} XML, ${resumo.pdf} DANFE, ${resumo.erros} com erro`);
    return resumo;
  } catch (erro) {
    estado.erro = erro.message;
    log(`notas do Drive: ${erro.message}`);
    throw erro;
  } finally {
    estado.sincronizando = false;
  }
}

export function situacaoNotasDrive() {
  if (!estado.configurado) return { configurado: false, erro: estado.erro };
  let total = 0;
  let ultima = null;
  let resumo = null;
  try {
    const db = banco();
    total = db.prepare('SELECT COUNT(*) AS n FROM notas_drive').get().n;
    ultima = lerMeta(db, 'drive_notas_ultima');
    resumo = JSON.parse(lerMeta(db, 'drive_notas_resumo') ?? 'null');
  } catch {
    // banco indisponível: mostra só o estado em memória
  }
  return {
    configurado: true,
    contaServico: estado.email,
    sincronizando: estado.sincronizando,
    erro: estado.erro,
    total,
    ultima,
    resumo,
  };
}

export const clienteDrive = () => estado.cliente;

const LIMITE_HISTORICO = 300;
const DATA_ISO = /^\d{4}-\d{2}-\d{2}$/;
const distintos = (valores) => [...new Set(valores.filter(Boolean))];
const formatarCpf = (cpf) => cpf.replace(/^(\d{3})(\d{3})(\d{3})(\d{2})$/, '$1.$2.$3-$4');
const semAcento = (texto) => String(texto ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

/** CPF (só dígitos) → nome, pelo cadastro de motoristas; vazio se o cadastro não existir. */
function nomesDosMotoristas(db) {
  try {
    const linhas = db.prepare('SELECT nome, cpf FROM cad_motoristas').all();
    return new Map(linhas.map((m) => [soDigitos(m.cpf), m.nome]));
  } catch {
    return new Map();
  }
}

/** Placas (veículo e a das observações), transportadoras e motoristas de um grupo de notas. */
function resumoTransporte(notas, nomes) {
  return {
    placas: distintos(notas.flatMap((n) => [n.placa_veiculo, n.placa])),
    transportadoras: distintos(notas.map((n) => n.transportadora)),
    motoristas: distintos(notas.map((n) => n.cpf_motorista)).map((cpf) => nomes.get(cpf) ?? `CPF ${formatarCpf(cpf)}`),
  };
}

const LIMITE_FILIAIS = 200;

/** Inst. Filial → placas, transportadoras e motoristas das notas (não canceladas) dela. */
export function transportePorInstFilial(instFiliais, db = banco()) {
  const insts = distintos(instFiliais.map(soDigitos)).slice(0, LIMITE_FILIAIS);
  if (!insts.length) return {};
  const notas = db
    .prepare(
      `SELECT inst_filial, placa, placa_veiculo, transportadora, cpf_motorista FROM notas_drive
        WHERE inst_filial IN (${insts.map(() => '?').join(',')}) AND COALESCE(situacao, '') <> 'cancelada'
        ORDER BY emissao`,
    )
    .all(...insts);
  const nomes = nomesDosMotoristas(db);
  const mapa = {};
  for (const inst of insts) {
    const doGrupo = notas.filter((n) => n.inst_filial === inst);
    if (doGrupo.length) mapa[inst] = resumoTransporte(doGrupo, nomes);
  }
  return mapa;
}

function validarData(valor, campo) {
  const data = String(valor ?? '').trim();
  if (data && !DATA_ISO.test(data)) throw Object.assign(new Error(`${campo}: use a data no formato AAAA-MM-DD`), { status: 400 });
  return data;
}

/**
 * Histórico de cargas montado das notas: uma carga por Inst. Filial, com data da primeira
 * emissão, placas, transportadoras, motoristas (nome do cadastro pelo CPF), notas, kg e valor.
 * Notas canceladas ficam de fora. Filtros: de/ate (AAAA-MM-DD) e busca em placa, transportadora,
 * motorista, Inst. Filial, instrução ou cliente.
 */
export function historicoCargas({ de, ate, q } = {}, db = banco()) {
  const inicio = validarData(de, 'de');
  const fim = validarData(ate, 'ate');
  const notas = db
    .prepare(
      `SELECT inst_filial, instrucao, substr(emissao, 1, 10) AS dia, destinatario, peso_liquido, valor,
              placa, placa_veiculo, transportadora, cpf_motorista
         FROM notas_drive
        WHERE inst_filial IS NOT NULL AND inst_filial <> '' AND emissao IS NOT NULL
          AND COALESCE(situacao, '') <> 'cancelada'
        ORDER BY emissao`,
    )
    .all();
  const nomes = nomesDosMotoristas(db);
  const cargas = new Map();
  for (const n of notas) {
    const carga = cargas.get(n.inst_filial) ?? { instFilial: n.inst_filial, notas: [] };
    carga.notas.push(n);
    cargas.set(n.inst_filial, carga);
  }
  const busca = semAcento(q).trim();
  const lista = [];
  for (const { instFilial, notas: doGrupo } of cargas.values()) {
    const transporte = resumoTransporte(doGrupo, nomes);
    const { motoristas } = transporte;
    const carga = {
      instFilial,
      instrucao: doGrupo.find((n) => n.instrucao)?.instrucao ?? null,
      data: doGrupo[0].dia,
      ...transporte,
      notas: doGrupo.length,
      clientes: distintos(doGrupo.map((n) => n.destinatario)).length,
      kg: Math.round(doGrupo.reduce((s, n) => s + (n.peso_liquido ?? 0), 0) * 1000) / 1000,
      valor: Math.round(doGrupo.reduce((s, n) => s + (n.valor ?? 0), 0) * 100) / 100,
    };
    if (inicio && carga.data < inicio) continue;
    if (fim && carga.data > fim) continue;
    if (busca) {
      const alvo = semAcento([instFilial, carga.instrucao, ...carga.placas, ...carga.transportadoras, ...motoristas, ...doGrupo.map((n) => n.destinatario)].join(' '));
      if (!alvo.includes(busca)) continue;
    }
    lista.push(carga);
  }
  lista.sort((a, b) => (a.data === b.data ? b.instFilial.localeCompare(a.instFilial) : b.data.localeCompare(a.data)));
  return lista.slice(0, LIMITE_HISTORICO);
}
