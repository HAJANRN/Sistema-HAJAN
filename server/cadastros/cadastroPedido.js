/**
 * Edição, pelo pop-up do pedido, do cliente e do produto que as telas de pedido usam
 * (emissor_clientes e emissor_produtos). A importação das planilhas apaga e recria essas tabelas:
 * o que foi alterado aqui fica em emissor_ajustes e é reaplicado depois de importar.
 */

import { aplicarNosPedidos, clonesEmAndamento } from './cadastroNosPedidos.js';
import { marcarBaseAlterada } from '../base/versaoBase.js';

const erro = (mensagem, status = 400) => Object.assign(new Error(mensagem), { status, publico: true });

const texto = (max) => (valor) => String(valor ?? '').trim().slice(0, max);

const ENTIDADES = {
  cliente: {
    tabela: 'emissor_clientes',
    rotulo: 'cliente',
    campos: {
      prazo_padrao: texto(60),
      cnpj: texto(20),
      cidade: texto(80),
      uf: (valor) => texto(2)(valor).toUpperCase(),
      status_cliente: texto(40),
      observacao: texto(500),
    },
    // coluna do pop-up → coluna do Cadastros base (cad_clientes_lojas)
    cadastro: { tabela: 'cad_clientes_lojas', colunas: { prazo_padrao: 'prazo_padrao', cidade: 'cidade', uf: 'uf' } },
  },
  produto: {
    tabela: 'emissor_produtos',
    rotulo: 'produto',
    campos: {
      descricao: (valor) => {
        const nome = texto(160)(valor);
        if (!nome) throw erro('a descrição do produto não pode ficar vazia');
        return nome;
      },
      unidade: (valor) => texto(10)(valor) || 'kg',
      peso: (valor) => {
        const peso = Number(String(valor ?? '').replace(',', '.'));
        if (!Number.isFinite(peso) || peso <= 0 || peso > 10000) throw erro('peso inválido');
        return peso;
      },
      categoria: texto(20),
    },
    cadastro: { tabela: 'cad_produtos', colunas: { descricao: 'descricao', unidade: 'unidade', peso: 'peso_padrao', categoria: 'categoria' } },
  },
};

function entidade(tipo) {
  const config = Object.hasOwn(ENTIDADES, tipo) ? ENTIDADES[tipo] : null;
  if (!config) throw erro('cadastro desconhecido', 404);
  return config;
}

function prepararAjustes(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS emissor_ajustes (
      tipo TEXT NOT NULL,
      codigo TEXT NOT NULL,
      campo TEXT NOT NULL,
      valor,
      alterado_em TEXT NOT NULL,
      PRIMARY KEY (tipo, codigo, campo)
    )
  `);
}

export function lerCadastroDoPedido(db, tipo, codigo) {
  const config = entidade(tipo);
  const colunas = Object.keys(config.campos).map((c) => `COALESCE(${c}, '') AS ${c}`);
  const nome = tipo === 'cliente' ? 'nome_formatado AS nome' : 'descricao AS nome';
  const linha = db.prepare(`SELECT codigo, ${nome}, ${colunas.join(', ')} FROM ${config.tabela} WHERE codigo = ?`).get(String(codigo));
  if (!linha) throw erro(`${config.rotulo} ${codigo} não está no cadastro`, 404);
  return { ...linha };
}

const gravarNaTabela = (db, tabela, codigo, colunas, valores) =>
  db.prepare(`UPDATE ${tabela} SET ${colunas.map((c) => `${c} = ?`).join(', ')} WHERE codigo = ?`).run(...valores, codigo);

/** Leva a mudança para o Cadastros base, quando o registro existe lá com o mesmo código. */
function espelharNoCadastro(db, config, codigo, mudancas) {
  const existe = db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(config.cadastro.tabela);
  if (!existe) return;
  const pares = Object.entries(mudancas).filter(([campo]) => config.cadastro.colunas[campo]);
  if (!pares.length) return;
  gravarNaTabela(
    db,
    config.cadastro.tabela,
    codigo,
    pares.map(([campo]) => config.cadastro.colunas[campo]),
    pares.map(([, valor]) => (valor === '' ? null : valor)),
  );
}

/** Campos que, ao mudar, exigem refazer os pedidos em andamento que usam o cliente ou o produto. */
const AFETAM_PEDIDOS = {
  cliente: ['prazo_padrao', 'cnpj', 'cidade', 'uf'],
  produto: ['descricao', 'unidade', 'peso', 'categoria'],
};

/** Carrega os módulos de arquivos e cargas só quando há pedido a refazer (e não nos testes). */
let carregarAgentes = async (db) => (await import('../emissor/pedidosRegerar.js')).agentesReais(db);
export const trocarAgentes = (funcao) => {
  carregarAgentes = funcao;
};

/** Depois de gravar: leva a mudança aos pedidos em andamento, sem segurar a resposta da tela. */
function levarAosPedidos(db, tipo, antes, depois, mudancas) {
  if (!Object.keys(mudancas).some((campo) => AFETAM_PEDIDOS[tipo]?.includes(campo))) return;
  if (!clonesEmAndamento(db).length) return;
  const cadastro = { tipo, codigo: String(depois.codigo), nome: depois.nome, antes, depois };
  void carregarAgentes(db)
    .then((agentes) => aplicarNosPedidos(db, cadastro, agentes))
    .catch((e) => console.error('cadastro nos pedidos em andamento:', e));
}

/** Grava só os campos que mudaram; devolve o registro como ficou. */
export function salvarCadastroDoPedido(db, tipo, codigo, dados, agora = new Date().toISOString()) {
  const config = entidade(tipo);
  const atual = lerCadastroDoPedido(db, tipo, codigo);
  const mudancas = {};
  for (const [campo, normalizar] of Object.entries(config.campos)) {
    if (!Object.hasOwn(dados ?? {}, campo)) continue;
    const valor = normalizar(dados[campo]);
    if (valor !== atual[campo]) mudancas[campo] = valor;
  }
  const campos = Object.keys(mudancas);
  if (!campos.length) return atual;
  prepararAjustes(db);
  db.exec('BEGIN IMMEDIATE');
  try {
    gravarNaTabela(db, config.tabela, atual.codigo, campos, Object.values(mudancas));
    espelharNoCadastro(db, config, atual.codigo, mudancas);
    const ajuste = db.prepare('INSERT OR REPLACE INTO emissor_ajustes (tipo, codigo, campo, valor, alterado_em) VALUES (?, ?, ?, ?, ?)');
    for (const [campo, valor] of Object.entries(mudancas)) ajuste.run(tipo, atual.codigo, campo, valor, agora);
    db.exec('COMMIT');
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  }
  const depois = lerCadastroDoPedido(db, tipo, codigo);
  marcarBaseAlterada();
  levarAosPedidos(db, tipo, atual, depois, mudancas);
  return depois;
}

/** Depois da importação das planilhas (dentro da transação dela). */
export function reaplicarAjustes(db) {
  prepararAjustes(db);
  for (const { tipo, codigo, campo, valor } of db.prepare('SELECT tipo, codigo, campo, valor FROM emissor_ajustes').all()) {
    const config = ENTIDADES[tipo];
    if (config?.campos[campo]) gravarNaTabela(db, config.tabela, codigo, [campo], [valor]);
  }
}
