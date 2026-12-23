/**
 * Importa as CEs lidas do AppSheet. Grava direto no banco (sem passar pelas rotas, que notificam).
 * A prévia é a própria importação desfeita no fim, então mostra exatamente o que será feito.
 */
import { atualizarAnomalia, ETAPAS, notaPeloNumero, obterAnomalia, prepararAnomalias } from './anomalias.js';
import { mesmoCliente } from '../cadastros/mesmoCliente.js';

const CORTE = Date.parse('2026-11-15T00:00:00-03:00');
const ETAPA_DO_STATUS = { 'ap recebida': 'ap_recebida', 'raac recebida': 'ra_recebida', 'ce enviada': 'ce_enviada', 'ce criada': 'aviso' };
const TIPO_DO_MOTIVO = [
  [/^falta de peso/i, 'quebra_peso'],
  [/^falta de (pe[cç]a|caixa)/i, 'troca_falta_peca'],
  [/^sobra de peso/i, 'sobra_peso'],
  [/^sobra de pe[cç]a/i, 'sobra_peca'],
  [/^qualidade/i, 'qualidade'],
  [/^validade|vencimento/i, 'validade'],
];
const DATA_DA_ETAPA = { ce_enviada: 'ceEnviada', ra_recebida: 'raac', ap_recebida: 'ap' };
const NUMERO_DE_CE = /^(\d{1,6}\/\d{2})(?!\d)/;
const MAX_ITENS = 50;
const MAX_OBSERVACOES = 2000;
const MARCA = 'Importada do AppSheet.';
/** Acima disto é erro de digitação no AppSheet. */
const MAXIMO = { faturado: 100_000, faltante: 100_000, 'preço': 10_000, 'valor faturado': 10_000_000, parcela: 10_000_000 };
const MAIOR_CE = 9999;

const t = (v) => String(v ?? '').trim();
const positivo = (v) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : null);
const dataIso = (v) => (/^\d{4}-\d{2}-\d{2}$/.test(t(v)) && !Number.isNaN(Date.parse(t(v))) && new Date(t(v)).toISOString().startsWith(t(v)) ? t(v) : '');
const dataBr = (v) => dataIso(v).split('-').reverse().join('/') || t(v);
const semZeros = (v) => t(v).replace(/^0+(?=\d)/, '');
const vazio = (v) => v === null || v === undefined || v === '' || (Array.isArray(v) && v.length === 0);

function camposDoRegistro(r) {
  const recusados = [];
  const numero = (v, nome, rotulo = nome) => {
    const valido = positivo(v) !== null && v <= MAXIMO[nome];
    if (v !== null && v !== undefined && !valido) recusados.push(`${rotulo} ${v}`);
    return valido ? v : null;
  };
  const itens = (Array.isArray(r.itens) ? r.itens : []).slice(0, MAX_ITENS).map((i) => ({
    produto: t(i?.produto),
    faturado_kg: numero(i?.faturado_kg, 'faturado'),
    quebra_kg: numero(i?.quebra_kg, 'faltante'),
    preco: numero(i?.preco, 'preço'),
  }));
  const quebras = itens.filter((i) => i.quebra_kg !== null);
  const lida = NUMERO_DE_CE.exec(t(r.ce))?.[1] ?? '';
  const campos = {
    ce: Number(lida.split('/')[0]) <= MAIOR_CE ? lida : '',
    ra: t(r.ra), ap: t(r.ap), ce_destinatario: t(r.destinatario), planta: t(r.planta), placa: t(r.placa), motorista: t(r.motorista),
    transportadora: t(r.transportadora), pedido: t(r.pedido), nf_devolucao: t(r.nfDevolucao), racc: t(r.racc),
    data_devolucao: dataIso(r.dataDevolucao), data_embarque: dataIso(r.dataEmbarque),
    valor_faturado: numero(r.valorFaturado, 'valor faturado'),
    peso_faltante: quebras.length ? Math.round(quebras.reduce((s, i) => s + i.quebra_kg, 0) * 1000) / 1000 : null,
    itens_ce: itens,
  };
  const parcelas = (Array.isArray(r.parcelas) ? r.parcelas : []).map((p, i) => {
    const valor = numero(p?.valor, 'parcela', `parcela ${i + 1}`);
    return `Parcela ${i + 1}: ${dataBr(p?.data)}${valor === null ? '' : ` R$ ${valor.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}`}`;
  });
  campos.observacoes = [
    MARCA,
    t(r.motivo) && `Motivo: ${t(r.motivo)}`,
    t(r.ce) !== campos.ce && t(r.ce) && `CE no AppSheet: ${t(r.ce)}`,
    recusados.length > 0 && `Valor inválido no AppSheet, conferir: ${recusados.join(', ')}`,
    r.itens?.length > MAX_ITENS && `No AppSheet há ${r.itens.length} produtos, conferir: só ${MAX_ITENS} entraram.`,
    ...parcelas,
    t(r.revenda) && `Revenda: ${t(r.revenda)}`,
    t(r.observacoes),
  ].filter(Boolean).join('\n').slice(0, MAX_OBSERVACOES);
  return campos;
}

/** Datas das etapas até a atual; sem data, repete a anterior, e nenhuma volta no tempo. */
function datasDoRegistro(r, etapa) {
  let anterior = new Date(r.criadaEm).toISOString();
  const datas = { aviso: anterior };
  for (const e of ETAPAS.slice(1, ETAPAS.indexOf(etapa) + 1)) {
    const lida = Date.parse(r.datas?.[DATA_DA_ETAPA[e]] ?? '');
    const iso = Number.isNaN(lida) ? anterior : new Date(lida).toISOString();
    anterior = iso > anterior ? iso : anterior;
    datas[e] = anterior;
  }
  return datas;
}

/** A anomalia digitada no HAJAN que é esta linha: por CE e NF, ou a aberta da NF ainda sem CE. */
function digitada(db, ce, nf, tipo, cliente) {
  const achar = (sql, ...valores) =>
    db.prepare(`SELECT id, cliente FROM anomalias WHERE appsheet_id = '' AND ${sql} ORDER BY id DESC`).all(...valores).find((x) => mesmoCliente(x.cliente, cliente))?.id;
  return (
    (ce ? achar('ce = ? AND nf = ?', ce, nf) : undefined) ??
    achar("ce = '' AND nf = ? AND tipo = ? AND etapa NOT IN ('encerrada', 'cancelada')", nf, tipo)
  );
}

/** Uma etapa nunca fica com data anterior à da etapa que veio antes. */
function emOrdem(datas) {
  let anterior = '';
  return Object.fromEntries(
    ETAPAS.filter((e) => datas[e]).map((e) => {
      anterior = datas[e] > anterior ? datas[e] : anterior;
      return [e, anterior];
    }),
  );
}

/** `jaUsadas`: CE e NF que estavam no banco antes desta importação, para a ordem do arquivo não mudar o resultado. */
function importarUm(r, db, jaUsadas) {
  const nf = semZeros(r.nf);
  const cliente = t(r.cliente);
  const criada = Date.parse(r.criadaEm ?? '');
  const alvo = ETAPA_DO_STATUS[t(r.status).toLowerCase()];
  if (!t(r.id)) return { motivo: 'sem identificador' };
  if (Number.isNaN(criada)) return { motivo: 'sem data de criação' };
  if (criada < CORTE) return { motivo: 'anterior a 15/11' };
  if (!nf || !cliente) return { motivo: 'sem NF ou cliente' };
  if (!alvo) return { motivo: `status desconhecido: ${t(r.status)}` };

  const etapa = alvo === 'aviso' && r.emailEnviado === true ? 'ce_enviada' : alvo;
  const tipo = TIPO_DO_MOTIVO.find(([padrao]) => padrao.test(t(r.motivo)))?.[1] ?? 'outro';
  const campos = camposDoRegistro(r);
  const datas = datasDoRegistro(r, etapa);
  let id = db.prepare('SELECT id FROM anomalias WHERE appsheet_id = ?').get(t(r.id))?.id;
  if (id === undefined) {
    // a mesma CE em outra NF: não dá para saber qual está certa
    const nfs = jaUsadas.get(campos.ce);
    if (nfs && !nfs.has(nf)) return { motivo: `CE ${campos.ce} já está no HAJAN com outra NF` };
    id = digitada(db, campos.ce, nf, tipo, cliente);
    const cancelada = db.prepare("SELECT cliente FROM anomalias WHERE appsheet_id = '' AND ce = '' AND nf = ? AND tipo = ? AND etapa = 'cancelada'").all(nf, tipo);
    if (id === undefined && cancelada.some((x) => mesmoCliente(x.cliente, cliente))) return { motivo: 'cancelada no HAJAN' };
  }

  if (id === undefined) {
    // o número de NF se repete entre unidades: só liga a nota quando o cliente confere
    const nota = notaPeloNumero(nf, db);
    const ligada = nota && mesmoCliente(nota.destinatario, cliente) ? nota : null;
    id = Number(
      db
        .prepare('INSERT INTO anomalias (nf, chave_nf, cliente, tipo, peso_faturado, etapa, datas, criado_em, appsheet_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
        .run(nf, ligada?.chave ?? '', cliente, tipo, positivo(ligada?.peso_liquido), etapa, JSON.stringify(datas), datas.aviso, t(r.id)).lastInsertRowid,
    );
    atualizarAnomalia(id, campos, db);
    return { feito: 'criar' };
  }

  const atual = obterAnomalia(id, db);
  const faltam = Object.fromEntries(Object.entries(campos).filter(([campo, valor]) => !vazio(valor) && vazio(atual[campo])));
  // primeiro vínculo: o que só cabe em observações entra junto do que já está escrito
  if (!atual.appsheet_id && atual.observacoes && !atual.observacoes.includes(MARCA)) {
    faltam.observacoes = `${atual.observacoes}\n${campos.observacoes}`.slice(0, MAX_OBSERVACOES);
  }
  const avanca = ETAPAS.includes(atual.etapa) && ETAPAS.indexOf(etapa) > ETAPAS.indexOf(atual.etapa);
  atualizarAnomalia(id, faltam, db);
  if (avanca) db.prepare('UPDATE anomalias SET etapa = ?, datas = ? WHERE id = ?').run(etapa, JSON.stringify(emOrdem({ ...datas, ...atual.datas })), id);
  db.prepare('UPDATE anomalias SET appsheet_id = ? WHERE id = ?').run(t(r.id), id);
  return avanca || Object.keys(faltam).length ? { feito: 'completar' } : { motivo: 'já importada' };
}

export function importarCes(arquivo, { gravarDeFato }, db) {
  if (arquivo?.versao !== 1 || !Array.isArray(arquivo.registros)) {
    throw Object.assign(new Error('arquivo de importação inválido'), { status: 400 });
  }
  prepararAnomalias(db);
  const resumo = { criar: [], completar: [], ignorar: [] };
  db.exec('BEGIN');
  try {
    const jaUsadas = new Map();
    for (const { ce, nf } of db.prepare("SELECT ce, nf FROM anomalias WHERE ce <> ''").all()) {
      jaUsadas.set(ce, (jaUsadas.get(ce) ?? new Set()).add(semZeros(nf)));
    }
    const vistos = new Set();
    for (const r of arquivo.registros) {
      const repetido = t(r?.id) && vistos.has(t(r.id));
      vistos.add(t(r?.id));
      const { feito = 'ignorar', motivo } = repetido ? { motivo: 'identificador repetido no arquivo' } : importarUm(r ?? {}, db, jaUsadas);
      resumo[feito].push({ ce: t(r?.ce), nf: t(r?.nf), cliente: t(r?.cliente), ...(motivo ? { motivo } : {}) });
    }
    db.exec(gravarDeFato ? 'COMMIT' : 'ROLLBACK');
  } catch (causa) {
    db.exec('ROLLBACK');
    throw causa;
  }
  return resumo;
}
