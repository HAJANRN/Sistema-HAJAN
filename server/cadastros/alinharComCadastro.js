/**
 * O Cadastros base manda: o que as telas de pedido leem (emissor_clientes e emissor_produtos) é
 * levado a ficar igual a ele. Roda uma vez no servidor, depois de cada importação de planilhas e
 * sob demanda (Administração e TI). Cada troca passa por `salvarCadastroDoPedido`, então vale
 * também nos pedidos em andamento, sobrevive à próxima importação e não zera nada: campo vazio
 * no Cadastros nunca apaga o que o pedido já tem. Código vazio, 0 ou repetido fica de fora.
 */
import { atualizar } from './cadastros.js';
import { salvarCadastroDoPedido } from './cadastroPedido.js';

const texto = (valor) => String(valor ?? '').trim();
const igual = (a, b) => texto(a).toLowerCase() === texto(b).toLowerCase();
const ehKg = (unidade) => texto(unidade).toLowerCase() === 'kg';
const usavel = (codigo) => codigo !== '' && codigo !== '0';

const existe = (db, tabela) =>
  Boolean(db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(tabela));

/** Quantas linhas de `tabela` têm cada código (no Cadastros, só as ativas: cópias inativas não contam). */
function repeticoes(db, tabela, soAtivas = false) {
  const mapa = new Map();
  for (const { codigo, n } of db.prepare(`SELECT codigo, COUNT(*) AS n FROM ${tabela} ${soAtivas ? 'WHERE ativo = 1 ' : ''}GROUP BY codigo`).all()) {
    mapa.set(texto(codigo), n);
  }
  return mapa;
}

function diferencasDeClientes(db) {
  if (!existe(db, 'cad_clientes_lojas') || !existe(db, 'emissor_clientes')) return [];
  const doPedido = new Map(db.prepare('SELECT * FROM emissor_clientes').all().map((c) => [texto(c.codigo), c]));
  const noPedido = repeticoes(db, 'emissor_clientes');
  const noCadastro = repeticoes(db, 'cad_clientes_lojas', true);
  const campos = ['prazo_padrao', 'cnpj', 'cidade', 'uf', 'observacao'];
  const achadas = [];
  for (const loja of db.prepare('SELECT * FROM cad_clientes_lojas WHERE ativo = 1').all()) {
    const codigo = texto(loja.codigo);
    if (!usavel(codigo) || noCadastro.get(codigo) !== 1 || noPedido.get(codigo) !== 1) continue;
    const atual = doPedido.get(codigo);
    const mudancas = {};
    for (const campo of campos) {
      if (texto(loja[campo]) && !igual(loja[campo], atual[campo])) mudancas[campo] = texto(loja[campo]);
    }
    if (Object.keys(mudancas).length) {
      achadas.push({ tipo: 'cliente', codigo, nome: atual.nome_formatado, atual, mudancas });
    }
  }
  return achadas;
}

function diferencasDeProdutos(db) {
  if (!existe(db, 'cad_produtos') || !existe(db, 'emissor_produtos')) return [];
  const doPedido = new Map(db.prepare('SELECT * FROM emissor_produtos').all().map((p) => [texto(p.codigo), p]));
  const noPedido = repeticoes(db, 'emissor_produtos');
  const noCadastro = repeticoes(db, 'cad_produtos', true);
  const achadas = [];
  for (const produto of db.prepare('SELECT * FROM cad_produtos WHERE ativo = 1').all()) {
    const codigo = texto(produto.codigo);
    if (!usavel(codigo) || noCadastro.get(codigo) !== 1 || noPedido.get(codigo) !== 1) continue;
    const atual = doPedido.get(codigo);
    const mudancas = {};
    if (texto(produto.descricao) && texto(produto.descricao) !== texto(atual.descricao)) mudancas.descricao = texto(produto.descricao);
    if (texto(produto.unidade) && !igual(produto.unidade, atual.unidade)) mudancas.unidade = texto(produto.unidade);
    if (texto(produto.categoria) && !igual(produto.categoria, atual.categoria)) mudancas.categoria = texto(produto.categoria);
    // em kg a quantidade já é o peso: o pedido guarda 1 e o peso do cadastro não se aplica
    const unidadeFinal = mudancas.unidade ?? atual.unidade;
    const peso = Number(produto.peso_padrao);
    if (!ehKg(unidadeFinal) && peso > 0 && peso <= 10000 && peso !== Number(atual.peso)) mudancas.peso = peso;
    if (Object.keys(mudancas).length) achadas.push({ tipo: 'produto', codigo, nome: atual.descricao, atual, mudancas });
  }
  return achadas;
}

/**
 * Deixa o pedido igual ao Cadastros base. Com `simular`, só devolve o que mudaria.
 * Devolve { trocas: [{ tipo, codigo, nome, campo, de, para }], erros: [texto] }.
 */
export function alinharPedidoComCadastro(db, { simular = false } = {}) {
  const trocas = [];
  const erros = [];
  for (const item of [...diferencasDeClientes(db), ...diferencasDeProdutos(db)]) {
    const campoDoPedido = (campo) => (item.tipo === 'produto' && campo === 'peso' ? 'peso' : campo);
    for (const [campo, para] of Object.entries(item.mudancas)) {
      trocas.push({ tipo: item.tipo, codigo: item.codigo, nome: item.nome, campo, de: texto(item.atual[campoDoPedido(campo)]), para: texto(para) });
    }
    if (simular) continue;
    try {
      salvarCadastroDoPedido(db, item.tipo, item.codigo, item.mudancas);
    } catch (erro) {
      erros.push(`${item.nome} (${item.codigo}): ${erro.message}`);
    }
  }
  return { trocas, erros };
}

/**
 * Na primeira vez, o que o pedido tinha de certo e o Cadastros tinha de antigo (decidido pela
 * Administração em 2026-12-11): o Cadastros é corrigido para o valor do pedido. Só vale se o
 * Cadastros ainda estiver com o valor antigo visto na época, para não desfazer edição posterior.
 */
export const PEDIDO_VALE_NO_CADASTRO = [
  { tipo: 'cliente', codigo: '3758403', campo: 'prazo_padrao', cadastro: '09 dias' },
  { tipo: 'cliente', codigo: '2296529', campo: 'prazo_padrao', cadastro: '09 dias' },
  { tipo: 'cliente', codigo: '2097346', campo: 'prazo_padrao', cadastro: '21/28/35 dias' },
  { tipo: 'cliente', codigo: '2646033', campo: 'prazo_padrao', cadastro: '21/28/35 dias' },
  { tipo: 'cliente', codigo: '2082353', campo: 'cidade', cadastro: 'CATOLÉ DO ROCHA' },
  { tipo: 'produto', codigo: '367646', campo: 'peso', cadastro: '50' },
  { tipo: 'produto', codigo: '371832', campo: 'peso', cadastro: '12' },
  { tipo: 'produto', codigo: '366081', campo: 'peso', cadastro: '11.6' },
  { tipo: 'produto', codigo: '372675', campo: 'peso', cadastro: '11.6' },
  { tipo: 'produto', codigo: '366073', campo: 'peso', cadastro: '49.4' },
];

const CADASTRO_DE = {
  cliente: { entidade: 'lojas', tabela: 'cad_clientes_lojas', coluna: (campo) => campo },
  produto: { entidade: 'produtos', tabela: 'cad_produtos', coluna: (campo) => (campo === 'peso' ? 'peso_padrao' : campo) },
};

/** Devolve quantos itens do Cadastros foram (ou seriam) corrigidos para o valor do pedido. */
function corrigirCadastroComPedido(db, lista, { simular }) {
  let corrigidos = 0;
  for (const item of lista) {
    const alvo = CADASTRO_DE[item.tipo];
    const tabelaPedido = item.tipo === 'cliente' ? 'emissor_clientes' : 'emissor_produtos';
    if (!existe(db, alvo.tabela) || !existe(db, tabelaPedido)) continue;
    const coluna = alvo.coluna(item.campo);
    const doCadastro = db.prepare(`SELECT id, ${coluna} AS valor FROM ${alvo.tabela} WHERE codigo = ? AND ativo = 1`).all(item.codigo);
    const doPedido = db.prepare(`SELECT * FROM ${tabelaPedido} WHERE codigo = ?`).all(item.codigo);
    if (doCadastro.length !== 1 || doPedido.length !== 1) continue;
    if (texto(doCadastro[0].valor) !== item.cadastro) continue;
    const valor = doPedido[0][item.campo];
    if (texto(valor) === '' || texto(valor) === item.cadastro) continue;
    corrigidos += 1;
    if (!simular) atualizar(alvo.entidade, doCadastro[0].id, { [coluna]: valor }, db);
  }
  return corrigidos;
}

/** Uma vez só por servidor/banco: a primeira vez que o Cadastros passa a mandar. */
export function alinharUmaVez(
  db,
  chave = 'cadastro-manda-2026-12',
  agora = new Date().toISOString(),
  antesDeMudar = null,
  pedidoVale = PEDIDO_VALE_NO_CADASTRO,
) {
  db.exec('CREATE TABLE IF NOT EXISTS cadastro_alinhamentos (chave TEXT PRIMARY KEY, feito_em TEXT NOT NULL, trocas INTEGER NOT NULL)');
  if (db.prepare('SELECT 1 FROM cadastro_alinhamentos WHERE chave = ?').get(chave)) return null;
  const aCorrigir = corrigirCadastroComPedido(db, pedidoVale, { simular: true });
  // só para decidir se vale fazer backup antes (a lista final de trocas sai depois da correção)
  const { trocas } = alinharPedidoComCadastro(db, { simular: true });
  if ((trocas.length || aCorrigir) && antesDeMudar) antesDeMudar();
  corrigirCadastroComPedido(db, pedidoVale, { simular: false });
  const resultado = alinharPedidoComCadastro(db);
  if (resultado.erros.length === 0) {
    db.prepare('INSERT INTO cadastro_alinhamentos (chave, feito_em, trocas) VALUES (?, ?, ?)').run(chave, agora, resultado.trocas.length);
  }
  return { ...resultado, cadastroCorrigido: aCorrigir };
}
