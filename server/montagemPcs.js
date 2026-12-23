/**
 * Montagem de carga PÇS: lojas que já receberam PÇS, grupos de clientes (sugeridos pelo
 * histórico e confirmados pelo escritório) e montagens de carreta salvas.
 *
 * Tudo vem do que já está no banco: entregas dos pedidos PÇS (orders/deliveries), notas do
 * faturamento do ERP (billing → peso por cliente) e cadastro do Emissor (código → nome). Peso que
 * não tem nota fica sem valor: a tela pede para digitar, nunca inventa.
 */
import { gravar } from './emissorBanco.js';
import { proximoNumeroSerie } from './emissorJbsMontagem.js';
import { listarRegras, prepararRegras } from './regrasClientesPcs.js';

/** Até este peso a carga cabe num bitruck; acima disso é carreta. */
export const LIMITE_BITRUCK_KG = 18000;

const GENERICAS = new Set([
  'SUP', 'SUPER', 'SUPERMERCADO', 'SUPERMERCADOS', 'MERCADO', 'MERCADINHO', 'COM', 'COMERCIO',
  'COMERCIAL', 'CIA', 'DIST', 'DISTRIBUIDORA', 'DISTRIBUICAO', 'FILIAL', 'LOJA', 'ATACADAO',
  'ATACADO', 'ATACADISTA', 'ATACAREJO', 'HIPER', 'LTDA', 'ME', 'EPP', 'E', 'DE', 'DA', 'DO', 'DAS',
  'DOS', 'FRIOS', 'ALIMENTOS', 'CARNES', 'CENTRAL', 'CD', 'CEREALISTA', 'VAREJISTA', 'COMPRAS',
  'IND', 'INDUSTRIA', 'PRODUCAO', 'REDE', 'GRUPO', 'NOVA', 'NOVO',
]);

const semAcento = (texto) => texto.normalize('NFD').replace(/[̀-ͯ]/g, '');

/** Nome da entrega como aparece no pedido, sem a marca de regra "#(...)#" e sem o "(código)". */
export function nomeLimpo(nome) {
  return String(nome ?? '')
    .replace(/#\(.*?\)#/g, ' ')
    .replace(/\(\s*\d+\s*\)\s*$/, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Chave estável de uma loja (maiúsculas, sem acento e sem pontuação). */
export function chaveLoja(nome) {
  return semAcento(nomeLimpo(nome).toUpperCase())
    .replace(/[^A-Z0-9 ]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Código do cliente quando o nome da entrega traz "(1234567)". */
export function codigoNoNome(nome) {
  return /\((\d{3,})\)\s*$/.exec(String(nome ?? ''))?.[1] ?? null;
}

/**
 * Marca que agrupa lojas da mesma rede: primeira palavra que não é genérica; iniciais soltas
 * ("J L", "I L") levam junto a palavra seguinte para não juntar redes diferentes.
 */
export function marcaDaLoja(nome) {
  const palavras = chaveLoja(nome).split(' ').filter(Boolean);
  const uteis = palavras.filter((p) => !GENERICAS.has(p));
  if (!uteis.length) return null;
  const marca = [];
  for (const palavra of uteis) {
    marca.push(palavra);
    if (palavra.length > 1) break;
  }
  return marca.join(' ');
}

const ESCRITORIO = /^(ESC\b|SEM DESTINO)/;

export function prepararMontagem(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS pcs_grupos (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      nome TEXT NOT NULL,
      cor TEXT,
      ativo INTEGER NOT NULL DEFAULT 1,
      criado_em TEXT NOT NULL,
      atualizado_em TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS pcs_grupo_lojas (
      chave_loja TEXT PRIMARY KEY,
      grupo_id INTEGER NOT NULL REFERENCES pcs_grupos(id) ON DELETE CASCADE,
      nome TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS pcs_sugestoes_descartadas (
      marca TEXT PRIMARY KEY,
      descartada_em TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS pcs_montagens (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      titulo TEXT NOT NULL,
      rota TEXT,
      data_embarque TEXT,
      data_entrega TEXT,
      capacidade_kg REAL,
      paradas TEXT NOT NULL,
      pedido_id TEXT,
      criado_em TEXT NOT NULL,
      atualizado_em TEXT NOT NULL
    );
  `);
  return db;
}

let pronto = false;
function banco() {
  const db = gravar();
  if (!pronto) {
    prepararMontagem(db);
    pronto = true;
  }
  return db;
}

const erro = (mensagem, status = 400) => Object.assign(new Error(mensagem), { status, publico: true });
const agora = () => new Date().toISOString();

/** Nome do cadastro do Emissor por código, para casar a nota (código do cliente) com a entrega. */
function nomesDoEmissor(db) {
  const mapa = new Map();
  try {
    for (const linha of db.prepare('SELECT codigo, nome_formatado FROM emissor_clientes').all()) {
      mapa.set(String(linha.codigo), chaveLoja(linha.nome_formatado));
    }
  } catch {
    // banco sem as tabelas do Emissor (testes antigos): segue sem casamento por código
  }
  return mapa;
}

/**
 * Notas de venda de cada pedido PÇS (a mesma nota aparece em vários arquivos de faturamento:
 * conta uma vez só) e o peso de cada uma ligado à loja da entrega quando o código/nome casa.
 * Nota que não casa com nenhuma loja (ex.: faturada para o CD da rede, que redistribui) fica em
 * `semLoja`, com o nome de quem foi faturado.
 */
function pesosPorPedido(db, pedidos, entregasPorPedido) {
  const nomes = nomesDoEmissor(db);
  const resultado = new Map(); // pedido -> { porLoja: Map(chave -> kg), semLoja: Map(codigo -> {nome, kg}), total }
  const ids = pedidos.map((p) => p.id);
  if (!ids.length) return resultado;
  const linhas = db
    .prepare(`SELECT order_id, data FROM billing WHERE order_id IN (${ids.map(() => '?').join(',')})`)
    .all(...ids);
  const notasPorPedido = new Map();
  for (const { order_id: pedido, data } of linhas) {
    let info;
    try {
      info = JSON.parse(data);
    } catch {
      continue;
    }
    const notas = notasPorPedido.get(pedido) ?? new Map();
    for (const nota of info.invoices ?? []) {
      if (nota.kind && nota.kind !== 'venda') continue;
      const kg = Number(nota.kg);
      if (!Number.isFinite(kg) || kg <= 0) continue;
      notas.set(`${nota.number}|${nota.series ?? ''}`, nota);
    }
    notasPorPedido.set(pedido, notas);
  }
  for (const [pedido, notas] of notasPorPedido) {
    // faturamento sem nota de venda (só devolução, ou ainda vazio) não conta como pedido faturado
    if (!notas.size) continue;
    const entregas = entregasPorPedido.get(pedido) ?? [];
    const porCodigo = new Map(entregas.filter((e) => e.codigo).map((e) => [e.codigo, e.chave]));
    const chaves = new Set(entregas.map((e) => e.chave));
    const porLoja = new Map();
    const semLoja = new Map();
    let total = 0;
    for (const nota of notas.values()) {
      const kg = Number(nota.kg);
      total += kg;
      const codigo = nota.clientCode ? String(nota.clientCode) : null;
      let chave = codigo ? porCodigo.get(codigo) : null;
      const candidatosNome = [codigo ? nomes.get(codigo) : null, nota.clientOfficial ? chaveLoja(nota.clientOfficial) : null].filter(Boolean);
      for (const nome of candidatosNome) {
        if (chave) break;
        if (chaves.has(nome)) chave = nome;
        else {
          // "COM. QUEIROZ & CIA (Santa Delmira)" na entrega x "COM. QUEIROZ & CIA" no cadastro
          const parecidas = [...chaves].filter((c) => c.startsWith(`${nome} `) || nome.startsWith(`${c} `));
          if (parecidas.length === 1) chave = parecidas[0];
        }
      }
      if (chave) {
        porLoja.set(chave, (porLoja.get(chave) ?? 0) + kg);
      } else {
        const id = codigo ?? nomeLimpo(nota.client) ?? '?';
        const atual = semLoja.get(id) ?? { codigo, nome: nomeLimpo(nota.clientOfficial || nota.client) || id, kg: 0 };
        atual.kg += kg;
        semLoja.set(id, atual);
      }
    }
    resultado.set(pedido, { porLoja, semLoja, total });
  }
  return resultado;
}

function lerPedidosPcs(db) {
  const pedidos = db
    .prepare("SELECT id, number, route, ship_date, COALESCE(delivery_date_override, delivery_date) AS delivery_date, plates FROM orders WHERE type = 'PCS' ORDER BY ship_date DESC, id")
    .all();
  const entregas = db
    .prepare(
      `SELECT d.order_id, d.seq, d.name, d.city, d.uf FROM deliveries d
       JOIN orders o ON o.id = d.order_id WHERE o.type = 'PCS' ORDER BY d.order_id, d.seq`,
    )
    .all();
  const porPedido = new Map();
  for (const e of entregas) {
    const lista = porPedido.get(e.order_id) ?? [];
    lista.push({
      seq: e.seq,
      nome: nomeLimpo(e.name),
      chave: chaveLoja(e.name),
      codigo: codigoNoNome(e.name),
      cidade: e.city || null,
      uf: e.uf && e.uf.length === 2 && e.uf !== 'BR' ? e.uf : null,
    });
    porPedido.set(e.order_id, lista);
  }
  return { pedidos, porPedido };
}

const media = (lista) => (lista.length ? Math.round(lista.reduce((a, b) => a + b, 0) / lista.length) : null);

/**
 * Histórico PÇS: lojas (frequência, rotas, posição típica na rota, peso médio das notas da loja)
 * e "faturado como" — quem recebe a nota quando ela não é da própria loja (ex.: CD da rede), com o
 * peso médio por carga e as lojas que costumam ir nessas cargas sem nota própria.
 */
export function historicoPcs(db = banco()) {
  const { pedidos, porPedido } = lerPedidosPcs(db);
  const pesos = pesosPorPedido(db, pedidos, porPedido);
  const lojas = new Map();
  const faturados = new Map();
  for (const pedido of pedidos) {
    const entregas = porPedido.get(pedido.id) ?? [];
    const peso = pesos.get(pedido.id);
    const vistas = new Set();
    entregas.forEach((entrega, indice) => {
      if (!entrega.chave || vistas.has(entrega.chave)) return;
      vistas.add(entrega.chave);
      const loja = lojas.get(entrega.chave) ?? {
        chave: entrega.chave,
        nome: entrega.nome,
        cidade: null,
        uf: null,
        codigo: null,
        vezes: 0,
        ultimo_embarque: null,
        rotas: {},
        posicoes: [],
        pesos: [],
      };
      loja.vezes += 1;
      // pedidos vêm do mais novo para o mais antigo: o primeiro nome/cidade visto é o atual
      if (!loja.cidade && entrega.cidade) loja.cidade = entrega.cidade;
      if (!loja.uf && entrega.uf) loja.uf = entrega.uf;
      if (!loja.codigo && entrega.codigo) loja.codigo = entrega.codigo;
      if (!loja.ultimo_embarque) loja.ultimo_embarque = pedido.ship_date;
      loja.rotas[pedido.route] = (loja.rotas[pedido.route] ?? 0) + 1;
      if (entregas.length > 1) loja.posicoes.push(indice / (entregas.length - 1));
      const kg = peso?.porLoja.get(entrega.chave);
      if (kg) loja.pesos.push(kg);
      lojas.set(entrega.chave, loja);
    });
    if (!peso) continue;
    const semNota = [...vistas].filter((chave) => !peso.porLoja.has(chave) && !ESCRITORIO.test(chave));
    for (const [id, item] of peso.semLoja) {
      const fat = faturados.get(id) ?? { id, codigo: item.codigo, nome: item.nome, cargas: 0, pesos: [], lojas: new Map(), ultimo_embarque: null };
      fat.cargas += 1;
      fat.pesos.push(item.kg);
      if (!fat.ultimo_embarque) fat.ultimo_embarque = pedido.ship_date;
      for (const chave of semNota) fat.lojas.set(chave, (fat.lojas.get(chave) ?? 0) + 1);
      faturados.set(id, fat);
    }
  }
  const listaLojas = [...lojas.values()]
    .map((loja) => ({
      chave: loja.chave,
      nome: loja.nome,
      cidade: loja.cidade,
      uf: loja.uf,
      codigo: loja.codigo,
      vezes: loja.vezes,
      ultimo_embarque: loja.ultimo_embarque,
      rotas: loja.rotas,
      escritorio: ESCRITORIO.test(loja.chave),
      posicao_media: loja.posicoes.length
        ? Math.round((loja.posicoes.reduce((a, b) => a + b, 0) / loja.posicoes.length) * 1000) / 1000
        : null,
      peso_medio_kg: media(loja.pesos),
      notas_com_peso: loja.pesos.length,
    }))
    .sort((a, b) => b.vezes - a.vezes || a.nome.localeCompare(b.nome));
  const listaFaturados = [...faturados.values()]
    .map((fat) => ({
      id: fat.id,
      codigo: fat.codigo,
      nome: fat.nome,
      cargas: fat.cargas,
      peso_medio_kg: media(fat.pesos),
      ultimo_embarque: fat.ultimo_embarque,
      // loja que foi em mais da metade dessas cargas sem nota própria
      lojas: [...fat.lojas.entries()]
        .filter(([, vezes]) => vezes * 2 > fat.cargas)
        .map(([chave]) => chave)
        .sort(),
    }))
    .sort((a, b) => b.cargas - a.cargas || a.nome.localeCompare(b.nome));
  return { lojas: listaLojas, faturados: listaFaturados, pesos, pedidos, porPedido };
}

export const lojasPcs = (db = banco()) => historicoPcs(db).lojas;

function grupoCompleto(db, grupo, lojasPorChave) {
  const membros = db
    .prepare('SELECT chave_loja, nome FROM pcs_grupo_lojas WHERE grupo_id = ? ORDER BY nome')
    .all(grupo.id)
    .map((m) => lojasPorChave.get(m.chave_loja) ?? { chave: m.chave_loja, nome: m.nome, vezes: 0, peso_medio_kg: null });
  return { ...grupo, ativo: !!grupo.ativo, lojas: membros };
}

/**
 * Sugestões de grupo para lojas ainda sem grupo (2+ lojas cada), fora as descartadas:
 *  - "marca": mesmo nome de rede (QUEIROZ, PONTO KENTE, J L MEDEIROS...);
 *  - "faturamento": lojas que vão juntas nas cargas faturadas para o mesmo cliente (CD da rede).
 */
export function sugerirGrupos(db, lojas, faturados = []) {
  const agrupadas = new Set(db.prepare('SELECT chave_loja FROM pcs_grupo_lojas').all().map((l) => l.chave_loja));
  const descartadas = new Set(db.prepare('SELECT marca FROM pcs_sugestoes_descartadas').all().map((l) => l.marca));
  const livres = new Map(lojas.filter((l) => !l.escritorio && !agrupadas.has(l.chave)).map((l) => [l.chave, l]));
  const sugestoes = [];
  const porMarca = new Map();
  for (const loja of livres.values()) {
    const marca = marcaDaLoja(loja.nome);
    if (!marca || descartadas.has(marca)) continue;
    const lista = porMarca.get(marca) ?? [];
    lista.push(loja);
    porMarca.set(marca, lista);
  }
  for (const [marca, lista] of porMarca) {
    if (lista.length >= 2) sugestoes.push({ marca, tipo: 'marca', nome: marca, motivo: 'mesmo nome de rede', lojas: lista });
  }
  for (const fat of faturados) {
    const marca = `FATURADO ${fat.id}`;
    if (descartadas.has(marca)) continue;
    const lista = fat.lojas.map((chave) => livres.get(chave)).filter(Boolean);
    if (lista.length < 2) continue;
    sugestoes.push({
      marca,
      tipo: 'faturamento',
      nome: fat.nome,
      motivo: `faturadas juntas como ${fat.nome} em ${fat.cargas} carga(s), média ${fat.peso_medio_kg} kg`,
      lojas: lista,
    });
  }
  return sugestoes
    .map((s) => ({ ...s, vezes: s.lojas.reduce((soma, l) => soma + l.vezes, 0) }))
    .sort((a, b) => b.vezes - a.vezes || a.marca.localeCompare(b.marca));
}

export function panorama(db = banco()) {
  const { lojas, faturados } = historicoPcs(db);
  const porChave = new Map(lojas.map((l) => [l.chave, l]));
  const grupos = db
    .prepare('SELECT * FROM pcs_grupos WHERE ativo = 1 ORDER BY nome')
    .all()
    .map((g) => grupoCompleto(db, g, porChave));
  const rotas = db
    .prepare("SELECT route AS rota, COUNT(*) AS pedidos, MAX(ship_date) AS ultimo FROM orders WHERE type = 'PCS' GROUP BY route ORDER BY pedidos DESC")
    .all();
  const pedidos = db
    .prepare("SELECT id, number AS numero, route AS rota, ship_date AS embarque, COALESCE(delivery_date_override, delivery_date) AS entrega, plates AS placa FROM orders WHERE type = 'PCS' ORDER BY ship_date DESC, id LIMIT 60")
    .all();
  return {
    limite_bitruck_kg: LIMITE_BITRUCK_KG,
    lojas,
    faturados,
    grupos,
    sugestoes: sugerirGrupos(db, lojas, faturados),
    regras: listarRegras(prepararRegras(db)),
    rotas,
    pedidos,
    precos: ultimosPrecos(db),
    costume: costumePorLoja(db),
    proximo_numero_pcs: proximoNumeroPcs(db),
    cliente_por_loja: clientePorLoja(db),
    faturamento_anterior: faturamentoAnterior(db),
    unidades: unidadesDeSaida(db),
  };
}

/** Cliente já escolhido para cada loja numa montagem salva (o mais recente vale). */
export function clientePorLoja(db) {
  const porLoja = {};
  for (const linha of db.prepare('SELECT paradas FROM pcs_montagens ORDER BY atualizado_em, id').all()) {
    let paradas;
    try {
      paradas = JSON.parse(linha.paradas);
    } catch {
      continue;
    }
    for (const parada of paradas) if (parada.cliente) porLoja[parada.chave] = parada.cliente;
  }
  return porLoja;
}

/** Unidades ativas com cidade/UF do cadastro: a saída da carga para ordenar a entrega. */
function unidadesDeSaida(db) {
  const existe = db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'cad_unidades'").get();
  if (!existe) return [];
  return db
    .prepare('SELECT sigla, nome, cidade, uf FROM cad_unidades WHERE ativo = 1 AND sigla IS NOT NULL ORDER BY sigla')
    .all()
    .map((u) => ({ sigla: u.sigla, nome: u.nome, cidade: u.cidade ?? null, uf: u.uf ?? null }));
}

/** Entrega em operação 3 no clone: número 3 ou o texto "Operação 3: …" do Emissor Local. */
const ehOperacao3 = (operacao) => Number(operacao) === 3 || /^\s*opera[çc][ãa]o\s*3\b/i.test(String(operacao ?? ''));

/**
 * Último cliente de faturamento de cada cliente de remessa, tirado das entregas em operação 3
 * dos pedidos emitidos (cliente = quem é faturado, destino = loja que recebe). Chave como em
 * `chaveCliente`. Só o que já aconteceu: sem histórico, a loja fica sem sugestão.
 */
export function faturamentoAnterior(db) {
  const porRemessa = {};
  let linhas = [];
  try {
    linhas = db.prepare('SELECT numero, criado_em, payload FROM emissor_pedidos_clonagem ORDER BY criado_em, numero').all();
  } catch {
    return porRemessa;
  }
  for (const linha of linhas) {
    let payload;
    try {
      payload = JSON.parse(linha.payload);
    } catch {
      continue;
    }
    for (const entrega of Array.isArray(payload?.entregas) ? payload.entregas : []) {
      if (!ehOperacao3(entrega?.operacao)) continue;
      const destino = String(entrega?.destino ?? '').trim();
      const cliente = String(entrega?.cliente ?? '').trim();
      if (!destino || !cliente || /SEM DESTINO/i.test(destino)) continue;
      const chave = chaveCliente(destino);
      if (chave) porRemessa[chave] = { cliente, numero: String(linha.numero), data: String(linha.criado_em ?? '').slice(0, 10) };
    }
  }
  return porRemessa;
}

/**
 * Próximo nº da série PÇS (2000–2999), seguindo o acompanhamento de cargas: maior nº PÇS dos
 * pedidos importados e dos já emitidos por este sistema, mais um. Número fora da faixa (digitação
 * errada, outra série) não conta. Sem nenhum, devolve null e o formulário mantém o seu.
 */
export function proximoNumeroPcs(db = banco()) {
  const numeros = db.prepare("SELECT number FROM orders WHERE type = 'PCS'").all().map((l) => Number(l.number));
  try {
    for (const l of db.prepare('SELECT numero FROM emissor_pedidos_semana').all()) numeros.push(Number(l.numero));
  } catch {
    // banco sem o histórico do Emissor: vale só o acompanhamento
  }
  return proximoNumeroSerie('PÇS', numeros) || null;
}

/**
 * Chave do cliente para o último preço: o código do cadastro quando o nome traz "(1234567)";
 * sem código (ou "(0)", dos escritórios) vale o nome. A tela usa a mesma regra.
 */
export function chaveCliente(nome) {
  const codigo = codigoNoNome(nome);
  if (codigo && !/^0+$/.test(codigo)) return codigo;
  return chaveLoja(nome) || null;
}

/** Código do produto no clone: `codigo` (este sistema) ou o rótulo "119 - Língua" do Emissor Local. */
function codigoDoProduto(produto) {
  const codigo = String(produto?.codigo ?? '').trim();
  if (codigo) return codigo;
  return /^\s*([^\s-][^-]*?)\s+-\s/.exec(String(produto?.produto ?? ''))?.[1]?.trim() ?? '';
}

/**
 * Último preço usado em pedidos emitidos (clone de cada pedido), por cliente e produto e só por
 * produto. Preço zero não conta (linha de brinde/ajuste). Nada é estimado: sem histórico fica de fora.
 */
export function ultimosPrecos(db) {
  const porCliente = {};
  const porProduto = {};
  let linhas = [];
  try {
    linhas = db.prepare('SELECT numero, criado_em, payload FROM emissor_pedidos_clonagem ORDER BY criado_em, numero').all();
  } catch {
    return { porCliente, porProduto };
  }
  for (const linha of linhas) {
    let payload;
    try {
      payload = JSON.parse(linha.payload);
    } catch {
      continue;
    }
    for (const entrega of Array.isArray(payload?.entregas) ? payload.entregas : []) {
      const cliente = chaveCliente(entrega?.cliente);
      for (const produto of Array.isArray(entrega?.produtos) ? entrega.produtos : []) {
        const codigo = codigoDoProduto(produto);
        const preco = Number(produto?.preco);
        if (!codigo || !Number.isFinite(preco) || preco <= 0) continue;
        const registro = { preco, numero: String(linha.numero), data: String(linha.criado_em ?? '').slice(0, 10) };
        porProduto[codigo] = registro;
        if (cliente) (porCliente[cliente] ??= {})[codigo] = registro;
      }
    }
  }
  return { porCliente, porProduto };
}

/**
 * Produto de costume de cada loja: os produtos PÇS (do cadastro, categoria PÇS ou vazia) da última
 * entrega dela nos pedidos emitidos. Em operação 3 a loja é o destino (o cliente é quem fatura).
 * Entrega sem produto PÇS não conta; sem histórico a loja fica de fora. Chave como em `chaveCliente`.
 */
export function costumePorLoja(db) {
  const porLoja = {};
  let linhas = [];
  let pcs;
  try {
    // A categoria vem da planilha como foi digitada: "Pçs", Ç decomposto, espaços.
    const ehPcs = (categoria) => ['PÇS', ''].includes(String(categoria ?? '').normalize('NFC').trim().toUpperCase());
    pcs = new Set(
      db
        .prepare('SELECT codigo, categoria FROM emissor_produtos')
        .all()
        .filter((l) => ehPcs(l.categoria))
        .map((l) => String(l.codigo).trim()),
    );
    linhas = db.prepare('SELECT numero, criado_em, payload FROM emissor_pedidos_clonagem ORDER BY criado_em, numero').all();
  } catch {
    return porLoja;
  }
  for (const linha of linhas) {
    let payload;
    try {
      payload = JSON.parse(linha.payload);
    } catch {
      continue;
    }
    // a mesma loja pode ter duas entregas no pedido (ponta de agulha faturada separada): junta
    const doPedido = new Map();
    for (const entrega of Array.isArray(payload?.entregas) ? payload.entregas : []) {
      const nome = String((ehOperacao3(entrega?.operacao) ? entrega?.destino : entrega?.cliente) ?? '').trim();
      if (!nome || /SEM DESTINO/i.test(nome) || ESCRITORIO.test(nome.toUpperCase())) continue;
      const chave = chaveCliente(nome);
      if (!chave) continue;
      const codigos = doPedido.get(chave) ?? [];
      doPedido.set(chave, codigos);
      for (const produto of Array.isArray(entrega?.produtos) ? entrega.produtos : []) {
        const codigo = codigoDoProduto(produto);
        if (codigo && pcs.has(codigo) && !codigos.includes(codigo)) codigos.push(codigo);
      }
    }
    for (const [chave, codigos] of doPedido) {
      if (codigos.length) porLoja[chave] = { codigos, numero: String(linha.numero), data: String(linha.criado_em ?? '').slice(0, 10) };
    }
  }
  return porLoja;
}

const COR = /^#[0-9a-f]{6}$/i;

function validarGrupo(entrada, db, idAtual = null) {
  const nome = String(entrada.nome ?? '').trim();
  if (!nome || nome.length > 80) throw erro('nome do grupo obrigatório (até 80 caracteres)');
  const cor = entrada.cor == null || entrada.cor === '' ? null : String(entrada.cor);
  if (cor && !COR.test(cor)) throw erro('cor inválida');
  const lojas = Array.isArray(entrada.lojas) ? entrada.lojas : [];
  const vistas = new Set();
  const membros = [];
  for (const loja of lojas) {
    const nomeLoja = nomeLimpo(loja?.nome ?? loja?.chave ?? '');
    const chave = chaveLoja(loja?.chave ?? nomeLoja);
    if (!chave || vistas.has(chave)) continue;
    vistas.add(chave);
    membros.push({ chave, nome: nomeLoja || chave });
  }
  if (!membros.length) throw erro('escolha ao menos uma loja para o grupo');
  for (const membro of membros) {
    const dono = db.prepare('SELECT g.id, g.nome FROM pcs_grupo_lojas l JOIN pcs_grupos g ON g.id = l.grupo_id WHERE l.chave_loja = ?').get(membro.chave);
    if (dono && dono.id !== idAtual) throw erro(`${membro.nome} já está no grupo ${dono.nome}`, 409);
  }
  return { nome, cor, membros };
}

function gravarMembros(db, grupoId, membros) {
  db.prepare('DELETE FROM pcs_grupo_lojas WHERE grupo_id = ?').run(grupoId);
  const inserir = db.prepare('INSERT INTO pcs_grupo_lojas (chave_loja, grupo_id, nome) VALUES (?, ?, ?)');
  for (const membro of membros) inserir.run(membro.chave, grupoId, membro.nome);
}

function transacao(db, fn) {
  db.exec('BEGIN IMMEDIATE');
  try {
    const resultado = fn();
    db.exec('COMMIT');
    return resultado;
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  }
}

export function criarGrupo(entrada, db = banco()) {
  return transacao(db, () => {
    const { nome, cor, membros } = validarGrupo(entrada, db);
    const quando = agora();
    const { lastInsertRowid } = db
      .prepare('INSERT INTO pcs_grupos (nome, cor, ativo, criado_em, atualizado_em) VALUES (?, ?, 1, ?, ?)')
      .run(nome, cor, quando, quando);
    gravarMembros(db, Number(lastInsertRowid), membros);
    return Number(lastInsertRowid);
  });
}

export function atualizarGrupo(id, entrada, db = banco()) {
  return transacao(db, () => {
    const atual = db.prepare('SELECT * FROM pcs_grupos WHERE id = ? AND ativo = 1').get(id);
    if (!atual) throw erro('grupo não encontrado', 404);
    const { nome, cor, membros } = validarGrupo(entrada, db, Number(id));
    db.prepare('UPDATE pcs_grupos SET nome = ?, cor = ?, atualizado_em = ? WHERE id = ?').run(nome, cor, agora(), id);
    gravarMembros(db, Number(id), membros);
    return Number(id);
  });
}

/** Desfaz o grupo: as lojas voltam a ficar soltas (e podem ser sugeridas de novo). */
export function removerGrupo(id, db = banco()) {
  return transacao(db, () => {
    const atual = db.prepare('SELECT id FROM pcs_grupos WHERE id = ? AND ativo = 1').get(id);
    if (!atual) throw erro('grupo não encontrado', 404);
    db.prepare('DELETE FROM pcs_grupo_lojas WHERE grupo_id = ?').run(id);
    db.prepare('UPDATE pcs_grupos SET ativo = 0, atualizado_em = ? WHERE id = ?').run(agora(), id);
    return true;
  });
}

export function descartarSugestao(marca, db = banco()) {
  const valor = String(marca ?? '').trim();
  if (!valor) throw erro('sugestão inválida');
  db.prepare('INSERT OR REPLACE INTO pcs_sugestoes_descartadas (marca, descartada_em) VALUES (?, ?)').run(valor, agora());
  return true;
}

// ---------------------------------------------------------------------------
// Montagens
// ---------------------------------------------------------------------------

const DATA = /^\d{4}-\d{2}-\d{2}$/;
const ORIGENS = new Set(['nota', 'media', 'rateio', 'manual', 'produtos']);

/** Produtos de uma parada: código, quantidade, peso por unidade e preço por kg (como no pedido). */
function validarProdutos(lista, nome) {
  const produtos = Array.isArray(lista) ? lista : [];
  if (produtos.length > 40) throw erro(`no máximo 40 produtos em ${nome}`);
  return produtos.map((p) => {
    const codigo = String(p?.codigo ?? '').trim().slice(0, 30);
    if (!codigo) throw erro(`escolha o produto em ${nome}`);
    const numero = (valor, campo, maximo) => {
      const n = Number(valor);
      if (valor === '' || valor == null || !Number.isFinite(n) || n < 0 || n > maximo) {
        throw erro(`${campo} inválido em ${nome} (produto ${codigo})`);
      }
      return n;
    };
    return {
      codigo,
      descricao: String(p.descricao ?? '').trim().slice(0, 120),
      qtd: numero(p.qtd, 'quantidade', 100000),
      unidade: String(p.unidade || 'kg').trim().slice(0, 10),
      peso: numero(p.peso ?? 1, 'peso', 10000),
      preco: numero(p.preco ?? 0, 'preço', 100000),
    };
  });
}

function validarMontagem(entrada) {
  const titulo = String(entrada.titulo ?? '').trim() || 'Montagem PÇS';
  if (titulo.length > 120) throw erro('título longo demais');
  const rota = entrada.rota ? String(entrada.rota).trim().toUpperCase().slice(0, 10) : null;
  const datas = {};
  for (const campo of ['data_embarque', 'data_entrega']) {
    const valor = entrada[campo] ? String(entrada[campo]) : null;
    if (valor && !DATA.test(valor)) throw erro(`${campo.replace('_', ' ')} inválida`);
    datas[campo] = valor;
  }
  let capacidade = entrada.capacidade_kg;
  if (capacidade === '' || capacidade == null) capacidade = null;
  else {
    capacidade = Number(capacidade);
    if (!Number.isFinite(capacidade) || capacidade <= 0 || capacidade > 80000) throw erro('capacidade inválida');
  }
  const paradas = (Array.isArray(entrada.paradas) ? entrada.paradas : []).map((parada) => {
    const nome = nomeLimpo(parada?.nome);
    if (!nome) throw erro('parada sem nome');
    let kg = parada.kg;
    if (kg === '' || kg == null) kg = null;
    else {
      kg = Number(kg);
      if (!Number.isFinite(kg) || kg < 0 || kg > 80000) throw erro(`peso inválido em ${nome}`);
    }
    const produtos = validarProdutos(parada.produtos, nome);
    let origem = ORIGENS.has(parada.origem_kg) ? parada.origem_kg : null;
    if (produtos.length) {
      // Com produtos, o peso da parada é a soma deles (o mesmo cálculo do pedido).
      kg = Math.round(produtos.reduce((soma, p) => soma + p.qtd * p.peso, 0) * 1000) / 1000;
      if (kg > 80000) throw erro(`peso inválido em ${nome}`);
      origem = 'produtos';
    } else if (kg == null) origem = null;
    const cliente = String(parada.cliente ?? '').trim().slice(0, 160) || null;
    // Operação 3: cliente que recebe a nota de venda; a loja da parada fica como remessa.
    const faturamento = String(parada.faturamento ?? '').trim().slice(0, 160) || null;
    return {
      chave: chaveLoja(parada.chave ?? nome),
      nome,
      cidade: parada.cidade ? String(parada.cidade).slice(0, 80) : null,
      uf: parada.uf ? String(parada.uf).slice(0, 2).toUpperCase() : null,
      kg,
      origem_kg: origem,
      ...(origem === 'rateio' && parada.rateio_de ? { rateio_de: String(parada.rateio_de).slice(0, 160) } : {}),
      grupo_id: Number.isInteger(parada.grupo_id) ? parada.grupo_id : null,
      cliente,
      faturamento,
      produtos,
    };
  });
  if (paradas.length > 60) throw erro('no máximo 60 paradas por montagem');
  const pedido = entrada.pedido_id ? String(entrada.pedido_id).slice(0, 80) : null;
  return { titulo, rota, ...datas, capacidade_kg: capacidade, paradas, pedido_id: pedido };
}

const lerMontagem = (linha) => linha && { ...linha, paradas: JSON.parse(linha.paradas) };

export function listarMontagens(db = banco()) {
  return db
    .prepare('SELECT * FROM pcs_montagens ORDER BY COALESCE(data_embarque, criado_em) DESC, id DESC LIMIT 100')
    .all()
    .map(lerMontagem);
}

export function obterMontagem(id, db = banco()) {
  const linha = db.prepare('SELECT * FROM pcs_montagens WHERE id = ?').get(id);
  if (!linha) throw erro('montagem não encontrada', 404);
  return lerMontagem(linha);
}

export function salvarMontagem(entrada, id = null, db = banco()) {
  const m = validarMontagem(entrada);
  const quando = agora();
  if (id == null) {
    const { lastInsertRowid } = db
      .prepare(
        `INSERT INTO pcs_montagens (titulo, rota, data_embarque, data_entrega, capacidade_kg, paradas, pedido_id, criado_em, atualizado_em)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(m.titulo, m.rota, m.data_embarque, m.data_entrega, m.capacidade_kg, JSON.stringify(m.paradas), m.pedido_id, quando, quando);
    return obterMontagem(Number(lastInsertRowid), db);
  }
  const { changes } = db
    .prepare(
      `UPDATE pcs_montagens SET titulo = ?, rota = ?, data_embarque = ?, data_entrega = ?, capacidade_kg = ?, paradas = ?, pedido_id = ?, atualizado_em = ?
       WHERE id = ?`,
    )
    .run(m.titulo, m.rota, m.data_embarque, m.data_entrega, m.capacidade_kg, JSON.stringify(m.paradas), m.pedido_id, quando, id);
  if (!changes) throw erro('montagem não encontrada', 404);
  return obterMontagem(id, db);
}

export function apagarMontagem(id, db = banco()) {
  const { changes } = db.prepare('DELETE FROM pcs_montagens WHERE id = ?').run(id);
  if (!changes) throw erro('montagem não encontrada', 404);
  return true;
}

/**
 * Um pedido PÇS já lançado no formato da montagem. Pedido faturado: peso das notas (o que foi
 * faturado para o CD da rede aparece em `faturado_sem_loja`). Sem faturamento: média das notas
 * de cada loja, marcada como estimativa.
 */
export function pedidoComoMontagem(pedidoId, db = banco()) {
  const pedido = db.prepare("SELECT * FROM orders WHERE id = ? AND type = 'PCS'").get(pedidoId);
  if (!pedido) throw erro('pedido PÇS não encontrado', 404);
  const { lojas, faturados, pesos, porPedido } = historicoPcs(db);
  const entregas = porPedido.get(pedido.id) ?? [];
  const faturado = pesos.get(pedido.id) ?? null;
  const medias = new Map(lojas.map((l) => [l.chave, l.peso_medio_kg]));
  const grupos = new Map(db.prepare('SELECT chave_loja, grupo_id FROM pcs_grupo_lojas').all().map((l) => [l.chave_loja, l.grupo_id]));
  const vistas = new Set();
  const paradas = [];
  for (const entrega of entregas) {
    if (vistas.has(entrega.chave)) continue;
    vistas.add(entrega.chave);
    const nota = faturado?.porLoja.get(entrega.chave);
    const estimado = !faturado ? medias.get(entrega.chave) ?? null : null;
    paradas.push({
      chave: entrega.chave,
      nome: entrega.nome,
      cidade: entrega.cidade,
      uf: entrega.uf,
      kg: nota != null ? Math.round(nota) : estimado,
      origem_kg: nota != null ? 'nota' : estimado != null ? 'media' : null,
      grupo_id: grupos.get(entrega.chave) ?? null,
    });
  }
  // Nota faturada para o CD da rede: o peso é repartido igualmente entre as lojas desta carga que
  // costumam ir nessas notas e não têm nota própria (marcado como rateio, editável na tela).
  const semLoja = [];
  for (const item of faturado ? faturado.semLoja.values() : []) {
    const historico = faturados.find((f) => f.codigo === item.codigo || f.nome === item.nome);
    const alvo = paradas.filter((p) => p.kg == null && historico?.lojas.includes(p.chave));
    if (!alvo.length) {
      semLoja.push({ nome: item.nome, codigo: item.codigo, kg: Math.round(item.kg) });
      continue;
    }
    const parte = Math.round(item.kg / alvo.length);
    for (const parada of alvo) {
      parada.kg = parte;
      parada.origem_kg = 'rateio';
      parada.rateio_de = item.nome;
    }
  }
  return {
    id: null,
    titulo: `Pedido PÇS nº ${pedido.number} - ${pedido.route}`,
    rota: pedido.route,
    data_embarque: pedido.ship_date,
    data_entrega: pedido.delivery_date,
    capacidade_kg: null,
    placa: pedido.plates,
    paradas,
    pedido_id: pedido.id,
    kg_faturado: faturado ? Math.round(faturado.total) : null,
    faturado_sem_loja: semLoja,
  };
}
