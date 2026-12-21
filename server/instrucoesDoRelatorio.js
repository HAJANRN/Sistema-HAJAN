/**
 * Instruções filial do relatório de faturamento que não têm pedido nem constam na carteira da JBS.
 * O relatório traz o Código Instrução, a Inst. Filial e a unidade (Empresa de Entrega); com isso
 * dá para listar a carga em "Notas sem pedido" e pedir a instrução fechada, mesmo sem a NF no Drive.
 */
import { INICIO_DO_PAINEL } from './notasSemPedido.js';

const DIAS_ESQUECER = 60;
const CLIENTES_CORTADOS_DE_PARTIDA = ['KAENNE ALIMENTOS', 'ARAUJOFRIOS'];

const soDigitos = (t) => String(t ?? '').replace(/\D/g, '');
const normalizar = (t) =>
  String(t ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toUpperCase();
const arredondar = (v, casas) => Math.round(v * 10 ** casas) / 10 ** casas;

/** Cria as tabelas; a lista de clientes cortados só recebe os de partida na criação. */
export function prepararInstrucoesDoRelatorio(db) {
  db.exec(`CREATE TABLE IF NOT EXISTS instrucoes_do_relatorio (
    inst_filial TEXT PRIMARY KEY,
    instrucao TEXT NOT NULL,
    unidade TEXT NOT NULL DEFAULT '',
    clientes TEXT NOT NULL DEFAULT '[]',
    cidades TEXT NOT NULL DEFAULT '[]',
    pedidos TEXT NOT NULL DEFAULT '[]',
    nfs TEXT NOT NULL DEFAULT '[]',
    kg REAL NOT NULL DEFAULT 0,
    valor REAL NOT NULL DEFAULT 0,
    faturado_em TEXT,
    visto_em TEXT NOT NULL
  )`);
  const nova = !db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'clientes_ignorados'").get();
  db.exec('CREATE TABLE IF NOT EXISTS clientes_ignorados (nome TEXT PRIMARY KEY, em TEXT NOT NULL)');
  if (nova) {
    const inserir = db.prepare('INSERT OR IGNORE INTO clientes_ignorados (nome, em) VALUES (?, ?)');
    const em = new Date().toISOString();
    for (const nome of CLIENTES_CORTADOS_DE_PARTIDA) inserir.run(nome, em);
  }
}

const filialValida = (codigo) => /^[\d.\s]+$/.test(String(codigo ?? '')) && soDigitos(codigo) !== '';

/** Grava (ou atualiza) uma linha por Inst. Filial das vendas do relatório; devolução com revenda fica fora. */
export function guardarInstrucoesDoRelatorio(db, grupos, agora = new Date()) {
  prepararInstrucoesDoRelatorio(db);
  const visto = agora.toISOString();
  const gravar = db.prepare(`INSERT INTO instrucoes_do_relatorio
      (inst_filial, instrucao, unidade, clientes, cidades, pedidos, nfs, kg, valor, faturado_em, visto_em)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(inst_filial) DO UPDATE SET instrucao = excluded.instrucao, unidade = excluded.unidade,
      clientes = excluded.clientes, cidades = excluded.cidades, pedidos = excluded.pedidos, nfs = excluded.nfs,
      kg = excluded.kg, valor = excluded.valor, faturado_em = excluded.faturado_em, visto_em = excluded.visto_em`);
  const apagar = db.prepare('DELETE FROM instrucoes_do_relatorio WHERE inst_filial = ?');
  for (const g of grupos) {
    const b = g.billing ?? {};
    if (g.planNumber || !filialValida(b.instructionCode)) continue; // carga de PÇS tem o próprio fluxo
    const filial = soDigitos(b.instructionCode);
    if (normalizar(b.instruction).includes('DEVOL')) {
      apagar.run(filial);
      continue;
    }
    // venda e revenda contam (o relatório marca várias vendas reais como revenda); devolução não
    const faturadas = (b.invoices ?? []).filter((n) => n.kind !== 'devolucao');
    if (!faturadas.length) {
      apagar.run(filial);
      continue;
    }
    const notas = faturadas.map((n) => String(n.number));
    const kg = faturadas.reduce((t, n) => t + (Number(n.kg) || 0), 0);
    const valor = faturadas.reduce((t, n) => t + (Number(n.value) || 0), 0);
    gravar.run(
      filial,
      String(b.instructionNumber || filial),
      String(g.company ?? ''),
      JSON.stringify(b.clients ?? []),
      JSON.stringify(b.cities ?? []),
      JSON.stringify(b.erpOrders ?? []),
      JSON.stringify(notas),
      arredondar(kg, 3),
      arredondar(valor, 2),
      b.billedAt ?? null,
      visto,
    );
  }
  const limite = new Date(agora.getTime() - DIAS_ESQUECER * 86_400_000).toISOString();
  db.prepare('DELETE FROM instrucoes_do_relatorio WHERE visto_em < ?').run(limite);
}

export function clientesIgnorados(db) {
  prepararInstrucoesDoRelatorio(db);
  return db.prepare('SELECT nome FROM clientes_ignorados ORDER BY nome').all().map((l) => l.nome);
}

export function ignorarCliente(db, nome) {
  prepararInstrucoesDoRelatorio(db);
  const chave = normalizar(nome);
  if (!chave) throw new Error('nome do cliente vazio');
  db.prepare('INSERT OR IGNORE INTO clientes_ignorados (nome, em) VALUES (?, ?)').run(chave, new Date().toISOString());
}

export function reativarCliente(db, nome) {
  prepararInstrucoesDoRelatorio(db);
  db.prepare('DELETE FROM clientes_ignorados WHERE nome = ?').run(normalizar(nome));
}

const lerLista = (texto) => {
  try {
    const lista = JSON.parse(texto);
    return Array.isArray(lista) ? lista : [];
  } catch {
    return [];
  }
};

/**
 * Cargas do relatório que ainda não têm pedido nem constam na carteira, no mesmo formato de
 * `cargasDeCaixaria`, marcadas `semInstrucaoFechada`.
 */
export function cargasDoRelatorio(db, { instrucoesDePedidos, filiaisDaCarteira, notasDoDrive, numerosFaturados = [] }) {
  prepararInstrucoesDoRelatorio(db);
  const dePedidos = new Set([...instrucoesDePedidos].map(soDigitos).filter(Boolean));
  const daCarteira = new Set([...filiaisDaCarteira].map(soDigitos).filter(Boolean));
  const cortados = clientesIgnorados(db);
  const faturadas = new Set([...numerosFaturados].map(String));
  const driveDaFilial = new Map();
  for (const nota of notasDoDrive) {
    const filial = soDigitos(nota.inst_filial);
    if (filial) driveDaFilial.set(filial, [...(driveDaFilial.get(filial) ?? []), nota]);
  }

  const porInstrucao = new Map();
  const linhas = db.prepare('SELECT * FROM instrucoes_do_relatorio ORDER BY faturado_em, inst_filial').all();
  for (const l of linhas) {
    if (dePedidos.has(l.inst_filial) || daCarteira.has(l.inst_filial)) continue;
    if (!l.faturado_em || l.faturado_em < INICIO_DO_PAINEL) continue;
    const nfs = lerLista(l.nfs);
    if (nfs.length && nfs.every((n) => faturadas.has(String(n)))) continue; // já é de um pedido faturado
    const clientes = lerLista(l.clientes).map((c) => String(c).trim()).filter(Boolean);
    const cortado = (c) => cortados.some((x) => normalizar(c).startsWith(x));
    if (clientes.length && clientes.every(cortado)) continue;

    const drive = driveDaFilial.get(l.inst_filial);
    const notas = drive?.length
      ? drive
      : nfs.map((numero) => ({
          chave: `relatorio:${numero}`,
          numero: String(numero),
          emissao: l.faturado_em,
          doRelatorio: true,
        }));
    const kg = drive?.length ? drive.reduce((s, n) => s + (Number(n.peso_liquido) || 0), 0) : l.kg;
    const valor = drive?.length ? drive.reduce((s, n) => s + (Number(n.valor) || 0), 0) : l.valor;
    const nomes = drive?.length
      ? drive.map((n) => String(n.destinatario ?? '').trim()).filter(Boolean)
      : clientes.filter((c) => !cortado(c));

    const atual = porInstrucao.get(l.instrucao) ?? {
      instrucao: l.instrucao,
      filiais: [],
      data: null,
      notas: [],
      kg: 0,
      valor: 0,
      clientes: [],
      semInstrucaoFechada: true,
    };
    porInstrucao.set(l.instrucao, {
      ...atual,
      filiais: [...atual.filiais, { instFilial: l.inst_filial, unidade: l.unidade }],
      data: [atual.data, l.faturado_em].filter(Boolean).sort()[0] ?? null,
      notas: [...atual.notas, ...notas],
      kg: arredondar(atual.kg + kg, 3),
      valor: arredondar(atual.valor + valor, 2),
      clientes: [...new Set([...atual.clientes, ...nomes])],
    });
  }
  return [...porInstrucao.values()].sort((a, b) => String(b.data ?? '').localeCompare(String(a.data ?? '')));
}

/** A carteira da JBS vale: a carga do relatório some se alguma filial dela já está na carteira. */
export function unirCargas(daCarteira, doRelatorio) {
  const filiais = new Set(daCarteira.flatMap((c) => c.filiais.map((f) => soDigitos(f.instFilial))));
  const instrucoes = new Set(daCarteira.map((c) => String(c.instrucao)));
  const novas = doRelatorio.filter(
    (c) => !instrucoes.has(String(c.instrucao)) && !c.filiais.some((f) => filiais.has(soDigitos(f.instFilial))),
  );
  return [...daCarteira, ...novas];
}
