/**
 * Registro das prorrogações pedidas (charque e salgados): cada pedido de prorrogação ou chamado
 * fica aguardando até alguém responder (manual ou por e-mail) ou cancelar.
 */
const TIPOS = ['CHQ', 'SPG', 'CXS'];
const ETAPAS = ['pedido', 'chamado'];
const LIMITE_TEXTO = 200;
const MS_POR_DIA = 24 * 60 * 60 * 1000;

const erro400 = (mensagem) => Object.assign(new Error(mensagem), { status: 400 });
const erro404 = () => Object.assign(new Error('prorrogação não encontrada'), { status: 404 });

export function prepararProrrogacoes(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS prorrogacoes (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      tipo TEXT NOT NULL,
      numero TEXT NOT NULL,
      rota TEXT NOT NULL DEFAULT '',
      cliente TEXT NOT NULL DEFAULT '',
      etapa TEXT NOT NULL,
      notas TEXT NOT NULL,
      assunto TEXT NOT NULL DEFAULT '',
      situacao TEXT NOT NULL DEFAULT 'aguardando',
      criada_em TEXT NOT NULL,
      respondida_em TEXT,
      origem_resposta TEXT,
      remetente TEXT,
      assunto_resposta TEXT,
      aviso_atraso_em TEXT,
      linha INTEGER NOT NULL DEFAULT 0
    );
  `);
  garantirColunaLinha(db, 'prorrogacoes');
  return db;
}

/** `linha`: id do e-mail que abriu a prorrogação (0 = do pedido todo, como era antes). */
export function garantirColunaLinha(db, tabela) {
  if (db.prepare(`PRAGMA table_info(${tabela})`).all().some((c) => c.name === 'linha')) return;
  db.exec(`ALTER TABLE ${tabela} ADD COLUMN linha INTEGER NOT NULL DEFAULT 0`);
}

export const linhaValida = (valor) => (Number.isSafeInteger(Number(valor)) && Number(valor) > 0 ? Number(valor) : 0);

const texto = (valor) => String(valor ?? '').trim().slice(0, LIMITE_TEXTO);

function notasValidas(notas) {
  if (!Array.isArray(notas) || notas.length === 0) throw erro400('informe ao menos uma nota');
  return notas.map((nota) => {
    const limpa = String(nota ?? '').replace(/[-.\s]/g, '');
    if (!/^\d+$/.test(limpa)) throw erro400('nota inválida: use só números');
    return limpa.slice(0, LIMITE_TEXTO);
  });
}

function validar(dados) {
  const tipo = texto(dados?.tipo);
  const etapa = texto(dados?.etapa);
  const numero = texto(dados?.numero);
  if (!TIPOS.includes(tipo)) throw erro400('tipo inválido');
  if (!ETAPAS.includes(etapa)) throw erro400('etapa inválida');
  if (!numero) throw erro400('informe o número do pedido');
  return {
    tipo,
    etapa,
    numero,
    rota: texto(dados.rota),
    cliente: texto(dados.cliente),
    assunto: texto(dados.assunto),
    notas: notasValidas(dados.notas),
    linha: etapa === 'chamado' ? linhaValida(dados.linha) : 0,
  };
}

function paraProrrogacao(linha) {
  if (!linha) return null;
  return {
    id: Number(linha.id),
    tipo: linha.tipo,
    numero: linha.numero,
    rota: linha.rota,
    cliente: linha.cliente,
    etapa: linha.etapa,
    notas: JSON.parse(linha.notas),
    assunto: linha.assunto,
    linha: Number(linha.linha ?? 0),
    situacao: linha.situacao,
    criadaEm: linha.criada_em,
    respondidaEm: linha.respondida_em,
    origemResposta: linha.origem_resposta,
    remetente: linha.remetente,
    assuntoResposta: linha.assunto_resposta,
    avisoAtrasoEm: linha.aviso_atraso_em,
  };
}

const buscar = (db, id) => paraProrrogacao(db.prepare('SELECT * FROM prorrogacoes WHERE id = ?').get(id));

function buscarOuFalhar(db, id) {
  const registro = buscar(db, id);
  if (!registro) throw erro404();
  return registro;
}

const chaveDasNotas = (notas) => [...new Set(notas)].sort().join(',');

/** Já existe o mesmo registro aguardando (mesmo pedido, etapa e notas): clicar duas vezes não duplica. */
function abertaIgual(db, v) {
  const candidatas = db
    .prepare("SELECT * FROM prorrogacoes WHERE situacao = 'aguardando' AND tipo = ? AND numero = ? AND rota = ? AND etapa = ?")
    .all(v.tipo, v.numero, v.rota, v.etapa)
    .map(paraProrrogacao);
  // p.id === v.linha: o registro aguardando é o que abriu a própria linha
  return candidatas.find((p) => (p.linha === v.linha || p.id === v.linha) && chaveDasNotas(p.notas) === chaveDasNotas(v.notas)) ?? null;
}

export function registrarProrrogacao(db, dados, agora = new Date()) {
  const v = validar(dados);
  const repetida = abertaIgual(db, v);
  if (repetida) return repetida;
  const { lastInsertRowid } = db
    .prepare(
      `INSERT INTO prorrogacoes (tipo, numero, rota, cliente, etapa, notas, assunto, linha, criada_em)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(v.tipo, v.numero, v.rota, v.cliente, v.etapa, JSON.stringify(v.notas), v.assunto, v.linha, agora.toISOString());
  return buscar(db, Number(lastInsertRowid));
}

export function listarDoPedido(db, { tipo, numero, rota }) {
  return db
    .prepare('SELECT * FROM prorrogacoes WHERE tipo = ? AND numero = ? AND rota = ? ORDER BY criada_em DESC, id DESC')
    .all(String(tipo ?? ''), String(numero ?? ''), String(rota ?? ''))
    .map(paraProrrogacao);
}

export function abertas(db) {
  return db
    .prepare("SELECT * FROM prorrogacoes WHERE situacao = 'aguardando' ORDER BY criada_em ASC, id ASC")
    .all()
    .map(paraProrrogacao);
}

/** Muda a situação só se ainda aguardando; senão devolve o registro como está. */
function encerrar(db, id, situacao, campos = {}) {
  const atual = buscarOuFalhar(db, id);
  if (atual.situacao !== 'aguardando') return atual;
  db.prepare(
    `UPDATE prorrogacoes SET situacao = ?, respondida_em = ?, origem_resposta = ?, remetente = ?, assunto_resposta = ?
     WHERE id = ? AND situacao = 'aguardando'`,
  ).run(situacao, campos.respondidaEm ?? null, campos.origem ?? null, campos.remetente ?? null, campos.assuntoResposta ?? null, id);
  return buscar(db, id);
}

export function marcarRespondida(db, id, { origem, remetente, assuntoResposta, em = new Date() }) {
  return encerrar(db, id, 'respondida', {
    respondidaEm: em.toISOString(),
    origem,
    remetente: remetente ? texto(remetente) : null,
    assuntoResposta: assuntoResposta ? texto(assuntoResposta) : null,
  });
}

export function cancelarProrrogacao(db, id) {
  return encerrar(db, id, 'cancelada');
}

export function devendoLembrete(db, agora, dias = 2) {
  const limite = new Date(agora.getTime() - dias * MS_POR_DIA).toISOString();
  return db
    .prepare(
      `SELECT * FROM prorrogacoes
       WHERE situacao = 'aguardando' AND aviso_atraso_em IS NULL AND criada_em <= ?
       ORDER BY criada_em ASC, id ASC`,
    )
    .all(limite)
    .map(paraProrrogacao);
}

export function anotarLembrete(db, id, agora) {
  db.prepare('UPDATE prorrogacoes SET aviso_atraso_em = ? WHERE id = ?').run(agora.toISOString(), id);
}
