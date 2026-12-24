/**
 * Botão "Atualizar o pedido": leva ao pedido já feito o que a instrução da JBS trouxe de novo
 * (carro, Inst. Filial, datas, local de carregamento, produtos e as entregas que faltavam). Mexe no
 * clone, no resumo semanal, na carga em Cargas e no PDF, com backup antes e histórico depois.
 *
 * Nunca apaga entrega: a que o PDF não traz mais só vira aviso. Pedido encerrado não é alterado.
 */
import { clonesEmAndamento } from '../cadastros/cadastroNosPedidos.js';
import { categoriaDoClone } from './emissorIdentidade.js';
import { categoriaPermitidaCaixaria, produtosSomados } from './emissorJbsMontagem.js';
import { linhasHistorico } from './emissorRegras.js';
import { entregasDaInstrucao, prepararAtualizacoesJbs } from './pedidoAtualizadoPelaJbs.js';

const DATA_BR = /^\d{2}\/\d{2}\/\d{4}$/;
const erro = (mensagem, status) => Object.assign(new Error(mensagem), { status });
const texto = (v) => String(v ?? '').replace(/\s+/g, ' ').trim();
const CAMPOS_ENTREGA = ['cliente', 'destino', 'operacao', 'produtos', 'peso_manual', 'pedido_jbs', 'cliente_jbs', 'cidade', 'uf', 'inst_filial', 'instrucao', 'transportadora', 'placa', 'motorista'];

/** Mesmos produtos, quantidades e preços? (a ordem não importa) */
function mesmosProdutos(antigos, novos) {
  const precos = (lista) => new Map((lista ?? []).map((p) => [String(p.codigo), Number(p.preco) || 0]));
  const [a, b] = [produtosSomados([{ produtos: antigos }]), produtosSomados([{ produtos: novos }])];
  if (a.size !== b.size) return false;
  const [pa, pb] = [precos(antigos), precos(novos)];
  return [...b].every(([codigo, p]) => a.has(codigo) && Math.abs(a.get(codigo).qtd - p.qtd) < 0.001 && Math.abs((pa.get(codigo) ?? 0) - (pb.get(codigo) ?? 0)) < 0.001);
}

/**
 * Só tira do pedido as entregas da instrução que ela não traz mais. `opcoes.membros`: todos os pedidos JBS
 * da instrução (a carteira lista mais do que o PDF monta); `opcoes.podeRemover(entrega)` veta a saída.
 * Nunca esvazia o pedido.
 */
function removerSaidas(clone, montado, ligadas, { membros = new Set(), podeRemover = () => true } = {}) {
  const daInstrucao = new Set([...(montado.entregas ?? []).map((m) => String(m.pedido_jbs)), ...[...membros].map(String)]);
  const saem = (clone.entregas ?? []).filter(
    (e) => ligadas.has(e) && e.pedido_jbs && !daInstrucao.has(String(e.pedido_jbs)) && podeRemover(e),
  );
  if (!saem.length) return { clone, trocas: [], avisos: [], incluidas: [], removidas: [] };
  if (saem.length >= (clone.entregas ?? []).length) {
    return { clone, trocas: [], avisos: [`O pedido ${clone.numero} ficaria sem entregas; nada foi removido.`], incluidas: [], removidas: [] };
  }
  const removidas = saem.map((e) => ({ pedidoJbs: String(e.pedido_jbs), cliente: texto(e.cliente), entrega: e }));
  return {
    clone: { ...clone, entregas: clone.entregas.filter((e) => !saem.includes(e)) },
    trocas: removidas.map((r) => ({ campo: 'entrega removida', de: `pedido JBS ${r.pedidoJbs} (${r.cliente})`, para: '' })),
    avisos: [],
    incluidas: [],
    removidas,
  };
}

/**
 * Aplica a instrução montada ao clone. Devolve { clone, trocas, avisos }.
 * `emOutros`: pedidos JBS que já estão em outro pedido HAJAN em andamento (não entram duas vezes).
 */
export function aplicarMontadoAoClone(clone, montado, emOutros = new Set(), opcoes = {}) {
  const trocas = [];
  const avisos = [];
  const incluidas = [];
  const troca = (campo, de, para) => trocas.push({ campo, de: texto(de), para: texto(para) });
  const cabecalho = { ...clone };
  const ligadas = entregasDaInstrucao(clone, {
    instFilial: montado.instFilial,
    outrasCargas: montado.outrasCargas,
    pedidosJbs: (montado.entregas ?? []).map((e) => e.pedido_jbs),
  });
  if (opcoes.soRemover) return removerSaidas(clone, montado, ligadas, opcoes);
  // data e local valem para o pedido todo: só mudam se ele é todo desta instrução
  const pedidoTodoDaInstrucao = opcoes.datasDoPedidoTodo || ligadas.size === (clone.entregas ?? []).length;
  if (pedidoTodoDaInstrucao) {
    for (const [campo, rotulo] of [['data_embarque', 'data de embarque'], ['data_entrega', 'data de entrega']]) {
      const nova = texto(montado[campo]);
      if (DATA_BR.test(nova) && nova !== texto(clone[campo])) {
        troca(rotulo, clone[campo], nova);
        cabecalho[campo] = nova;
      }
    }
    const unidade = texto(montado.unidade);
    if (unidade && unidade !== texto(clone.unidade)) {
      troca('local de carregamento', clone.unidade, unidade);
      cabecalho.unidade = unidade;
    }
  } else if (
    [['data_embarque'], ['data_entrega']].some(([campo]) => DATA_BR.test(texto(montado[campo])) && texto(montado[campo]) !== texto(clone[campo]))
  ) {
    avisos.push('O pedido tem entregas de outras instruções: datas e local de carregamento não foram mudados. Confira à mão.');
  }

  const entregas = (clone.entregas ?? []).map((e) => ({ ...e }));
  const daInstrucao = entregas.filter((_, i) => ligadas.has(clone.entregas[i]));
  const numerosNovos = new Set((montado.entregas ?? []).map((m) => String(m.pedido_jbs)));
  for (const m of montado.entregas ?? []) {
    const numero = String(m.pedido_jbs ?? '');
    // só as entregas que esta instrução cobre: o mesmo pedido JBS em duas instruções não se desfaz
    const atual = numero ? daInstrucao.find((e) => String(e.pedido_jbs ?? '') === numero) : undefined;
    if (!atual) {
      if (numero && emOutros.has(numero)) {
        avisos.push(`O pedido JBS ${numero} já está em outro pedido HAJAN em andamento; não foi incluído aqui.`);
        continue;
      }
      const nova = Object.fromEntries(CAMPOS_ENTREGA.filter((c) => m[c] !== undefined).map((c) => [c, m[c]]));
      entregas.push(nova);
      incluidas.push({ pedidoJbs: numero, cliente: texto(m.cliente) });
      troca('entrega incluída', '', `pedido JBS ${numero} (${texto(m.cliente)})`);
      continue;
    }
    for (const campo of ['inst_filial', 'instrucao', 'placa', 'motorista', 'transportadora']) {
      const novo = texto(m[campo]);
      if (novo && novo.toUpperCase() !== texto(atual[campo]).toUpperCase()) {
        troca(campo === 'inst_filial' ? 'Inst. Filial' : campo === 'instrucao' ? 'instrução' : campo, atual[campo], novo);
        atual[campo] = m[campo];
      }
    }
    if ((m.produtos ?? []).length && !mesmosProdutos(atual.produtos, m.produtos)) {
      troca('produtos', `pedido JBS ${numero}`, 'conforme a instrução');
      const categorias = new Map((atual.produtos ?? []).map((p) => [String(p.codigo), p.categoria]));
      atual.produtos = m.produtos.map((p) => ({ ...p, ...(categorias.get(String(p.codigo)) ? { categoria: categorias.get(String(p.codigo)) } : {}) }));
    }
    if (m.peso_manual != null && Number(m.peso_manual) !== Number(atual.peso_manual)) {
      troca('peso', atual.peso_manual, m.peso_manual);
      atual.peso_manual = m.peso_manual;
    }
  }
  for (const e of daInstrucao) {
    if (e.pedido_jbs && !numerosNovos.has(String(e.pedido_jbs))) {
      avisos.push(`O pedido JBS ${e.pedido_jbs} continua no pedido, mas não está mais nesta instrução. Confira se deve sair.`);
    }
  }
  return trocas.length ? { clone: { ...cabecalho, entregas }, trocas, avisos, incluidas, removidas: [] } : { clone, trocas, avisos, incluidas, removidas: [] };
}

const CAMPOS_DO_PEDIDO = [['data_embarque', 'data de embarque'], ['data_entrega', 'data de entrega'], ['unidade', 'local de carregamento']];

/**
 * Aplica ao clone, de uma vez, todas as cargas do relatório que são deste pedido. Datas e local valem
 * para o pedido todo: se as cargas divergem e uma delas bate com o pedido, ele fica como está.
 */
export function aplicarMontadosAoClone(clone, montados, emOutros = new Set(), opcoes = {}) {
  if (montados.length === 1) return aplicarMontadoAoClone(clone, montados[0], emOutros, opcoes);
  const valores = new Map(CAMPOS_DO_PEDIDO.map(([campo]) => [campo, [...new Set(montados.map((m) => texto(m[campo])).filter(Boolean))]]));
  const divergentes = CAMPOS_DO_PEDIDO.map(([campo]) => campo).filter((c) => valores.get(c).length > 1 && valores.get(c).includes(texto(clone[c])));
  let atual = clone;
  const trocas = [];
  const avisos = [];
  for (const montado of montados) {
    const r = aplicarMontadoAoClone(atual, { ...montado, ...Object.fromEntries(divergentes.map((c) => [c, ''])) }, emOutros, opcoes);
    atual = r.clone;
    trocas.push(...r.trocas);
    avisos.push(...r.avisos);
  }
  const numeros = new Set(montados.flatMap((m) => (m.entregas ?? []).map((e) => String(e.pedido_jbs))));
  const coberto = (atual.entregas ?? []).every((e) => numeros.has(String(e.pedido_jbs ?? '')));
  // cargas de acordo entre si e que, juntas, são o pedido todo: a data e o local passam a valer
  for (const [campo, rotulo] of CAMPOS_DO_PEDIDO) {
    const [novo, outro] = valores.get(campo);
    if (!(coberto || opcoes.datasDoPedidoTodo) || outro || !novo || novo === texto(atual[campo]) || (campo !== 'unidade' && !DATA_BR.test(novo))) continue;
    trocas.push({ campo: rotulo, de: texto(atual[campo]), para: novo });
    atual = { ...atual, [campo]: novo };
  }
  const ficaramDeFora = (aviso) => {
    const numero = /^O pedido JBS (\d+) continua no pedido/.exec(aviso)?.[1];
    return !numero || !numeros.has(numero);
  };
  return { clone: trocas.length ? atual : clone, trocas, avisos: [...new Set(avisos)].filter(ficaramDeFora), incluidas: [], removidas: [] };
}

const noFormatoDe = (atual, br) => {
  const [dia, mes, ano] = br.split('/');
  return /^\d{4}-/.test(String(atual ?? '')) ? `${ano}-${mes}-${dia}` : br;
};

function atualizarSemana(db, clone) {
  const existe = db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='emissor_pedidos_semana'").get();
  if (!existe) return;
  const catalogo = new Map(db.prepare('SELECT codigo, categoria FROM emissor_produtos').all().map((p) => [String(p.codigo), p.categoria]));
  const clientes = new Map(db.prepare('SELECT nome_formatado AS nome, COALESCE(cidade,\'\') AS cidade, COALESCE(uf,\'\') AS uf FROM emissor_clientes').all().map((c) => [c.nome, c]));
  const entregas = (clone.entregas ?? []).map((e) => ({
    ...e,
    produtos: (e.produtos ?? []).map((p) => ({ ...p, categoria: texto(p.categoria) || texto(catalogo.get(String(p.codigo))) || 'PÇS' })),
  }));
  const sigla = texto(String(clone.unidade ?? '').split('-')[0]).toUpperCase();
  for (const categoria of categoriaDoClone(clone).split('-')) {
    const linha = db.prepare('SELECT data_embarque, data_entrega FROM emissor_pedidos_semana WHERE numero = ? AND categoria = ?').get(String(clone.numero), categoria);
    if (!linha) continue;
    db.prepare('UPDATE emissor_pedidos_semana SET sigla = ?, data_embarque = ?, data_entrega = ?, linhas = ? WHERE numero = ? AND categoria = ?').run(
      sigla,
      noFormatoDe(linha.data_embarque, clone.data_embarque),
      noFormatoDe(linha.data_entrega, clone.data_entrega),
      JSON.stringify(linhasHistorico(entregas, clientes, categoria)),
      String(clone.numero),
      categoria,
    );
  }
}

/**
 * Grava um ou mais clones numa só transação (com backup antes), refaz a carga e o PDF de cada um e
 * registra o histórico. `historico`: [{ numero, campo, de, para }]; cada linha leva o resultado do seu pedido.
 * O que falhar na carga ou no PDF não desfaz a gravação: o pedido fica em `pedidos_jbs_pendentes`
 * e a próxima sincronização refaz só essas duas etapas. Devolve { falhas: [{ numero, mensagem }] }.
 */
export async function gravarClonesAtualizados(db, clones, agir, historico = [], agora = new Date().toISOString()) {
  prepararAtualizacoesJbs(db);
  agir.backup?.();
  db.exec('BEGIN IMMEDIATE');
  try {
    for (const clone of clones) {
      db.prepare('UPDATE emissor_pedidos_clonagem SET payload = ? WHERE numero = ? AND categoria = ?').run(
        JSON.stringify(clone),
        String(clone.numero),
        categoriaDoClone(clone),
      );
      atualizarSemana(db, clone);
    }
    db.exec('COMMIT');
  } catch (causa) {
    db.exec('ROLLBACK');
    throw causa;
  }
  const falhas = [];
  for (const clone of clones) {
    try {
      await agir.sincronizar(clone);
      await agir.regerar(clone);
    } catch (causa) {
      // o pedido já foi gravado: o que falhou foi a carga ou o PDF
      falhas.push({ numero: String(clone.numero), mensagem: causa.message });
      db.prepare('INSERT OR IGNORE INTO pedidos_jbs_pendentes (numero, categoria) VALUES (?, ?)').run(String(clone.numero), categoriaDoClone(clone));
    }
  }
  const registrar = db.prepare('INSERT INTO pedidos_atualizados_jbs (quando, numero, campo, de, para, resultado) VALUES (?, ?, ?, ?, ?, ?)');
  for (const h of historico) {
    const falha = falhas.find((f) => f.numero === String(h.numero));
    registrar.run(agora, String(h.numero), h.campo, h.de ?? '', h.para ?? '', falha ? `erro: ${falha.mensagem}` : 'atualizado');
  }
  return { falhas };
}

/**
 * @param montado instrução montada pelo PDF (montarPedidoInstrucao)
 * @param agir { backup, sincronizar(clone), regerar(clone) }
 * @returns { numero, trocas, avisos }
 */
export async function atualizarPedidoComMontado(db, numero, montado, agir, agora = new Date().toISOString(), opcoes = {}) {
  prepararAtualizacoesJbs(db);
  const montados = [montado].flat();
  const instrucoes = montados.map((m) => ({ instFilial: m.instFilial, outrasCargas: m.outrasCargas, pedidosJbs: (m.entregas ?? []).map((e) => e.pedido_jbs) }));
  const candidatos = clonesEmAndamento(db).filter((c) => String(c.numero) === String(numero) && categoriaPermitidaCaixaria(categoriaDoClone(c)));
  if (!candidatos.length) throw erro(`o pedido ${numero} não está em andamento ou não é de caixaria`, 404);
  const ligados = candidatos.filter((c) => instrucoes.some((i) => entregasDaInstrucao(c, i).size > 0));
  if (!ligados.length) throw erro(`o pedido ${numero} não tem a Inst. Filial nem os pedidos JBS desta instrução`, 409);
  if (ligados.length > 1) throw erro(`há mais de um pedido ${numero}; atualize pelo Histórico de pedidos`, 409);
  const original = ligados[0];
  // pedidos JBS que já estão em outros pedidos HAJAN em andamento
  const emOutros = new Set(
    clonesEmAndamento(db)
      .filter((c) => !(String(c.numero) === String(numero) && categoriaDoClone(c) === categoriaDoClone(original)))
      .flatMap((c) => (c.entregas ?? []).map((e) => String(e.pedido_jbs ?? '')))
      .filter(Boolean),
  );
  const { clone, trocas, avisos } = aplicarMontadosAoClone(original, montados, emOutros, opcoes);
  if (!trocas.length) return { numero: String(numero), trocas, avisos };

  const { falhas } = await gravarClonesAtualizados(
    db,
    [clone],
    agir,
    trocas.map((t) => ({ numero: String(numero), campo: t.campo, de: t.de, para: t.para })),
    agora,
  );
  for (const falha of falhas) avisos.push(`O pedido foi atualizado, mas a carga ou o PDF não: ${falha.mensagem}`);
  return { numero: String(numero), trocas, avisos };
}
