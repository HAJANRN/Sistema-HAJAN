/**
 * Todo pedido gerado aparece em Cargas, sem esperar a planilha do S:. A carga nascida aqui não
 * tem `source_file`: quando a planilha do mesmo pedido chegar, ela assume (e mantém o status das
 * entregas). Só essas cargas acompanham substituir, renumerar e excluir do Histórico.
 */
import { avisarAgendamento } from '../notificacoes/avisoAgendamento.js';
import { clienteFinalEsc, ehEsc, nomeComClienteFinal } from '../emissor/emissorRegras.js';
import { ajusteDoArquivo, esquecerExclusao, mexidaEmCargas, moverCarga } from './gestaoCargas.js';
import { criarNotificacao } from '../notificacoes/notificacoes.js';
import { bancoNotificacoes } from '../notificacoes/notificacoesRoutes.js';
import { orderIdOf } from '../parsers/orderXlsx.js';
import { esquecerTransporte, renumerarTransporte } from './transporteInstrucao.js';
import { marcarAlterado } from '../base/store.js';

const hojeISO = () => new Date().toLocaleDateString('sv-SE');
const ehKg = (unidade) => String(unidade ?? '').trim().toLowerCase() === 'kg';

const TIPOS = { PÇS: 'PCS', PCS: 'PCS', CXS: 'CXS', CHQ: 'CHQ', SPG: 'SPG' };
const tiposDoPedido = (categorias = []) =>
  [...new Set(categorias.flatMap((categoria) => String(categoria ?? '').split('-'))
    .map((categoria) => TIPOS[categoria.toUpperCase()])
    .filter(Boolean))];
/** No início do servidor, só pedidos com entrega daqui a este tanto de dias para trás. */
export const DIAS_PARA_TRAZER = 14;

const temCargas = (db) => Boolean(db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'orders'").get());

const isoDe = (texto) => {
  const br = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(String(texto ?? ''));
  if (br) return `${br[3]}-${br[2]}-${br[1]}`;
  return /^\d{4}-\d{2}-\d{2}$/.test(String(texto ?? '')) ? String(texto) : null;
};

const semCodigo = (nome) => String(nome ?? '').replace(/\s*\(\d+\)\s*$/, '').trim();

export function cadastro(db) {
  return {
    categorias: new Map(db.prepare('SELECT codigo, categoria FROM emissor_produtos').all().map((p) => [String(p.codigo), p.categoria])),
    clientes: new Map(
      db
        .prepare("SELECT nome_formatado AS nome, COALESCE(cidade,'') AS cidade, COALESCE(uf,'') AS uf FROM emissor_clientes")
        .all()
        .map((c) => [c.nome, c]),
    ),
  };
}

/** Linhas de produto do clone (o formato antigo traz "40 - Nome" em `produto`). */
function produtoDoClone(p, categorias) {
  const antigo = /^(\S+)\s*-\s*(.+)$/.exec(String(p.produto ?? ''));
  const codigo = String(p.codigo ?? antigo?.[1] ?? '').trim();
  const qtd = Number(p.qtd) || 0;
  return {
    codigo,
    nome: String(p.descricao ?? antigo?.[2] ?? '').trim(),
    categoria: String(p.categoria ?? '').trim() || String(categorias.get(codigo) ?? '').trim() || 'PÇS',
    kg: qtd * (ehKg(p.unidade) ? 1 : Number(p.peso) || 0) || null,
    caixas: String(p.unidade ?? '').trim().toLowerCase() === 'cx' ? qtd : null,
  };
}

/** Uma carga por categoria do pedido, no mesmo formato que a planilha produziria. */
export function cargasDoPedido(clone, { categorias, clientes }) {
  const numero = String(clone?.numero ?? '').trim();
  const entrega = isoDe(clone?.data_entrega);
  const rota = String(clone?.unidade ?? '').trim().split(/\s*-\s*/)[0].toUpperCase();
  if (!/^\d{1,10}$/.test(numero) || !entrega || !/^[A-Z]{2,5}$/.test(rota)) return [];

  const porTipo = new Map();
  // pedido da aba Caixaria é só CXS, SPG ou CHQ: nada dele vira carga de PÇS
  const doPedido = tiposDoPedido([clone.categoria]);
  const caixaria = doPedido.length > 0 && !doPedido.includes('PCS');
  const tipoPadrao = caixaria ? doPedido[0] : 'PCS';
  (clone.entregas ?? []).forEach((e, indice) => {
    const esc = ehEsc(e.cliente) || ehEsc(e.destino);
    // operação 3 "SEM DESTINO" descarrega no próprio cliente
    const destino = String(e.destino ?? '').trim();
    const local = (destino === 'SEM DESTINO' ? '' : destino) || String(e.cliente ?? '').trim();
    const dados = clientes.get(local) ?? clientes.get(e.cliente);
    const final = clienteFinalEsc(e);
    const produtos = (e.produtos ?? []).map((p) => produtoDoClone(p, categorias));
    const grupos = new Map();
    for (const produto of produtos) {
      const doProduto = TIPOS[produto.categoria.toUpperCase()] ?? tipoPadrao;
      const tipo = caixaria && doProduto === 'PCS' ? tipoPadrao : doProduto;
      grupos.set(tipo, [...(grupos.get(tipo) ?? []), produto]);
    }
    if (esc && !grupos.size) grupos.set(tipoPadrao, []);
    for (const [tipo, itens] of grupos) {
      const kg = itens.reduce((soma, i) => soma + (i.kg ?? 0), 0);
      const linha = {
        seq: indice + 1,
        name: nomeComClienteFinal(semCodigo(local), final),
        city: final?.cidade || (dados?.cidade ?? ''),
        uf: final?.cidade ? final.uf : (dados?.uf ?? ''),
        weightKg: (esc && Number(e.peso_manual)) || kg || null,
        items: itens.map((i) => ({ code: i.codigo, name: i.nome, kg: i.kg, boxes: i.caixas })),
      };
      porTipo.set(tipo, [...(porTipo.get(tipo) ?? []), linha]);
    }
  });

  return [...porTipo].map(([type, deliveries]) => ({
    id: orderIdOf({ type, number: Number(numero), revision: 'R0', route: rota }),
    type,
    number: Number(numero),
    revision: 'R0',
    route: rota,
    shipDate: isoDe(clone.data_embarque),
    deliveryDate: entrega,
    deliveries,
  }));
}

const cargasDoNumero = (db, numero) =>
  db.prepare('SELECT id, type, revision, route, delivery_date, source_file FROM orders WHERE number = ?').all(Number(numero));

const JANELA_MESMO_PEDIDO = 30 * 86_400_000;
const mesAntes = (dia) => new Date(Date.parse(dia) - JANELA_MESMO_PEDIDO).toISOString().slice(0, 10);
const numeroDaRevisao = (carga) => Number(String(carga.revision).replace(/\D/g, '')) || 0;

/** Cartão de planilha que o pedido substituído atualiza: mesma unidade e época, revisão mais nova. */
const cartaoDaPlanilha = (existentes, carga) =>
  existentes
    .filter(
      (c) =>
        c.source_file && c.type === carga.type && c.route === carga.route &&
        Math.abs(Date.parse(c.delivery_date) - Date.parse(carga.deliveryDate)) <= JANELA_MESMO_PEDIDO,
    )
    .sort((a, b) => numeroDaRevisao(b) - numeroDaRevisao(a))[0];

/**
 * Escreve o pedido no cartão que veio da planilha. Ele continua sendo o da planilha (mesmo id,
 * arquivo, exclusão e renumeração); só o conteúdo muda, até a planilha mudar no S:.
 */
function atualizarCartao(db, cartao, carga) {
  db.exec('SAVEPOINT cartao_do_pedido');
  try {
    gravarCarga(db, { ...carga, id: cartao.id });
    // o PDF ligado era o do pedido antigo
    db.prepare('UPDATE orders SET site_sobre_mtime = source_mtime, pdf_file = NULL WHERE id = ?').run(cartao.id);
    // o faturamento casa pelo total: só muda quando todas as entregas têm peso
    db.prepare(
      `UPDATE orders SET total_kg = (SELECT SUM(weight_kg) FROM deliveries WHERE order_id = ?)
        WHERE id = ? AND total_kg IS NOT NULL
          AND NOT EXISTS (SELECT 1 FROM deliveries WHERE order_id = ? AND weight_kg IS NULL)`,
    ).run(cartao.id, cartao.id, cartao.id);
    db.exec('RELEASE cartao_do_pedido');
  } catch (erro) {
    db.exec('ROLLBACK TO cartao_do_pedido; RELEASE cartao_do_pedido');
    throw erro;
  }
}

/** Planilha alterada retoma o cartão: os pesos escritos pelo site saem para os dela entrarem. */
export function devolverCartao(db, id, arquivo) {
  if (!temCargas(db)) return;
  const { changes } = db
    .prepare('UPDATE orders SET site_sobre_mtime = NULL WHERE id = ? AND source_file = ? AND site_sobre_mtime IS NOT NULL')
    .run(id, arquivo);
  if (changes) db.prepare('UPDATE deliveries SET weight_kg = NULL WHERE order_id = ?').run(id);
}

/** O site atualizou este cartão e a planilha (ou o PDF) do S: não mudou desde então. */
export function atualizadaPeloSite(db, id, mtime = null) {
  if (!temCargas(db)) return false;
  return Boolean(
    db
      .prepare('SELECT 1 FROM orders WHERE id = ? AND site_sobre_mtime >= COALESCE(?, source_mtime)')
      .get(id, mtime),
  );
}

function gravarCarga(db, carga) {
  const agora = new Date().toISOString();
  db.prepare(
    `INSERT INTO orders (id, type, number, revision, route, ship_date, delivery_date, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET route = excluded.route, ship_date = excluded.ship_date,
       delivery_date = excluded.delivery_date, updated_at = excluded.updated_at`,
  ).run(carga.id, carga.type, carga.number, carga.revision, carga.route, carga.shipDate, carga.deliveryDate, agora);
  const seqs = carga.deliveries.map((d) => d.seq);
  db.prepare(`DELETE FROM deliveries WHERE order_id = ? AND seq NOT IN (${seqs.map(() => '?').join(',')})`).run(carga.id, ...seqs);
  const inserir = db.prepare(
    `INSERT INTO deliveries (order_id, seq, name, city, uf, weight_kg, products) VALUES (?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(order_id, seq) DO UPDATE SET name = excluded.name, city = excluded.city, uf = excluded.uf,
       weight_kg = excluded.weight_kg, products = excluded.products`,
  );
  for (const d of carga.deliveries) {
    inserir.run(carga.id, d.seq, d.name, d.city, d.uf, d.weightKg, d.items.length ? JSON.stringify(d.items) : null);
  }
}

function avisar(carga) {
  try {
    avisarAgendamento(carga, { hoje: hojeISO(), criar: (dados) => criarNotificacao(bancoNotificacoes(), dados) });
  } catch (erro) {
    console.error('aviso de agendamento:', erro.message);
  }
}

/**
 * Deixa as cargas nascidas do pedido iguais a ele. Não recria a que foi excluída em Cargas; carga
 * vinda de planilha só muda com `assumirPlanilha`. Devolve os tipos que a planilha ainda comanda.
 * Com `somenteNovas`, só cria o que ainda não existe. Com `pedidoNovo` (número que não estava no
 * Histórico), uma exclusão antiga com o mesmo número não vale para ele. Com `gerado` (alguém gerou
 * o pedido agora), a exclusão também não vale para as cargas de caixaria.
 */
export function sincronizarCargas(db, clone, { somenteNovas = false, pedidoNovo = false, assumirPlanilha = false, gerado = false } = {}) {
  // Importado do Emissor Local: a carga dele vem da planilha, e o clone não guarda a categoria.
  if (!temCargas(db) || clone.importado) return [];
  const desejadas = cargasDoPedido(clone, cadastro(db));
  const tiposDoClone = new Set(desejadas.map((carga) => carga.type));
  const existentes = cargasDoNumero(db, clone.numero).filter((carga) => tiposDoClone.has(carga.type));
  const daPlanilha = new Set(existentes.filter((c) => c.source_file).map((c) => c.type));
  const doSistema = existentes.filter((c) => !c.source_file);
  let mudou = false;

  for (const carga of desejadas) {
    if (daPlanilha.has(carga.type)) {
      const cartao = assumirPlanilha ? cartaoDaPlanilha(existentes, carga) : undefined;
      if (cartao) {
        atualizarCartao(db, cartao, carga);
        daPlanilha.delete(carga.type);
        mudou = true;
      }
      continue;
    }
    const anterior = doSistema.find((c) => c.type === carga.type);
    if (anterior && somenteNovas) continue;
    if (pedidoNovo) esquecerExclusao(carga.id);
    // quem gera o pedido quer vê-lo em Cargas, mesmo que o cartão tenha sido excluído antes. Em PÇS só
    // vale a exclusão do próprio cartão (R0): a de um cartão de planilha (r1...) continua valendo.
    if (gerado) esquecerExclusao(carga.id, undefined, { qualquerRevisao: carga.type !== 'PCS' });
    const alvo = ajusteDoArquivo(carga);
    if (!alvo) continue;
    // o cartão da planilha excluído ou renumerado em Cargas não volta como cartão novo
    if (alvo === carga && !anterior && !pedidoNovo && mexidaEmCargas(carga, mesAntes(carga.deliveryDate))) continue;
    // renumerada em Cargas: o ajuste aponta para a carga com o número novo
    if (alvo.number !== carga.number && somenteNovas) continue;
    if (anterior && anterior.id !== alvo.id) moverCarga(db, anterior.id, alvo.id, alvo.number);
    if (db.prepare('SELECT source_file FROM orders WHERE id = ?').get(alvo.id)?.source_file) continue;
    gravarCarga(db, alvo);
    mudou = true;
    if (!anterior) avisar(alvo);
  }

  if (!somenteNovas) {
    const tipos = new Set(desejadas.map((c) => c.type));
    for (const sobra of doSistema.filter((c) => !tipos.has(c.type))) {
      db.prepare('DELETE FROM orders WHERE id = ?').run(sobra.id);
      mudou = true;
    }
  }
  if (mudou) marcarAlterado();
  return [...daPlanilha].filter((tipo) => desejadas.some((c) => c.type === tipo));
}

/** O pedido aparece em Cargas, com um cartão de cada tipo que ele pede? */
export function temCartaoDoPedido(db, clone) {
  if (!temCargas(db)) return false;
  const desejadas = cargasDoPedido(clone, cadastro(db));
  return (
    desejadas.length > 0 &&
    desejadas.every((c) => db.prepare('SELECT 1 FROM orders WHERE number = ? AND type = ?').get(c.number, c.type))
  );
}

/** Pedido excluído no Histórico: as cargas que nasceram dele saem junto. */
export function removerCargasDoPedido(db, numero, categorias = []) {
  esquecerTransporte(db, numero, categorias);
  if (!temCargas(db)) return;
  const tipos = tiposDoPedido(categorias);
  const filtroTipo = tipos.length ? ` AND type IN (${tipos.map(() => '?').join(', ')})` : '';
  const { changes } = db.prepare(`DELETE FROM orders WHERE number = ? AND source_file IS NULL${filtroTipo}`)
    .run(Number(numero), ...tipos);
  if (changes) marcarAlterado();
}

/** Pedido renumerado no Histórico: leva junto as cargas que nasceram dele, com o status. */
export function renumerarCargasDoPedido(db, numero, novo, categorias = []) {
  renumerarTransporte(db, numero, novo, categorias);
  if (!temCargas(db)) return;
  const tipos = tiposDoPedido(categorias);
  const filtroTipo = tipos.length ? ` AND type IN (${tipos.map(() => '?').join(', ')})` : '';
  for (const carga of db.prepare(`SELECT id, type, revision, route FROM orders WHERE number = ? AND source_file IS NULL${filtroTipo}`)
    .all(Number(numero), ...tipos)) {
    const novoId = orderIdOf({ ...carga, number: Number(novo) });
    if (db.prepare('SELECT 1 FROM orders WHERE id = ?').get(novoId)) db.prepare('DELETE FROM orders WHERE id = ?').run(carga.id);
    else moverCarga(db, carga.id, novoId, Number(novo));
  }
  marcarAlterado();
}

/**
 * Chegou a planilha de um pedido que já estava em Cargas pelo sistema: ela assume. Se a rota ou a
 * revisão mudaram, a carga é movida para o id da planilha, levando status e anexos.
 */
export function entregarParaPlanilha(db, pedido) {
  if (!temCargas(db)) return;
  const doSistema = db
    .prepare('SELECT id FROM orders WHERE type = ? AND number = ? AND source_file IS NULL')
    .all(pedido.type, pedido.number);
  for (const { id } of doSistema) {
    // o peso calculado aqui não pode ganhar do que a planilha trouxer
    db.prepare('UPDATE deliveries SET weight_kg = NULL WHERE order_id = ?').run(id);
    if (id === pedido.id) continue;
    if (db.prepare('SELECT 1 FROM orders WHERE id = ?').get(pedido.id)) db.prepare('DELETE FROM orders WHERE id = ?').run(id);
    else moverCarga(db, id, pedido.id, pedido.number);
  }
}

/** A última geração do pedido veio depois de o cartão ser excluído em Cargas? Então vale a geração. */
function geradoDepoisDaExclusao(db, clone, geradoEm) {
  return cargasDoPedido(clone, cadastro(db)).some((carga) =>
    db
      .prepare('SELECT 1 FROM pedidos_ajustes WHERE id_planilha LIKE ? AND id_atual IS NULL AND alterado_em < ?')
      .get(carga.type === 'PCS' ? carga.id : carga.id.replace(/-r\d+-/, '-r%-'), geradoEm),
  );
}

/**
 * Pedidos gerados antes desta regra (ou numa queda) entram em Cargas quando o servidor sobe. Cartão
 * excluído em Cargas só volta se o pedido foi gerado de novo depois da exclusão.
 */
export function trazerPedidosGerados(db, hoje = hojeISO()) {
  const limite = new Date(`${hoje}T12:00:00Z`);
  limite.setUTCDate(limite.getUTCDate() - DIAS_PARA_TRAZER);
  const desde = limite.toISOString().slice(0, 10);
  for (const linha of db.prepare('SELECT numero, payload, criado_em FROM emissor_pedidos_clonagem ORDER BY criado_em, numero').all()) {
    try {
      const clone = JSON.parse(linha.payload);
      if ((isoDe(clone.data_entrega) ?? '') >= desde) {
        sincronizarCargas(db, clone, { somenteNovas: true, gerado: geradoDepoisDaExclusao(db, clone, linha.criado_em) });
      }
    } catch (erro) {
      console.error(`pedido ${linha.numero} não entrou em Cargas:`, erro.message);
    }
  }
}
