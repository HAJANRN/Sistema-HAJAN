/**
 * Anomalias de entrega (quebra de peso, troca, qualidade...). Cada anomalia nasce de uma NF e
 * anda pelas etapas de ETAPAS, registrando a data de cada uma.
 *
 * O servidor roda em node puro e não importa de src/, então ETAPAS/TIPOS/proximaEtapa são
 * repetidos aqui; tests/anomalias.test.ts confere que continuam iguais aos de
 * src/anomalias/regras.ts.
 */
import { comPreco, completarPelaNota } from './produtosDaNota.js';
import { gravar } from '../emissor/emissorBanco.js';
import { mesmoCliente } from '../cadastros/mesmoCliente.js';

export const ETAPAS = ['aviso', 'ce_enviada', 'ra_recebida', 'ap_recebida', 'desconto_solicitado', 'boleto_enviado', 'encerrada'];
export const TIPOS = [
  { valor: 'quebra_peso', rotulo: 'Quebra de peso' },
  { valor: 'troca_falta_peca', rotulo: 'Troca / falta de peça' },
  { valor: 'sobra_peso', rotulo: 'Sobra de peso' },
  { valor: 'sobra_peca', rotulo: 'Sobra de peça' },
  { valor: 'qualidade', rotulo: 'Qualidade' },
  { valor: 'validade', rotulo: 'Validade' },
  { valor: 'prorrogacao', rotulo: 'Prorrogação' },
  { valor: 'outro', rotulo: 'Outros' },
];

/** Etapas que encerram a anomalia: o e-mail nunca mexe nelas. */
const TERMINAIS = ['encerrada', 'cancelada'];

export function proximaEtapa(etapa) {
  const i = ETAPAS.indexOf(etapa);
  return i < 0 || i >= ETAPAS.length - 1 ? null : ETAPAS[i + 1];
}

/** Prazo padrão (horas) para sair de cada etapa; null = ainda não definido pela operação. */
const PRAZOS_PADRAO = {
  aviso: 44,
  ce_enviada: 24,
  ra_recebida: null,
  ap_recebida: null,
  desconto_solicitado: 24,
};
const CHAVE_ALERTA = 'alerta_titulo_dias';
const ALERTA_PADRAO_DIAS = 3;
const MAX_NOTAS_BUSCA = 20;
/** Teto das encerradas e canceladas na lista; as abertas aparecem sempre. */
const LIMITE_LISTA = 500;
const LIMITE_TEXTO = 120;
const LIMITE_OBSERVACOES = 2000;

const TEXTOS = ['nf', 'cliente', 'planta', 'placa', 'motorista', 'rota', 'ce', 'ra', 'ap', 'pedido', 'transportadora', 'nf_devolucao', 'ce_destinatario', 'carga', 'motivo_devolucao', 'racc', 'entrega_desc'];
/** Textos longos da CE (várias linhas). */
const LONGOS = ['ocorrido', 'revenda', 'anexos'];
const NUMEROS = ['peso_faturado', 'peso_faltante', 'valor_faturado', 'valor_pedido', 'valor_aprovado', 'valor_devolucao', 'peso_aceito'];
const DATAS = ['vencimento_titulo', 'data_devolucao', 'data_embarque'];
const EDITAVEIS = [...TEXTOS.filter((c) => c !== 'nf' && c !== 'cliente'), ...NUMEROS, ...DATAS, 'tipo', 'observacoes', 'itens_ce', 'ok_jbs_em', ...LONGOS];
const LIMITE_ITENS = 50;
/** Colunas da CE acrescentadas depois da tabela original. */
const COLUNAS_NOVAS = {
  ...Object.fromEntries(
    ['ce_destinatario', 'data_embarque', 'carga', 'motivo_devolucao', 'racc', 'entrega_desc', 'ocorrido', 'revenda', 'anexos'].map((c) => [c, "TEXT NOT NULL DEFAULT ''"]),
  ),
  pedido: "TEXT NOT NULL DEFAULT ''",
  transportadora: "TEXT NOT NULL DEFAULT ''",
  nf_devolucao: "TEXT NOT NULL DEFAULT ''",
  data_devolucao: "TEXT NOT NULL DEFAULT ''",
  valor_devolucao: 'REAL',
  itens_ce: "TEXT NOT NULL DEFAULT '[]'",
  peso_aceito: 'REAL',
  ok_jbs_em: "TEXT NOT NULL DEFAULT ''",
  /** Entrega de Cargas de onde a anomalia nasceu (os arquivos da ficha vêm dela). */
  pedido_id: "TEXT NOT NULL DEFAULT ''",
  entrega_seq: 'INTEGER',
  /** Linha do AppSheet de onde a anomalia veio (importar de novo não duplica). */
  appsheet_id: "TEXT NOT NULL DEFAULT ''",
};

export function prepararAnomalias(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS anomalias (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      nf TEXT NOT NULL,
      chave_nf TEXT NOT NULL DEFAULT '',
      cliente TEXT NOT NULL,
      planta TEXT NOT NULL DEFAULT '',
      placa TEXT NOT NULL DEFAULT '',
      motorista TEXT NOT NULL DEFAULT '',
      rota TEXT NOT NULL DEFAULT '',
      tipo TEXT NOT NULL,
      peso_faturado REAL,
      peso_faltante REAL,
      valor_faturado REAL,
      valor_pedido REAL,
      valor_aprovado REAL,
      ce TEXT NOT NULL DEFAULT '',
      ra TEXT NOT NULL DEFAULT '',
      ap TEXT NOT NULL DEFAULT '',
      vencimento_titulo TEXT NOT NULL DEFAULT '',
      etapa TEXT NOT NULL,
      datas TEXT NOT NULL,
      motivo_cancelamento TEXT NOT NULL DEFAULT '',
      observacoes TEXT NOT NULL DEFAULT '',
      criado_em TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS anomalias_prazos (chave TEXT PRIMARY KEY, valor REAL);
    CREATE TABLE IF NOT EXISTS anomalias_ces_vistas (ce TEXT PRIMARY KEY, assunto TEXT NOT NULL DEFAULT '', visto_em TEXT NOT NULL);
  `);
  const colunasVistas = new Set(db.prepare('PRAGMA table_info(anomalias_ces_vistas)').all().map((c) => c.name));
  if (!colunasVistas.has('motivo')) db.exec("ALTER TABLE anomalias_ces_vistas ADD COLUMN motivo TEXT NOT NULL DEFAULT ''");
  const existentes = new Set(db.prepare('PRAGMA table_info(anomalias)').all().map((c) => c.name));
  for (const [nome, tipo] of Object.entries(COLUNAS_NOVAS)) {
    if (!existentes.has(nome)) db.exec(`ALTER TABLE anomalias ADD COLUMN ${nome} ${tipo}`);
  }
  const inserir = db.prepare('INSERT OR IGNORE INTO anomalias_prazos (chave, valor) VALUES (?, ?)');
  for (const [chave, valor] of Object.entries(PRAZOS_PADRAO)) inserir.run(chave, valor);
  inserir.run(CHAVE_ALERTA, ALERTA_PADRAO_DIAS);
  return db;
}

let pronto = false;
function banco() {
  const db = gravar();
  if (!pronto) {
    prepararAnomalias(db);
    pronto = true;
  }
  return db;
}

const erro = (mensagem, status = 400) => Object.assign(new Error(mensagem), { status });
const agora = () => new Date().toISOString();
/** Data do e-mail (ISO) quando válida; senão o momento da leitura. */
const momentoOuAgora = (em) => {
  const data = em ? new Date(em) : null;
  return data && !Number.isNaN(data.getTime()) ? data.toISOString() : agora();
};
const texto = (valor, limite = LIMITE_TEXTO) => String(valor ?? '').trim().slice(0, limite);

const NUMERO_DECIMAL = /^-?\d+(?:[.,]\d+)?$/;

/** Vazio vira null; só aceita número ou texto decimal (vírgula ok), finito e não negativo. */
function numeroOuNulo(valor, campo) {
  if (valor === null || valor === undefined || (typeof valor === 'string' && valor.trim() === '')) return null;
  let n = NaN;
  if (typeof valor === 'number') n = valor;
  else if (typeof valor === 'string' && NUMERO_DECIMAL.test(valor.trim())) n = Number(valor.trim().replace(',', '.'));
  if (!Number.isFinite(n)) throw erro(`${campo}: informe um número válido`);
  if (n < 0) throw erro(`${campo}: não pode ser negativo`);
  return n;
}

function dataIso(valor, campo = 'vencimento_titulo') {
  const data = String(valor ?? '').trim();
  if (data === '') return '';
  const valida = /^\d{4}-\d{2}-\d{2}$/.test(data) && new Date(`${data}T00:00:00Z`).toISOString().startsWith(data);
  if (!valida) throw erro(`${campo}: use a data no formato AAAA-MM-DD`);
  return data;
}

const tipoValido = (tipo) => TIPOS.some((t) => t.valor === tipo);

function validarCampo(campo, valor) {
  if (campo === 'tipo') {
    if (!tipoValido(valor)) throw erro('tipo de anomalia inválido');
    return valor;
  }
  if (DATAS.includes(campo)) return dataIso(valor, campo);
  if (campo === 'itens_ce') return JSON.stringify(validarItens(valor));
  if (campo === 'ok_jbs_em') return momentoIso(valor);
  if (campo === 'observacoes' || LONGOS.includes(campo)) return texto(valor, LIMITE_OBSERVACOES);
  if (NUMEROS.includes(campo)) return numeroOuNulo(valor, campo);
  return texto(valor);
}

/** Momento do ok da JBS: vazio (sem ok) ou data/hora válida, gravada em ISO. */
function momentoIso(valor) {
  const t = texto(valor, 40);
  if (!t) return '';
  const data = new Date(t);
  if (Number.isNaN(data.getTime())) throw erro('ok_jbs_em: data inválida');
  return data.toISOString();
}

function validarItens(valor) {
  if (!Array.isArray(valor)) throw erro('itens_ce: informe uma lista de itens');
  if (valor.length > LIMITE_ITENS) throw erro(`itens_ce: no máximo ${LIMITE_ITENS} itens`);
  return valor.map((item) => {
    if (!item || typeof item !== 'object' || Array.isArray(item)) throw erro('itens_ce: item inválido');
    return {
      produto: texto(item.produto),
      faturado_kg: numeroOuNulo(item.faturado_kg, 'faturado_kg'),
      quebra_kg: numeroOuNulo(item.quebra_kg, 'quebra_kg'),
      preco: numeroOuNulo(item.preco, 'preco'),
    };
  });
}

function deLinha(linha) {
  const { chave_nf: _chave, datas, itens_ce, ...resto } = linha;
  return { ...resto, datas: JSON.parse(datas), itens_ce: JSON.parse(itens_ce || '[]') };
}

export function obterAnomalia(id, db = banco()) {
  const linha = db.prepare('SELECT * FROM anomalias WHERE id = ?').get(id);
  if (!linha) throw erro('anomalia não encontrada', 404);
  return deLinha(linha);
}

function notaDaChave(chave, db) {
  if (!chave) return null;
  return db.prepare('SELECT * FROM notas_drive WHERE chave = ?').get(chave) ?? null;
}

export function criarAnomalia(entrada, db = banco(), em = null) {
  const tipo = entrada?.tipo;
  if (!tipoValido(tipo)) throw erro('tipo de anomalia inválido');
  const chaveNf = texto(entrada?.chave_nf, 60);
  const nota = notaDaChave(chaveNf, db);

  const dados = {};
  for (const campo of TEXTOS) dados[campo] = validarCampo(campo, entrada?.[campo]); // o INSERT grava só os da ficha; os da CE vêm depois
  for (const campo of NUMEROS) dados[campo] = validarCampo(campo, entrada?.[campo]);
  dados.vencimento_titulo = validarCampo('vencimento_titulo', entrada?.vencimento_titulo);
  dados.observacoes = validarCampo('observacoes', entrada?.observacoes);
  if (entrada?.itens_ce?.length) validarCampo('itens_ce', entrada.itens_ce); // antes do INSERT: item ruim não deixa anomalia pela metade

  // NF e cliente vêm sempre do banco: sem nota importada não há anomalia.
  if (!nota) throw erro('escolha uma NF do banco');
  dados.nf = texto(nota.numero);
  dados.cliente = texto(nota.destinatario);
  dados.placa = dados.placa || texto(nota.placa);
  dados.peso_faturado ??= Number.isFinite(nota.peso_liquido) ? nota.peso_liquido : null;
  dados.valor_faturado ??= Number.isFinite(nota.valor) ? nota.valor : null;
  if (!dados.nf) throw erro('a NF escolhida não tem número');
  if (!dados.cliente) throw erro('a NF escolhida não tem cliente');

  const quando = momentoOuAgora(em);
  const { lastInsertRowid } = db
    .prepare(
      `INSERT INTO anomalias (nf, chave_nf, cliente, planta, placa, motorista, rota, tipo,
         peso_faturado, peso_faltante, valor_faturado, valor_pedido, valor_aprovado,
         ce, ra, ap, vencimento_titulo, etapa, datas, observacoes, criado_em)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'aviso', ?, ?, ?)`,
    )
    .run(
      dados.nf, chaveNf, dados.cliente, dados.planta, dados.placa, dados.motorista, dados.rota, tipo,
      dados.peso_faturado, dados.peso_faltante, dados.valor_faturado, dados.valor_pedido, dados.valor_aprovado,
      dados.ce, dados.ra, dados.ap, dados.vencimento_titulo, JSON.stringify({ aviso: quando }), dados.observacoes, quando,
    );
  const id = Number(lastInsertRowid);
  const depois = {};
  if (dados.transportadora) depois.transportadora = dados.transportadora;
  if (entrada?.itens_ce?.length) depois.itens_ce = entrada.itens_ce;
  return atualizarAnomalia(id, depois, db);
}

/** Com `cliente`, só vale a nota de mesmo número que seja dele. */
export function notaPeloNumero(numero, db, cliente = null) {
  const n = String(numero).replace(/\D/g, '');
  if (!n) return null;
  const notas = db
    .prepare("SELECT * FROM notas_drive WHERE numero IN (?, ?) AND COALESCE(situacao, '') <> 'cancelada' ORDER BY emissao DESC")
    .all(n, String(Number(n)));
  return notas.find((nota) => cliente === null || mesmoCliente(nota.destinatario, cliente)) ?? null;
}

/**
 * Cadastra (ou completa) a anomalia de um e-mail lido no Gmail. Só vale para NF que está nas notas do
 * Drive; NF desconhecida não cadastra nada. Ler o mesmo e-mail de novo não duplica: a anomalia da NF
 * já existente é reaproveitada, e uma CE leva a etapa "aviso" para "CE enviada". Anomalia cancelada ou
 * encerrada conta como existente e nunca é alterada nem recriada. Com tipo só suposto, só liga a uma
 * anomalia quando a NF tem uma única; com duas ou mais fica sem ligar (ambíguo).
 * @returns {Array<{ anomalia: object, criada: boolean }>} uma entrada por NF achada
 */
const arredondar = (n) => Math.round(n * 1000) / 1000;
const kgBr = (n) => n.toLocaleString('pt-BR', { maximumFractionDigits: 3 });

/** Cadastra (ou completa) a anomalia de uma NF do e-mail; `motivo` explica por que não saiu anomalia. */
function registrarNf({ numero, tipo, assumido, ce, assunto, soCompletar, dadosDoQuadro, em = null }, db) {
  const nota = notaPeloNumero(numero, db);
  if (!nota) return { motivo: `NF ${numero} não está nas notas do Drive` };
  // tipo só suposto nunca cai numa anomalia "outro" (nasce de Cargas, sem CE de quebra)
  const daNf = db.prepare('SELECT id, tipo, etapa FROM anomalias WHERE nf = ? ORDER BY id DESC').all(texto(nota.numero)).filter((x) => !assumido || x.tipo !== 'outro');
  if (assumido && daNf.length > 1) return { motivo: `NF ${numero} tem mais de uma anomalia; ligue à mão` };
  const existente = assumido ? daNf[0] : daNf.filter((x) => x.tipo === tipo)[0];
  if (existente && TERMINAIS.includes(existente.etapa)) return { motivo: `NF ${numero}: anomalia já ${existente.etapa}` };
  // resposta da JBS só completa o número da CE de uma anomalia que já existe
  if (!existente && soCompletar) return { motivo: `NF ${numero}: resposta da JBS sem anomalia aberta` };
  if (existente) {
    let anomalia = obterAnomalia(existente.id, db);
    if (ce && !anomalia.ce) anomalia = atualizarAnomalia(existente.id, { ce }, db);
    if (ce && anomalia.etapa === 'aviso') anomalia = avancarEtapa(existente.id, db, em);
    anomalia = completarComQuadro(anomalia, dadosDoQuadro, db);
    return { resultado: { anomalia, criada: false } };
  }
  const observacoes = [`Cadastrada do e-mail: ${texto(assunto, 300)}`, assumido ? 'Tipo assumido (quebra de peso): confira.' : '']
    .filter(Boolean)
    .join('\n');
  let anomalia = criarAnomalia({ tipo, chave_nf: nota.chave, ce: ce ?? '', observacoes }, db, em);
  if (ce) anomalia = avancarEtapa(anomalia.id, db, em);
  anomalia = completarComQuadro(anomalia, dadosDoQuadro, db);
  return { resultado: { anomalia, criada: true } };
}

/**
 * Anomalia de NF a partir de uma entrega de Cargas. Reaproveita a anomalia aberta da mesma NF e tipo
 * (só passa a apontar para a entrega); cancelada ou encerrada nunca é recriada nem alterada.
 * @returns {Array<{ anomalia: object, criada: boolean } | { motivo: string }>} uma entrada por NF
 */
function acharOuCriarDaEntrega({ nfs, tipo, pedidoId, entregaSeq, observacao = '' }, db) {
  return (nfs ?? []).map((numero) => {
    const nota = notaPeloNumero(numero, db);
    if (!nota) return { motivo: `NF ${numero} não está nas notas do Drive` };
    // motivo corrigido e salvo de novo: a anomalia aberta desta mesma entrega é a mesma, só muda o tipo se ainda está em Aviso
    const daEntrega = db
      .prepare("SELECT id, etapa, tipo FROM anomalias WHERE nf = ? AND pedido_id = ? AND entrega_seq = ? AND etapa NOT IN ('encerrada', 'cancelada') ORDER BY id DESC LIMIT 1")
      .get(texto(nota.numero), pedidoId, entregaSeq);
    if (daEntrega) {
      if (daEntrega.etapa === 'aviso' && daEntrega.tipo !== tipo) db.prepare('UPDATE anomalias SET tipo = ? WHERE id = ?').run(tipo, daEntrega.id);
      return { anomalia: obterAnomalia(daEntrega.id, db), criada: false };
    }
    const daNf = db.prepare('SELECT id, etapa, pedido_id FROM anomalias WHERE nf = ? AND tipo = ? ORDER BY id DESC').all(texto(nota.numero), tipo);
    const aberta = daNf.find((x) => !TERMINAIS.includes(x.etapa));
    if (!aberta && daNf.length > 0) return { motivo: `NF ${numero}: anomalia já ${daNf[0].etapa}` };
    if (aberta) {
      if (!aberta.pedido_id) db.prepare('UPDATE anomalias SET pedido_id = ?, entrega_seq = ? WHERE id = ?').run(pedidoId, entregaSeq, aberta.id);
      return { anomalia: obterAnomalia(aberta.id, db), criada: false };
    }
    const criada = criarAnomalia({ tipo, chave_nf: nota.chave, observacoes: observacao }, db);
    db.prepare('UPDATE anomalias SET pedido_id = ?, entrega_seq = ? WHERE id = ?').run(pedidoId, entregaSeq, criada.id);
    return { anomalia: obterAnomalia(criada.id, db), criada: true };
  });
}

const semValor = (v) => v === null || v === undefined || v === '' || (Array.isArray(v) && v.length === 0);

/**
 * Como `acharOuCriarDaEntrega`, e depois completa a anomalia com o máximo de dados: `camposPorNf(numero)` traz
 * rota, pedido, placa, motorista, itens... e a transportadora da nota vale quando ninguém informou outra.
 * Só preenche campo vazio: o que a equipe digitou nunca é sobrescrito.
 */
export function registrarAnomaliaDaEntrega({ camposPorNf = () => ({}), ...entrada }, db = banco()) {
  return acharOuCriarDaEntrega(entrada, db).map((feito) => {
    if (!feito.anomalia) return feito;
    const nota = notaPeloNumero(feito.anomalia.nf, db);
    const extras = { ...camposPorNf(feito.anomalia.nf) };
    if (semValor(extras.transportadora) && nota?.transportadora) extras.transportadora = nota.transportadora;
    if (semValor(extras.placa) && nota?.placa_veiculo) extras.placa = nota.placa_veiculo;
    const embarque = String(nota?.emissao ?? '').slice(0, 10);
    if (/^\d{4}-\d{2}-\d{2}$/.test(embarque)) extras.data_embarque = embarque;
    const faltam = Object.fromEntries(Object.entries(extras).filter(([campo, valor]) => !semValor(valor) && semValor(feito.anomalia[campo])));
    return Object.keys(faltam).length ? { ...feito, anomalia: atualizarAnomalia(feito.anomalia.id, faltam, db) } : feito;
  });
}

/** Campos que o quadro do e-mail preenche: só os vazios, nunca o que a equipe já digitou. */
function camposDoQuadro(anomalia, quadro) {
  const campos = {};
  const itens = (quadro.itens ?? []).map((i) => ({ produto: i.produto, faturado_kg: i.faturado_kg, quebra_kg: i.quebra_kg, preco: null }));
  const quebra = quadro.total?.quebra_kg ?? (itens.length ? arredondar(itens.reduce((soma, i) => soma + i.quebra_kg, 0)) : null);
  if (anomalia.peso_faltante == null && quebra != null) campos.peso_faltante = quebra;
  // produtos só trazidos da nota (sem quebra) não seguram o quadro do e-mail
  if (!anomalia.itens_ce?.some((i) => i.quebra_kg != null || i.preco != null) && itens.length) campos.itens_ce = itens;
  for (const campo of ['placa', 'motorista', 'transportadora']) {
    if (!anomalia[campo] && quadro[campo]) campos[campo] = quadro[campo];
  }
  return campos;
}

function completarComQuadro(anomalia, quadro, db) {
  if (!quadro) return anomalia;
  const campos = camposDoQuadro(anomalia, quadro);
  if (Object.keys(campos).length === 0) return anomalia;
  const faturado = quadro.total?.faturado_kg;
  if (campos.peso_faltante != null && faturado) {
    const pct = (campos.peso_faltante / faturado) * 100;
    const linha = `Quadro do e-mail: quebra de ${kgBr(campos.peso_faltante)} kg de ${kgBr(faturado)} kg (${kgBr(Math.round(pct * 10) / 10)}%).`;
    const observacoes = [anomalia.observacoes, linha].filter(Boolean).join('\n');
    if (observacoes.length <= LIMITE_OBSERVACOES) campos.observacoes = observacoes;
  }
  return atualizarAnomalia(anomalia.id, campos, db);
}

export function registrarAnomaliaDeEmail({ nfs, tipo, assumido = false, ce = null, assunto = '', soCompletar = false, quadro = null, em = null }, db = banco()) {
  const resultado = [];
  // com mais de uma NF o quadro não diz de qual é a quebra: não aplica
  const dadosDoQuadro = (nfs ?? []).length === 1 ? quadro : null;
  // o número da CE lido do e-mail vale para a próxima sugestão mesmo que a NF não esteja nas notas
  // só CE criada pela equipe alimenta a sequência, e só se o número é plausível (perto do maior já usado)
  if (ce && !soCompletar && cePlausivel(ce, db)) {
    db.prepare('INSERT OR IGNORE INTO anomalias_ces_vistas (ce, assunto, visto_em) VALUES (?, ?, ?)').run(ce, texto(assunto, 300), agora());
  }
  const motivos = [];
  for (const numero of nfs ?? []) {
    try {
      const feito = registrarNf({ numero, tipo, assumido, ce, assunto, soCompletar, dadosDoQuadro, em }, db);
      if (feito.motivo) motivos.push(feito.motivo);
      if (feito.resultado) resultado.push(feito.resultado);
    } catch (erroDaNf) {
      console.error(`anomalia do e-mail (NF ${numero}):`, erroDaNf);
      motivos.push(`NF ${numero}: erro ao cadastrar (${texto(erroDaNf?.message, 120)})`);
    }
  }
  if (ce) db.prepare('UPDATE anomalias_ces_vistas SET motivo = ? WHERE ce = ?').run(texto(motivos.join('; '), 300), ce);
  return resultado;
}

/**
 * Marca o ok da JBS nas anomalias em "Aviso" das NFs citadas que ainda não têm ok. `em` é a data do e-mail do ok
 * (pode ser anterior à criação da anomalia: o e-mail às vezes é lido depois). @returns anomalias marcadas agora
 */
export function registrarOkDaJbs({ nfs, em }, db = banco()) {
  const quando = new Date(em);
  if (Number.isNaN(quando.getTime())) return [];
  const marcadas = [];
  const candidatas = db.prepare("SELECT id FROM anomalias WHERE nf = ? AND etapa = 'aviso' AND ok_jbs_em = ''");
  for (const numero of nfs ?? []) {
    for (const { id } of candidatas.all(texto(numero))) marcadas.push(atualizarAnomalia(id, { ok_jbs_em: quando.toISOString() }, db));
  }
  return marcadas;
}

export function atualizarAnomalia(id, campos, db = banco()) {
  obterAnomalia(id, db);
  const novos = {};
  for (const campo of EDITAVEIS) {
    if (campos && Object.hasOwn(campos, campo)) novos[campo] = validarCampo(campo, campos[campo]);
  }
  if ('nf' in novos && !novos.nf) throw erro('informe a NF');
  if ('cliente' in novos && !novos.cliente) throw erro('informe o cliente');
  const nomes = Object.keys(novos);
  if (nomes.length > 0) {
    db.prepare(`UPDATE anomalias SET ${nomes.map((n) => `${n} = ?`).join(', ')} WHERE id = ?`).run(...Object.values(novos), id);
  }
  return obterAnomalia(id, db);
}

export function avancarEtapa(id, db = banco(), em = null) {
  const atual = obterAnomalia(id, db);
  const proxima = proximaEtapa(atual.etapa);
  if (!proxima) throw erro(`não é possível avançar a partir de "${atual.etapa}"`);
  // uma etapa nunca fica com data anterior à da etapa que veio antes
  const anterior = Object.values(atual.datas).filter(Boolean).sort().at(-1) ?? '';
  const quando = momentoOuAgora(em);
  const datas = { ...atual.datas, [proxima]: quando < anterior ? anterior : quando };
  db.prepare('UPDATE anomalias SET etapa = ?, datas = ? WHERE id = ?').run(proxima, JSON.stringify(datas), id);
  return obterAnomalia(id, db);
}

/**
 * Anda as anomalias pelas planilhas de RA e de APs da JBS: a NF de origem acha a anomalia; o RA leva de "CE enviada" a
 * "RA recebida"; o AP leva até "AP recebida" (data do lançamento). Nunca volta etapa nem mexe em Aviso (sem CE).
 * @param {{ ra?: object[], ap?: object[] }} planilhas linhas já lidas (abat_linhas)
 * @returns {{ avancadas: number }} quantas anomalias mudaram de etapa
 */
export function aplicarRaEAp({ ra = [], ap = [] }, db = banco()) {
  let avancadas = 0;
  const abertas = db.prepare("SELECT id FROM anomalias WHERE nf = ? AND etapa IN ('ce_enviada', 'ra_recebida')");
  const ate = (id, alvo, em) => {
    let mudou = false;
    while (ETAPAS.indexOf(obterAnomalia(id, db).etapa) < ETAPAS.indexOf(alvo)) {
      avancarEtapa(id, db, em);
      mudou = true;
    }
    return mudou;
  };
  const lancamentoDaNf = new Map(ap.filter((l) => l.lancamento).map((l) => [texto(l.nf), new Date(`${l.lancamento}T12:00:00Z`).toISOString()]));
  for (const linha of ra) {
    const codigo = texto(linha.ra, 30);
    if (!codigo) continue;
    for (const { id } of abertas.all(texto(linha.nfOrigem))) {
      const antes = obterAnomalia(id, db);
      if (!antes.ra) atualizarAnomalia(id, { ra: codigo }, db);
      // sem data do RA na planilha: se o AP da mesma NF já existe, o RA veio antes dele
      if (ate(id, 'ra_recebida', lancamentoDaNf.get(texto(linha.nfOrigem)) ?? null)) avancadas += 1;
    }
  }
  for (const linha of ap) {
    for (const { id } of abertas.all(texto(linha.nf))) {
      const antes = obterAnomalia(id, db);
      const campos = {};
      if (!antes.ap && linha.titulo) campos.ap = texto(linha.titulo, 60);
      if (!antes.nf_devolucao && linha.nfd) campos.nf_devolucao = texto(linha.nfd, 30);
      if (Object.keys(campos).length) atualizarAnomalia(id, campos, db);
      const em = linha.lancamento ? new Date(`${linha.lancamento}T12:00:00Z`).toISOString() : null;
      if (ate(id, 'ap_recebida', em)) avancadas += 1;
    }
  }
  return { avancadas };
}

/** `aplicarRaEAp` com as planilhas de RA e de APs que a importação de abatimentos guardou (sem elas, nada muda). */
export function aplicarRaEApDoBanco(db = banco()) {
  const linhas = (tipo) => {
    try {
      return db.prepare('SELECT dados FROM abat_linhas WHERE tipo = ?').all(tipo).map((l) => JSON.parse(l.dados));
    } catch (causa) {
      if (/no such table/i.test(String(causa?.message))) return [];
      throw causa;
    }
  };
  return aplicarRaEAp({ ra: linhas('ra'), ap: linhas('ap') }, db);
}

export function cancelarAnomalia(id, motivo, db = banco()) {
  const atual = obterAnomalia(id, db);
  const justificativa = texto(motivo, LIMITE_OBSERVACOES);
  if (!justificativa) throw erro('informe o motivo do cancelamento');
  if (atual.etapa === 'encerrada' || atual.etapa === 'cancelada') throw erro(`anomalia já está "${atual.etapa}"`);
  db.prepare("UPDATE anomalias SET etapa = 'cancelada', motivo_cancelamento = ? WHERE id = ?").run(justificativa, id);
  return obterAnomalia(id, db);
}

export function listarAnomalias(filtros = {}, db = banco()) {
  const condicoes = [];
  const valores = [];
  const etapa = texto(filtros?.etapa, 30);
  if (etapa) {
    condicoes.push('etapa = ?');
    valores.push(etapa);
  }
  const tipo = texto(filtros?.tipo, 30);
  if (tipo) {
    condicoes.push('tipo = ?');
    valores.push(tipo);
  }
  const busca = texto(filtros?.q, 60);
  if (busca) {
    condicoes.push("(nf LIKE ? ESCAPE '\\' OR cliente LIKE ? ESCAPE '\\' OR ce LIKE ? ESCAPE '\\')");
    const padrao = `%${busca.replace(/[\\%_]/g, '\\$&')}%`;
    valores.push(padrao, padrao, padrao);
  }
  const onde = condicoes.length ? `WHERE ${condicoes.join(' AND ')}` : '';
  const recentes = `SELECT id FROM anomalias ${onde} ORDER BY id DESC LIMIT ${LIMITE_LISTA}`;
  const abertas = `SELECT id FROM anomalias ${onde ? `${onde} AND` : 'WHERE'} etapa NOT IN ('encerrada', 'cancelada')`;
  return db.prepare(`SELECT * FROM anomalias WHERE id IN (${recentes}) OR id IN (${abertas}) ORDER BY id DESC`).all(...valores, ...valores).map(deLinha);
}

const NUMERO_DE_CE = /^(\d{1,6})\s*\/\s*(\d{2})$/;

const SALTO_MAXIMO_DE_CE = 50;

/** Maior número de CE usado no ano (anomalias e CEs lidas dos e-mails); 0 se não há nenhum. */
function maiorNumeroDeCe(db, ano) {
  const numeros = db
    .prepare("SELECT ce FROM anomalias WHERE ce <> '' UNION SELECT ce FROM anomalias_ces_vistas")
    .all();
  let maior = 0;
  for (const { ce } of numeros) {
    const achado = NUMERO_DE_CE.exec(String(ce).trim());
    if (achado && achado[2] === ano) maior = Math.max(maior, Number(achado[1]));
  }
  return maior;
}

const anoDe = (hoje) => String(hoje.getFullYear() % 100).padStart(2, '0');

/** O número está no formato N/AA do ano e não pula mais que SALTO_MAXIMO_DE_CE acima do maior já usado? */
function cePlausivel(ce, db, hoje = new Date()) {
  const achado = NUMERO_DE_CE.exec(String(ce).trim());
  if (!achado || achado[2] !== anoDe(hoje)) return false;
  const maior = maiorNumeroDeCe(db, achado[2]);
  return maior === 0 || Number(achado[1]) <= maior + SALTO_MAXIMO_DE_CE;
}

/** Próximo número de CE do ano ("1110/26"): o maior já usado, mais um; ano novo começa em 1. */
export function proximaNumeroCe(db = banco(), hoje = new Date()) {
  const ano = anoDe(hoje);
  return `${maiorNumeroDeCe(db, ano) + 1}/${ano}`;
}

/** CEs lidas dos e-mails, da mais recente para a mais antiga, com a anomalia a que cada uma pertence (nenhuma = NF não achada). */
export function listarCesLidas(db = banco()) {
  const ligadas = db.prepare('SELECT id, nf, cliente FROM anomalias WHERE ce = ?');
  return db
    .prepare('SELECT ce, assunto, visto_em, motivo FROM anomalias_ces_vistas ORDER BY visto_em DESC, rowid DESC LIMIT 100')
    .all()
    .map((v) => ({ ce: v.ce, assunto: v.assunto, vistoEm: v.visto_em, motivo: v.motivo, anomalias: ligadas.all(v.ce) }));
}

/** NFs de outras anomalias que já usam este número de CE (avisa, não bloqueia). */
export function outrasNfsComACe(ce, id, db = banco()) {
  if (!texto(ce)) return [];
  return db.prepare('SELECT nf FROM anomalias WHERE ce = ? AND id <> ? ORDER BY nf').all(texto(ce), id).map((x) => x.nf);
}

/** "At. Sr." da CE mais recente que informou um. */
export function ultimoDestinatario(db = banco()) {
  return db.prepare("SELECT ce_destinatario FROM anomalias WHERE ce_destinatario <> '' ORDER BY id DESC LIMIT 1").get()?.ce_destinatario ?? '';
}

/** Anomalias nascidas de uma entrega de Cargas, por NF. */
export function daEntrega(pedidoId, entregaSeq, db = banco()) {
  return db
    .prepare("SELECT id FROM anomalias WHERE pedido_id = ? AND entrega_seq = ? AND etapa <> 'cancelada' ORDER BY nf")
    .all(String(pedidoId ?? ''), Number(entregaSeq))
    .map((x) => obterAnomalia(x.id, db));
}

export function lerPrazos(db = banco()) {
  const prazos = {};
  for (const { chave, valor } of db.prepare('SELECT chave, valor FROM anomalias_prazos').all()) prazos[chave] = valor;
  return prazos;
}

export function salvarPrazos(prazos, db = banco()) {
  const chavesValidas = [...Object.keys(PRAZOS_PADRAO), CHAVE_ALERTA];
  const gravarPrazo = db.prepare('INSERT INTO anomalias_prazos (chave, valor) VALUES (?, ?) ON CONFLICT(chave) DO UPDATE SET valor = excluded.valor');
  const novos = [];
  for (const [chave, valor] of Object.entries(prazos ?? {})) {
    if (!chavesValidas.includes(chave)) throw erro(`prazo desconhecido: ${texto(chave, 40)}`);
    const n = numeroOuNulo(valor, chave);
    if (n !== null && n < 0) throw erro(`${chave}: não pode ser negativo`);
    if (n === null && chave === CHAVE_ALERTA) throw erro(`${chave}: informe um número`);
    novos.push([chave, n]);
  }
  for (const [chave, n] of novos) gravarPrazo.run(chave, n);
  return lerPrazos(db);
}

export function buscarNotas(q, db = banco()) {
  const busca = texto(q, 60);
  if (!busca) return [];
  const padrao = `%${busca.replace(/[\\%_]/g, '\\$&')}%`;
  const notas = db
    .prepare(
      `SELECT chave, numero, destinatario, inst_filial, valor, peso_liquido, placa, emissao, itens, itens_valor
       FROM notas_drive
       WHERE numero LIKE ? ESCAPE '\\' OR destinatario LIKE ? ESCAPE '\\'
       ORDER BY emissao DESC LIMIT ?`,
    )
    .all(padrao, padrao, MAX_NOTAS_BUSCA);
  return notas.map(({ itens_valor, ...nota }) => ({ ...nota, itens: itensDaNf(nota.itens, db), valores: valoresGravados(itens_valor) }));
}

/** Produtos gravados na nota do Drive ([{codigo, quantidade}]), com o nome do cadastro. */
function valoresGravados(json) {
  try {
    return JSON.parse(json || '{}');
  } catch {
    return {};
  }
}

function itensDaNf(gravados, db) {
  let lista = [];
  try {
    lista = JSON.parse(gravados ?? '[]');
  } catch {
    return [];
  }
  // Cadastros base manda; o cadastro do emissor cobre o que ainda não está lá
  const nomeDe = (codigo) => {
    for (const tabela of ['cad_produtos', 'emissor_produtos']) {
      try {
        const achado = db.prepare(`SELECT descricao FROM ${tabela} WHERE codigo = ?`).get(codigo)?.descricao;
        if (achado) return achado;
      } catch (e) {
        if (!/no such table/i.test(String(e?.message))) throw e;
      }
    }
    return '';
  };
  return (Array.isArray(lista) ? lista : []).map((i) => ({
    produto: [i.codigo, nomeDe(String(i.codigo))].filter(Boolean).join(' '),
    faturado_kg: Number(i.quantidade) || null,
    quebra_kg: null,
    preco: null,
  }));
}

/** Os produtos vêm da NF: anomalia sem itens abre com os dela, e linha incompleta é completada por ela. */
export function comItensDaNota(anomalia, db = banco()) {
  const chave = db.prepare('SELECT chave_nf FROM anomalias WHERE id = ?').get(anomalia.id)?.chave_nf;
  const nota = notaDaChave(chave, db) ?? notaPeloNumero(anomalia.nf, db, anomalia.cliente);
  if (!nota) return anomalia;
  const valores = valoresGravados(nota.itens_valor);
  const daNota = comPreco(itensDaNf(nota.itens, db), valores);
  const comValores = { ...anomalia, valores_nota: valores };
  return anomalia.itens_ce?.length
    ? { ...comValores, itens_ce: completarPelaNota(anomalia.itens_ce, daNota) }
    : { ...comValores, itens_nota: daNota };
}
