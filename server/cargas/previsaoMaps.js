import { ordemDeEntrega } from './paradas.js';
import { ErroGoogle, temposDosTrechos } from './googleRotas.js';
import { origemDaUnidade } from '../cadastros/origemUnidade.js';
import { saidaDoCarro } from './saidaDoCarro.js';

const normalizar = (texto) =>
  String(texto ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toUpperCase()
    .replace(/[^A-Z0-9 ]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

/** Depois de um erro de chave ou de cota, nenhuma consulta nova até reiniciar o servidor ou recalcular um carro. */
let parado = null;
export const reiniciarPrevisaoMaps = () => {
  parado = null;
};

export function prepararPrevisaoMaps(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS previsao_maps (
      order_id TEXT PRIMARY KEY,
      assinatura TEXT NOT NULL,
      saida TEXT NOT NULL,
      trechos TEXT NOT NULL,
      calculada_em TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS previsao_maps_falhas (
      order_id TEXT PRIMARY KEY,
      assinatura TEXT NOT NULL,
      saida TEXT NOT NULL,
      tentativas INTEGER NOT NULL,
      ultima_em TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS previsao_maps_uso (
      dia TEXT PRIMARY KEY,
      consultas INTEGER NOT NULL,
      ultimo_erro TEXT
    );
  `);
}

/** Texto estável da origem e das paradas (ordem de seq), sem acento nem diferença de maiúscula. */
export const assinaturaDoPedido = (origem, paradas) =>
  // v2: os trechos guardados passaram a ter distância; resultados antigos (só segundos) não valem mais
  `v2|${[origem, ...paradas].map((ponto) => `${normalizar(ponto.cidade)}|${String(ponto.uf ?? '').toUpperCase()}`).join('>')}`;

/** Depois de uma falha, o mesmo carro (mesmas paradas e saída) só é tentado de novo após a espera, e no máximo 3 vezes. */
const ESPERA_APOS_FALHA_MS = 6 * 3600 * 1000;
const MAX_TENTATIVAS = 3;

function falhaGuardada(db, orderId, assinatura, saida) {
  const falha = db.prepare('SELECT assinatura, saida, tentativas, ultima_em FROM previsao_maps_falhas WHERE order_id = ?').get(orderId);
  return falha && falha.assinatura === assinatura && falha.saida === saida ? falha : null;
}

const aguardandoNovaTentativa = (falha, agora) =>
  falha.tentativas >= MAX_TENTATIVAS || agora.getTime() - Date.parse(falha.ultima_em) < ESPERA_APOS_FALHA_MS;

const hojeISO = (agora) => agora.toLocaleDateString('sv-SE');

function linhaGuardada(db, orderId) {
  return db.prepare('SELECT assinatura, saida, trechos FROM previsao_maps WHERE order_id = ?').get(orderId) ?? null;
}

/** Tempos guardados do carro, só se a assinatura (origem + paradas) ainda for a mesma. */
export function lerPrevisaoMaps(db, orderId, assinatura) {
  const linha = linhaGuardada(db, orderId);
  if (!linha || linha.assinatura !== assinatura) return null;
  return { saida: linha.saida, trechos: JSON.parse(linha.trechos) };
}

/** Cidade e UF de saída da unidade: o que está em cad_unidades ou, se vazio, o que o nome indica. */
export function origemDaSigla(db, sigla) {
  const unidade = db.prepare('SELECT nome, cidade, uf FROM cad_unidades WHERE upper(sigla) = upper(?)').get(sigla ?? '');
  if (!unidade) return null;
  if (unidade.cidade && unidade.uf) return { cidade: unidade.cidade, uf: unidade.uf };
  return origemDaUnidade(sigla, unidade.nome);
}

const usoDoDia = (db, dia) => db.prepare('SELECT consultas, ultimo_erro FROM previsao_maps_uso WHERE dia = ?').get(dia) ?? { consultas: 0, ultimo_erro: null };

function registrarUso(db, dia, erro) {
  db.prepare(
    `INSERT INTO previsao_maps_uso (dia, consultas, ultimo_erro) VALUES (?, 1, ?)
     ON CONFLICT(dia) DO UPDATE SET consultas = consultas + 1, ultimo_erro = COALESCE(?, ultimo_erro)`,
  ).run(dia, erro, erro);
}

function registrarFalha(db, orderId, assinatura, saida, agora) {
  const anterior = falhaGuardada(db, orderId, assinatura, saida);
  db.prepare(
    `INSERT INTO previsao_maps_falhas (order_id, assinatura, saida, tentativas, ultima_em) VALUES (?, ?, ?, ?, ?)
     ON CONFLICT(order_id) DO UPDATE SET assinatura = excluded.assinatura, saida = excluded.saida,
       tentativas = excluded.tentativas, ultima_em = excluded.ultima_em`,
  ).run(orderId, assinatura, saida, (anterior?.tentativas ?? 0) + 1, agora.toISOString());
}

/**
 * Consulta o Google e guarda os tempos do carro, se ainda não estiverem guardados para estas paradas e esta saída.
 * Nunca lança. `ignorarTeto` vale só para o recálculo pedido pelo administrador.
 */
export async function calcularPedido(pedido, deps) {
  try {
    if (parado) return 'parado';
    const origem = origemDaSigla(deps.db, pedido.route);
    const paradas = ordemDeEntrega(pedido.deliveries).map((e) => ({ cidade: e.city, uf: e.uf }));
    if (!origem || paradas.length === 0 || paradas.some((p) => !String(p.cidade ?? '').trim())) return 'sem-origem';
    const saida = saidaDoCarro(deps.notasDoPedido(pedido), pedido);
    if (!saida) return 'sem-saida';
    const assinatura = assinaturaDoPedido(origem, paradas);
    const guardada = linhaGuardada(deps.db, pedido.id);
    if (guardada && guardada.assinatura === assinatura && guardada.saida === saida) return 'atual';
    if (!deps.chave) return 'erro';
    const falha = falhaGuardada(deps.db, pedido.id, assinatura, saida);
    if (falha && !deps.ignorarTeto && aguardandoNovaTentativa(falha, deps.agora())) return 'erro';
    const dia = hojeISO(deps.agora());
    if (!deps.ignorarTeto && usoDoDia(deps.db, dia).consultas >= deps.teto) return 'teto';
    try {
      const trechos = await temposDosTrechos({ origem, paradas, saida }, { chave: deps.chave, buscar: deps.buscar, agora: deps.agora });
      registrarUso(deps.db, dia, null);
      deps.db
        .prepare(
          `INSERT INTO previsao_maps (order_id, assinatura, saida, trechos, calculada_em) VALUES (?, ?, ?, ?, ?)
           ON CONFLICT(order_id) DO UPDATE SET assinatura = excluded.assinatura, saida = excluded.saida,
             trechos = excluded.trechos, calculada_em = excluded.calculada_em`,
        )
        .run(pedido.id, assinatura, saida, JSON.stringify(trechos), deps.agora().toISOString());
      deps.db.prepare('DELETE FROM previsao_maps_falhas WHERE order_id = ?').run(pedido.id);
      return 'calculado';
    } catch (erro) {
      registrarUso(deps.db, dia, String(erro.message).slice(0, 300));
      if (erro instanceof ErroGoogle && erro.fatal) parado = erro.message;
      else registrarFalha(deps.db, pedido.id, assinatura, saida, deps.agora());
      console.error('previsão Google Maps:', erro.message);
      return 'erro';
    }
  } catch (erro) {
    console.error('previsão Google Maps:', erro);
    return 'erro';
  }
}

/** Pedido (com paradas) do banco, no formato de `calcularPedido`. */
export function carregarPedido(db, id) {
  const pedido = db
    .prepare(
      'SELECT id, route, ship_date, COALESCE(delivery_date_override, delivery_date) AS delivery_date FROM orders WHERE id = ?',
    )
    .get(id);
  if (!pedido) return null;
  const deliveries = db.prepare('SELECT seq, city, uf FROM deliveries WHERE order_id = ? ORDER BY seq').all(id).map((e) => ({ ...e }));
  return { id: pedido.id, route: pedido.route, shipDate: pedido.ship_date, deliveryDate: pedido.delivery_date, deliveries };
}

/** Caixaria recente com nota: calcula o que falta. Pára ao bater no teto ou num erro fatal. */
let recalculando = false;

export async function recalcularPendentes(deps, { janelaDias = 14, hoje = hojeISO(deps.agora()) } = {}) {
  const resumo = { calculados: 0, ignorados: 0 };
  if (recalculando) return resumo;
  recalculando = true;
  try {
    const limite = new Date(`${hoje}T12:00:00`);
    limite.setDate(limite.getDate() - janelaDias);
    const ids = deps.db
      .prepare(
        "SELECT id FROM orders WHERE type = 'CXS' AND COALESCE(delivery_date_override, delivery_date) >= ? ORDER BY COALESCE(delivery_date_override, delivery_date)",
      )
      .all(hojeISO(limite))
      .map((linha) => linha.id);
    for (const id of ids) {
      const pedido = carregarPedido(deps.db, id);
      const resultado = pedido ? await calcularPedido(pedido, deps) : 'erro';
      if (resultado === 'calculado') resumo.calculados += 1;
      else if (resultado !== 'atual') resumo.ignorados += 1;
      if (resultado === 'parado' || resultado === 'teto') break;
    }
  } catch (erro) {
    console.error('previsão Google Maps:', erro);
  } finally {
    recalculando = false;
  }
  return resumo;
}

export function situacaoPrevisaoMaps(db, deps) {
  const uso = usoDoDia(db, hojeISO(deps.agora()));
  return { chaveConfigurada: Boolean(deps.chave), consultasHoje: uso.consultas, teto: deps.teto, parado: parado !== null, ultimoErro: parado ?? uso.ultimo_erro };
}
