/**
 * Selos de prorrogação. A planilha de devoluções entra uma vez, como carga inicial dos casos antigos;
 * daí em diante valem os registros do sistema e as etapas marcadas à mão no pedido.
 */
import XLSX from 'xlsx';
import { garantirColunaLinha, linhaValida } from './prorrogacoes.js';

const erro400 = (mensagem) => Object.assign(new Error(mensagem), { status: 400 });
const texto = (valor) => String(valor ?? '').trim();
const semAcento = (valor) => texto(valor).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

/** null = sem selo (a linha não fala de prorrogação, ou o prazo passou e o cliente pagou). */
function estadoDoStatus(status) {
  const s = semAcento(status);
  if (!s.includes('prorrog') || s.includes('nao foi emitida') || s.includes('realizou o pagamento')) return null;
  return s.includes('conclu') || s.includes('prorrogados enviados') ? 'prorrogado' : 'pendente';
}

function linhasDeControle(buffer) {
  let wb;
  try {
    wb = XLSX.read(buffer, { type: 'buffer' });
  } catch {
    throw erro400('não consegui ler o arquivo: envie a planilha em .xlsx');
  }
  for (const nome of wb.SheetNames) {
    const aba = wb.Sheets[nome];
    const [cabecalho = [], ...linhas] = XLSX.utils.sheet_to_json(aba, { header: 1, defval: '', blankrows: true });
    const colunas = cabecalho.map(semAcento);
    const und = colunas.indexOf('und');
    const status = colunas.indexOf('status');
    if (und >= 0 && status >= 0 && linhas.length) {
      // número no Excel da primeira linha depois do cabeçalho
      const primeira = XLSX.utils.decode_range(aba['!ref']).s.r + 2;
      return { linhas, primeira, und, status, nf: colunas.indexOf('nf jbs') };
    }
  }
  throw erro400('planilha sem as colunas UND e Status');
}

const PEDIDO = /^pedido\s+(cxs|chq|spg)\s+0*(\d+)/i;

/** `concluidasAte`: linha do Excel até a qual a equipe já deu as prorrogações por concluídas. */
export function lerPlanilhaDevolucoes(buffer, concluidasAte = 0) {
  const { linhas, primeira, und, status, nf } = linhasDeControle(buffer);
  const itens = [];
  let semLigacao = 0;
  for (const [indice, linha] of linhas.entries()) {
    const peloStatus = estadoDoStatus(linha[status]);
    if (!peloStatus) continue;
    const estado = primeira + indice <= concluidasAte ? 'prorrogado' : peloStatus;
    const pedido = linha.map((c) => PEDIDO.exec(texto(c))).find(Boolean);
    const rota = texto(linha[und]).toUpperCase();
    const nota = /^\d+$/.test(texto(linha[nf])) ? texto(linha[nf]) : '';
    if (!rota || (!pedido && !nota)) {
      semLigacao += 1;
      continue;
    }
    itens.push({ tipo: pedido ? pedido[1].toUpperCase() : '', numero: pedido ? pedido[2] : '', rota, nota, estado });
  }
  return { itens, semLigacao };
}

export function prepararSelos(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS prorrogacoes_planilha (
      tipo TEXT NOT NULL, numero TEXT NOT NULL, rota TEXT NOT NULL, nota TEXT NOT NULL,
      estado TEXT NOT NULL, importada_em TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS prorrogacoes_concluidas (
      tipo TEXT NOT NULL, numero TEXT NOT NULL, rota TEXT NOT NULL, concluida_em TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS prorrogacoes_marcas (
      id INTEGER PRIMARY KEY,
      tipo TEXT NOT NULL, numero TEXT NOT NULL, rota TEXT NOT NULL,
      feitas INTEGER NOT NULL, por TEXT NOT NULL, em TEXT NOT NULL
    )
  `);
  garantirColunaLinha(db, 'prorrogacoes_marcas');
  garantirColunaLinha(db, 'prorrogacoes_concluidas');
  return db;
}

/** Importar de novo substitui a carga anterior. */
export function guardarPlanilha(db, itens, agora = new Date()) {
  const inserir = db.prepare('INSERT INTO prorrogacoes_planilha (tipo, numero, rota, nota, estado, importada_em) VALUES (?, ?, ?, ?, ?, ?)');
  db.exec('BEGIN');
  try {
    db.exec('DELETE FROM prorrogacoes_planilha');
    for (const i of itens) inserir.run(i.tipo, i.numero, i.rota, i.nota, i.estado, agora.toISOString());
    db.exec('COMMIT');
  } catch (erro) {
    db.exec('ROLLBACK');
    throw erro;
  }
}

/** Charque e SPG sem a rota, como no selo da tela. */
const chave = (tipo, numero, rota) =>
  `${tipo}|${Number(numero)}|${tipo === 'CHQ' || tipo === 'SPG' ? '' : texto(rota).toUpperCase()}`;

/** Total de etapas da linha do tempo; a última é a conclusão. */
const ETAPAS = 4;

function pedidoValido(dados) {
  const tipo = texto(dados.tipo).toUpperCase();
  const numero = texto(dados.numero);
  if (!['CXS', 'CHQ', 'SPG'].includes(tipo) || !/^\d+$/.test(numero)) throw erro400('pedido inválido');
  return { tipo, numero, rota: texto(dados.rota).toUpperCase() };
}

/** Guarda em que etapa a equipe diz que o pedido está (quantas já foram feitas). */
export function marcarEtapa(db, dados, por, agora = new Date()) {
  const { tipo, numero, rota } = pedidoValido(dados);
  const feitas = Number(dados.feitas);
  if (!Number.isInteger(feitas) || feitas < 0 || feitas > ETAPAS) throw erro400('etapa inválida');
  db.prepare('INSERT INTO prorrogacoes_marcas (tipo, numero, rota, linha, feitas, por, em) VALUES (?, ?, ?, ?, ?, ?, ?)').run(
    tipo,
    numero,
    rota,
    linhaValida(dados.linha),
    feitas,
    texto(por),
    agora.toISOString(),
  );
}

export function concluirProrrogacao(db, dados, agora = new Date()) {
  const { tipo, numero, rota } = pedidoValido(dados);
  db.prepare('INSERT INTO prorrogacoes_concluidas (tipo, numero, rota, linha, concluida_em) VALUES (?, ?, ?, ?, ?)').run(
    tipo,
    numero,
    rota,
    linhaValida(dados.linha),
    agora.toISOString(),
  );
}

/** Todas as marcas de cada pedido; o botão de concluir conta como "todas feitas". */
function marcasPorPedido(db) {
  const concluidas = db
    .prepare('SELECT tipo, numero, rota, linha, concluida_em AS em FROM prorrogacoes_concluidas')
    .all()
    .map((c) => ({ ...c, feitas: ETAPAS, por: '' }));
  const marcas = db.prepare('SELECT tipo, numero, rota, linha, feitas, por, em FROM prorrogacoes_marcas ORDER BY id').all();
  const porPedido = new Map();
  for (const m of [...concluidas, ...marcas]) {
    const k = chave(m.tipo, m.numero, m.rota);
    porPedido.set(k, [...(porPedido.get(k) ?? []), { ...m, linha: Number(m.linha) }]);
  }
  return porPedido;
}

const maisNova = (marcas) => marcas.reduce((melhor, m) => (m.em >= (melhor?.em ?? '') ? m : melhor), null);

/**
 * Vale a marca da própria linha. A do pedido todo vale para as linhas que já existiam quando foi feita
 * e para a que nasceu de um chamado, sem e-mail: o que ficou antes dele só existe nessa marca.
 */
const marcaDaLinha = (marcas, linha) => {
  const semEmail = linha.registros[0].etapa === 'chamado';
  return maisNova(marcas.filter((m) => m.linha === linha.id || (m.linha === 0 && (semEmail || linha.criadaEm <= m.em))));
};

const enxuta = (m) => (m ? { feitas: Number(m.feitas), em: m.em, por: m.por } : null);

/**
 * As prorrogações de um pedido: cada e-mail abre uma; o chamado entra na linha escolhida ou, sem escolha,
 * na última com alguma das suas notas. `registros`: os do pedido, como listarDoPedido devolve.
 */
export function linhasDosRegistros(registros) {
  const linhas = [];
  const emOrdem = [...registros].filter((r) => r.situacao !== 'cancelada').sort((a, b) => a.criadaEm.localeCompare(b.criadaEm) || a.id - b.id);
  for (const r of emOrdem) {
    const dona =
      r.etapa === 'chamado' &&
      (linhas.find((l) => l.id === r.linha) ?? linhas.findLast((l) => l.notas.some((nota) => r.notas.includes(nota))));
    if (dona) dona.registros.push(r);
    else linhas.push({ id: r.id, notas: r.notas, criadaEm: r.criadaEm, registros: [r] });
  }
  return linhas;
}

export function linhasDoPedidoComMarcas(db, { tipo, numero, rota }, registros) {
  const marcas = marcasPorPedido(db).get(chave(texto(tipo).toUpperCase(), numero, rota)) ?? [];
  return linhasDosRegistros(registros).map((linha) => ({
    id: linha.id,
    notas: linha.notas,
    ids: linha.registros.map((r) => r.id),
    marca: enxuta(marcaDaLinha(marcas, linha)),
  }));
}

/** A marca do pedido todo, para quando ele ainda não tem nenhum registro. */
export function marcaDoPedido(db, { tipo, numero, rota }) {
  return enxuta(maisNova(marcasPorPedido(db).get(chave(texto(tipo).toUpperCase(), numero, rota)) ?? []));
}

/** null = a planilha já dava essa linha por concluída. */
function estadoDaLinha(linha, marcas, fechadoEm) {
  const marca = marcaDaLinha(marcas, linha);
  if (marca) return Number(marca.feitas) === ETAPAS && linha.registros.every((r) => r.criadaEm <= marca.em) ? 'prorrogado' : 'pendente';
  return fechadoEm && linha.registros.every((r) => r.criadaEm <= fechadoEm) ? null : 'pendente';
}

/**
 * Carga da planilha mais uma entrada por prorrogação do sistema. O pedido só aparece como prorrogado
 * quando nenhuma delas está pendente.
 */
export function listarSelos(db) {
  const planilha = db.prepare('SELECT * FROM prorrogacoes_planilha').all();
  const importadaEm = planilha[0]?.importada_em ?? null;
  const abertoNaPlanilha = new Set(planilha.filter((l) => l.estado === 'pendente').map((l) => chave(l.tipo, l.numero, l.rota)));
  const fechadoNaPlanilha = new Set(
    planilha.map((l) => chave(l.tipo, l.numero, l.rota)).filter((c) => !abertoNaPlanilha.has(c)),
  );
  const marcas = marcasPorPedido(db);

  const registros = db
    .prepare("SELECT id, tipo, numero, rota, etapa, notas, linha, criada_em AS criadaEm FROM prorrogacoes WHERE situacao <> 'cancelada'")
    .all()
    .map((r) => ({ ...r, id: Number(r.id), linha: Number(r.linha), notas: JSON.parse(r.notas) }));
  const porPedido = Map.groupBy(registros, (r) => chave(r.tipo, r.numero, r.rota));

  const linhasPorPedido = new Map();
  const doSistema = [];
  for (const [k, doPedido] of porPedido) {
    const linhas = linhasDosRegistros(doPedido);
    linhasPorPedido.set(k, linhas);
    const { tipo, numero, rota } = doPedido[0];
    for (const linha of linhas) {
      const estado = estadoDaLinha(linha, marcas.get(k) ?? [], fechadoNaPlanilha.has(k) ? importadaEm : null);
      if (estado) doSistema.push({ tipo, numero, rota: texto(rota).toUpperCase(), nota: '', estado });
    }
  }

  const daPlanilha = planilha.map(({ tipo, numero, rota, nota, estado }) => {
    const k = chave(tipo, numero, rota);
    const linhas = linhasPorPedido.get(k);
    const doPedido = marcas.get(k) ?? [];
    const dasLinhas = linhas ? linhas.map((l) => marcaDaLinha(doPedido, l)) : [maisNova(doPedido)];
    if (dasLinhas.some((m) => !m)) return { tipo, numero, rota, nota, estado };
    return { tipo, numero, rota, nota, estado: dasLinhas.every((m) => Number(m.feitas) === ETAPAS) ? 'prorrogado' : 'pendente' };
  });

  // marca em pedido sem nenhum registro: só liga o selo se alguma etapa foi feita
  const soMarcados = [...marcas]
    .filter(([k]) => !porPedido.has(k))
    .map(([, lista]) => maisNova(lista))
    .filter((m) => Number(m.feitas) > 0)
    .map((m) => ({ tipo: m.tipo, numero: m.numero, rota: m.rota, nota: '', estado: Number(m.feitas) === ETAPAS ? 'prorrogado' : 'pendente' }));

  return { itens: [...daPlanilha, ...soMarcados, ...doSistema], importadaEm };
}
