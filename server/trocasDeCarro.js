/**
 * Clientes que trocam de carro na caixaria. A carteira e as instruções da JBS mostram onde cada pedido
 * JBS está agora (estado provisório); o relatório de faturamento e as notas do Drive confirmam (e travam).
 * `planejarTrocas` só decide; quem grava é `reconciliar` (mais abaixo).
 */
import { clonesEmAndamento } from './cadastroNosPedidos.js';
import { gravarClonesAtualizados } from './atualizarPedidoJbs.js';
import { categoriaDoClone } from './emissorIdentidade.js';
import { categoriaPermitidaCaixaria } from './emissorJbsMontagem.js';

const FONTES_CONFIRMADAS = new Set(['relatorio', 'nota']);
const digitos = (valor) => String(valor ?? '').replace(/\D/g, '');
const sigla = (clone) => String(clone.unidade ?? '').split('-')[0].trim().toUpperCase();

export function prepararTrocas(db) {
  db.exec(`CREATE TABLE IF NOT EXISTS entregas_vistas (
    pedido_jbs TEXT PRIMARY KEY, inst_filial TEXT NOT NULL, visto_em TEXT NOT NULL)`);
  db.exec(`CREATE TABLE IF NOT EXISTS entregas_confirmadas (
    pedido_jbs TEXT PRIMARY KEY, inst_filial TEXT NOT NULL, fonte TEXT NOT NULL, quando TEXT NOT NULL)`);
  db.exec(`CREATE TABLE IF NOT EXISTS trocas_de_carro (
    id INTEGER PRIMARY KEY AUTOINCREMENT, quando TEXT NOT NULL, pedido_jbs TEXT NOT NULL, cliente TEXT NOT NULL DEFAULT '',
    inst_filial TEXT NOT NULL DEFAULT '', fonte TEXT NOT NULL DEFAULT '', situacao TEXT NOT NULL,
    de_numero TEXT NOT NULL DEFAULT '', para_numero TEXT NOT NULL DEFAULT '', mensagem TEXT NOT NULL DEFAULT '')`);
}

/** Últimas trocas registradas (mais novas primeiro), para o painel da Caixaria. */
export function trocasRecentes(db, limite = 100) {
  prepararTrocas(db);
  return db
    .prepare('SELECT id, quando, pedido_jbs, cliente, inst_filial, fonte, situacao, de_numero, para_numero, mensagem FROM trocas_de_carro ORDER BY id DESC LIMIT ?')
    .all(limite)
    .map((l) => ({ id: l.id, quando: l.quando, pedidoJbs: l.pedido_jbs, cliente: l.cliente, instFilial: l.inst_filial, fonte: l.fonte, situacao: l.situacao, de: l.de_numero, para: l.para_numero, mensagem: l.mensagem }));
}

/** Grava o resultado; 'aguardando', 'travada' e 'aviso' iguais ao último registro do mesmo pedido JBS não se repetem. */
function registrarResultado(db, r, cliente, agora) {
  if (r.situacao !== 'movida' && r.situacao !== 'erro') {
    const ultimo = db
      .prepare('SELECT situacao, inst_filial, mensagem FROM trocas_de_carro WHERE pedido_jbs = ? ORDER BY id DESC LIMIT 1')
      .get(r.pedidoJbs);
    if (ultimo && ultimo.situacao === r.situacao && ultimo.inst_filial === r.instFilial && ultimo.mensagem === r.mensagem) return;
  }
  db.prepare(
    'INSERT INTO trocas_de_carro (quando, pedido_jbs, cliente, inst_filial, fonte, situacao, de_numero, para_numero, mensagem) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
  ).run(agora, r.pedidoJbs, cliente, r.instFilial, r.fonte, r.situacao, r.de?.numero ?? '', r.para?.numero ?? '', r.mensagem ?? '');
}

/** Só se move entrega de caixaria com número de pedido JBS, e só de pedido que é todo de caixaria. */
const entregaMovel = (clone, entrega) =>
  categoriaPermitidaCaixaria(categoriaDoClone(clone)) &&
  Boolean(entrega.pedido_jbs) &&
  (entrega.produtos ?? []).every((p) => !p.categoria || categoriaPermitidaCaixaria(p.categoria));

const aCaminho = (clone) => ({ numero: String(clone.numero), categoria: categoriaDoClone(clone) });

/**
 * @param clones pedidos de caixaria em andamento
 * @param observados [{ pedidoJbs, instFilial, fonte: 'carteira'|'instrucao'|'relatorio'|'nota' }]
 * @param estado { vistas: Map<pedidoJbs, instFilial>, confirmadas: Map<pedidoJbs, instFilial> }
 * @returns { trocas, travadas, avisos, aprender, confirmar }
 */
export function planejarTrocas(clones, observados, estado) {
  const plano = { trocas: [], travadas: [], avisos: [], aprender: [], confirmar: [] };
  const onde = new Map();
  for (const clone of clones) {
    for (const entrega of clone.entregas ?? []) {
      if (!entregaMovel(clone, entrega)) continue;
      const chave = String(entrega.pedido_jbs);
      onde.set(chave, [...(onde.get(chave) ?? []), { clone, entrega }]);
    }
  }
  const porPedido = new Map();
  for (const o of observados) {
    const filial = digitos(o.instFilial);
    if (!o.pedidoJbs || !filial) continue;
    porPedido.set(String(o.pedidoJbs), [...(porPedido.get(String(o.pedidoJbs)) ?? []), { ...o, instFilial: filial }]);
  }
  for (const [pedidoJbs, lista] of porPedido) {
    const filiais = new Set(lista.map((o) => o.instFilial));
    if (filiais.size > 1) {
      plano.avisos.push(`O pedido JBS ${pedidoJbs} aparece em mais de uma Inst. Filial (${[...filiais].join(', ')}); nada foi movido.`);
      continue;
    }
    const observado = lista[0];
    const confirmada = FONTES_CONFIRMADAS.has(observado.fonte);
    const doEstado = confirmada ? undefined : estado.vistas.get(pedidoJbs);
    const travado = estado.confirmadas.get(pedidoJbs);
    if (!confirmada) plano.aprender.push(observado);
    if (confirmada && travado !== observado.instFilial) plano.confirmar.push(observado);
    const locais = onde.get(pedidoJbs) ?? [];
    if (locais.length !== 1) continue;
    const { clone, entrega } = locais[0];
    if (digitos(entrega.inst_filial) === observado.instFilial) continue;
    if (!confirmada && doEstado === undefined) continue; // primeira vez: só aprende
    if (!confirmada && doEstado === observado.instFilial) continue; // nada mudou desde a última leitura
    const troca = { pedidoJbs, instFilial: observado.instFilial, fonte: observado.fonte, de: aCaminho(clone), para: null };
    if (!confirmada && travado) {
      plano.travadas.push(troca);
      continue;
    }
    if ((clone.entregas ?? []).length <= 1) {
      plano.avisos.push(`O pedido JBS ${pedidoJbs} ficaria fora do pedido ${clone.numero}, que ficaria sem entregas; nada foi movido.`);
      continue;
    }
    const destino = clones.find(
      (c) =>
        c !== clone &&
        sigla(c) === sigla(clone) &&
        (c.entregas ?? []).some((e) => entregaMovel(c, e) && digitos(e.inst_filial) === observado.instFilial),
    );
    plano.trocas.push({ ...troca, para: destino ? aCaminho(destino) : null });
  }
  return plano;
}

// ---------------------------------------------------------------------------
// Aplicar
// ---------------------------------------------------------------------------

const CAMPOS_DO_CARRO = ['inst_filial', 'instrucao', 'transportadora', 'placa', 'motorista'];
const chaveDe = (c) => `${categoriaDoClone(c)}|${c.numero}`;
const mapaDe = (db, tabela) => new Map(db.prepare(`SELECT pedido_jbs, inst_filial FROM ${tabela}`).all().map((l) => [l.pedido_jbs, l.inst_filial]));

/** A entrega entra no pedido novo com o carro (Inst. Filial, instrução, placa...) das entregas que já estavam lá. */
function entregaNoDestino(entrega, destino, instFilial) {
  const referencia = (destino.entregas ?? []).find((e) => digitos(e.inst_filial) === instFilial) ?? {};
  const nova = { ...entrega, inst_filial: instFilial };
  for (const campo of CAMPOS_DO_CARRO.slice(1)) if (referencia[campo]) nova[campo] = referencia[campo];
  return nova;
}

/**
 * Lê o que a carteira, as instruções, o relatório ou as notas dizem, move os clientes que mudaram de carro
 * e grava (pedidos, Cargas, PDFs). `avisar(resultado)` é chamado uma vez por resultado. Devolve
 * [{ situacao: 'movida'|'aguardando'|'travada'|'aviso'|'erro', pedidoJbs, instFilial, fonte, de, para, mensagem }].
 * Com `soltarSemDestino` (lote da carteira), o cliente sem carro novo sai do antigo e o lote gera o carro novo.
 */
export async function reconciliar(db, observados, agir, { avisar = () => {}, soltarSemDestino = false, agora = new Date().toISOString() } = {}) {
  prepararTrocas(db);
  const clones = clonesEmAndamento(db).filter((c) => categoriaPermitidaCaixaria(categoriaDoClone(c)));
  const plano = planejarTrocas(clones, observados, { vistas: mapaDe(db, 'entregas_vistas'), confirmadas: mapaDe(db, 'entregas_confirmadas') });
  const resultados = [];
  const trabalho = new Map(clones.map((c) => [chaveDe(c), structuredClone(c)]));
  const mexidos = new Set();
  const historico = [];
  const noRegistro = (clone) => trabalho.get(chaveDe(clone));
  const resultado = (situacao, troca, mensagem = '') => ({ situacao, pedidoJbs: troca.pedidoJbs, instFilial: troca.instFilial, fonte: troca.fonte, de: troca.de, para: troca.para, mensagem });

  for (const troca of plano.trocas) {
    const origem = trabalho.get(`${troca.de.categoria}|${troca.de.numero}`);
    const destino = troca.para ? trabalho.get(`${troca.para.categoria}|${troca.para.numero}`) : null;
    if (!troca.para && !soltarSemDestino) {
      resultados.push(resultado('aguardando', troca));
      continue;
    }
    const posicao = origem.entregas.findIndex((e) => String(e.pedido_jbs) === troca.pedidoJbs);
    if (posicao < 0 || origem.entregas.length <= 1) {
      resultados.push(resultado('aviso', troca, `O pedido JBS ${troca.pedidoJbs} não saiu do pedido ${origem.numero}: ele ficaria sem entregas.`));
      continue;
    }
    const [entrega] = origem.entregas.splice(posicao, 1);
    mexidos.add(chaveDe(origem));
    historico.push({ numero: origem.numero, campo: 'entrega movida', de: `pedido JBS ${troca.pedidoJbs}`, para: destino ? `pedido ${destino.numero}` : 'carro novo' });
    if (destino) {
      destino.entregas.push(entregaNoDestino(entrega, destino, troca.instFilial));
      mexidos.add(chaveDe(destino));
      historico.push({ numero: destino.numero, campo: 'entrega movida', de: `pedido ${origem.numero}`, para: `pedido JBS ${troca.pedidoJbs}` });
    }
    resultados.push(resultado('movida', troca));
  }
  for (const troca of plano.travadas) resultados.push(resultado('travada', troca));
  for (const texto of plano.avisos) resultados.push({ situacao: 'aviso', pedidoJbs: '', instFilial: '', fonte: '', de: null, para: null, mensagem: texto });

  if (mexidos.size) {
    const { falhas } = await gravarClonesAtualizados(db, [...mexidos].map((k) => trabalho.get(k)), agir, historico, agora);
    for (const falha of falhas) {
      for (const r of resultados) {
        if (r.situacao === 'movida' && [r.de?.numero, r.para?.numero].includes(falha.numero)) Object.assign(r, { situacao: 'erro', mensagem: falha.mensagem });
      }
    }
  }
  const aguardando = new Set(resultados.filter((r) => r.situacao === 'aguardando').map((r) => r.pedidoJbs));
  const vista = db.prepare('INSERT OR REPLACE INTO entregas_vistas (pedido_jbs, inst_filial, visto_em) VALUES (?, ?, ?)');
  for (const o of plano.aprender) if (!aguardando.has(String(o.pedidoJbs))) vista.run(String(o.pedidoJbs), o.instFilial, agora);
  const confirmada = db.prepare('INSERT OR REPLACE INTO entregas_confirmadas (pedido_jbs, inst_filial, fonte, quando) VALUES (?, ?, ?, ?)');
  for (const o of plano.confirmar) confirmada.run(String(o.pedidoJbs), o.instFilial, o.fonte, agora);
  const clienteDe = (pedidoJbs) =>
    clones.flatMap((c) => c.entregas ?? []).find((e) => String(e.pedido_jbs) === String(pedidoJbs))?.cliente ?? '';
  for (const r of resultados) {
    registrarResultado(db, r, clienteDe(r.pedidoJbs), agora);
    avisar(r);
  }
  return resultados;
}

const NOME_DA_FONTE = { carteira: 'carteira', instrucao: 'instrução da JBS', relatorio: 'faturamento', nota: 'nota fiscal' };

/** Texto da notificação de cada resultado de `reconciliar`. */
export function avisoDeTroca(r) {
  const origem = r.de?.numero;
  const destino = r.para?.numero;
  const fonte = NOME_DA_FONTE[r.fonte] ?? r.fonte;
  const titulo = `Pedido JBS ${r.pedidoJbs} mudou de carro`;
  if (r.situacao === 'movida') {
    const para = destino ? `foi para o ${destino}` : 'vai para um carro novo';
    return { titulo, mensagem: `Saiu do pedido ${origem} e ${para} (${fonte}). Os dois PDFs foram refeitos.` };
  }
  if (r.situacao === 'travada') {
    return { titulo: `Pedido JBS ${r.pedidoJbs} não mudou de carro`, mensagem: `O pedido JBS ${r.pedidoJbs} já confirmado no faturamento no pedido ${origem}; a instrução nova foi ignorada.` };
  }
  if (r.situacao === 'aguardando') {
    return { titulo, mensagem: `Vai para a Inst. Filial ${r.instFilial}, que ainda não tem pedido; muda quando o carro novo for gerado.` };
  }
  if (r.situacao === 'erro') {
    return { titulo: `Troca de carro do pedido JBS ${r.pedidoJbs} incompleta`, mensagem: `A entrega foi movida, mas a carga ou o PDF não foram refeitos: ${r.mensagem}. A próxima sincronização tenta de novo.` };
  }
  return { titulo: 'Troca de carro não feita', mensagem: r.mensagem };
}
