/**
 * Selos de prorrogação. A planilha de devoluções entra uma vez, como carga inicial dos casos antigos;
 * daí em diante valem os registros do sistema e a conclusão marcada no pedido.
 */
import XLSX from 'xlsx';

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
    )
  `);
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

export function concluirProrrogacao(db, dados, agora = new Date()) {
  const tipo = texto(dados.tipo).toUpperCase();
  const numero = texto(dados.numero);
  if (!['CXS', 'CHQ', 'SPG'].includes(tipo) || !/^\d+$/.test(numero)) throw erro400('pedido inválido');
  db.prepare('INSERT INTO prorrogacoes_concluidas (tipo, numero, rota, concluida_em) VALUES (?, ?, ?, ?)').run(
    tipo,
    numero,
    texto(dados.rota).toUpperCase(),
    agora.toISOString(),
  );
}

/**
 * Carga da planilha mais os registros não cancelados (pendentes). A conclusão marcada no pedido vale
 * sobre a planilha e sobre registros anteriores a ela; um registro novo volta a ficar pendente.
 */
export function listarSelos(db) {
  const planilha = db.prepare('SELECT * FROM prorrogacoes_planilha').all();
  const importadaEm = planilha[0]?.importada_em ?? null;
  const abertoNaPlanilha = new Set(planilha.filter((l) => l.estado === 'pendente').map((l) => chave(l.tipo, l.numero, l.rota)));
  const fechadoNaPlanilha = new Set(
    planilha.map((l) => chave(l.tipo, l.numero, l.rota)).filter((c) => !abertoNaPlanilha.has(c)),
  );
  const conclusoes = db.prepare('SELECT * FROM prorrogacoes_concluidas').all();
  const concluidaEm = new Map();
  for (const c of conclusoes) {
    const k = chave(c.tipo, c.numero, c.rota);
    if (c.concluida_em > (concluidaEm.get(k) ?? '')) concluidaEm.set(k, c.concluida_em);
  }
  const daPlanilha = planilha.map(({ tipo, numero, rota, nota, estado }) => ({
    tipo,
    numero,
    rota,
    nota,
    estado: concluidaEm.has(chave(tipo, numero, rota)) ? 'prorrogado' : estado,
  }));
  const doSistema = db
    .prepare("SELECT tipo, numero, rota, criada_em FROM prorrogacoes WHERE situacao <> 'cancelada'")
    .all()
    .filter((r) => {
      const k = chave(r.tipo, r.numero, r.rota);
      return !(fechadoNaPlanilha.has(k) && r.criada_em <= importadaEm) && !(r.criada_em <= (concluidaEm.get(k) ?? ''));
    })
    .map((r) => ({ tipo: r.tipo, numero: r.numero, rota: texto(r.rota).toUpperCase(), nota: '', estado: 'pendente' }));
  const marcados = conclusoes.map((c) => ({ tipo: c.tipo, numero: c.numero, rota: c.rota, nota: '', estado: 'prorrogado' }));
  return { itens: [...daPlanilha, ...marcados, ...doSistema], importadaEm };
}
