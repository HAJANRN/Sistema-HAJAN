/**
 * Abatimentos: o que veio das planilhas da JBS e os pedidos feitos. Cada importação substitui a anterior
 * daquele tipo; o pedido guarda uma cópia do que foi pedido, para sobreviver à troca.
 */
const falha = (status, mensagem) => Object.assign(new Error(mensagem), { status });
const TIPOS = ['ap', 'titulos', 'ra'];
/** Pedido que ainda espera a JBS: o título fica reservado. */
const ABERTOS = ['pedido', 'conferir'];
const dinheiro = (centavos) => (centavos / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

export const diaDe = (data) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Fortaleza' }).format(data);

export function prepararAbatimentos(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS abat_importacoes (tipo TEXT PRIMARY KEY, em TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS abat_linhas (tipo TEXT NOT NULL, dados TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS abat_pedidos (id INTEGER PRIMARY KEY, dados TEXT NOT NULL)
  `);
  const posicao = importadaEm(db, 'titulos');
  if (posicao) conferirProvas(db, linhas(db, 'titulos'), posicao);
  return db;
}

const linhas = (db, tipo) => db.prepare('SELECT dados FROM abat_linhas WHERE tipo = ? ORDER BY rowid').all(tipo).map((r) => JSON.parse(r.dados));
export const importadaEm = (db, tipo) => db.prepare('SELECT em FROM abat_importacoes WHERE tipo = ?').get(tipo)?.em ?? null;
const pedidos = (db) => db.prepare('SELECT id, dados FROM abat_pedidos ORDER BY id DESC').all().map((r) => ({ id: r.id, ...JSON.parse(r.dados) }));

function gravarPedido(db, { id, ...dados }) {
  db.prepare('UPDATE abat_pedidos SET dados = ? WHERE id = ?').run(JSON.stringify(dados), id);
  return { id, ...dados };
}

/**
 * A baixa do boleto só vale para o pedido quando cobre o valor dele e o dos outros pedidos do mesmo
 * boleto que podem estar nela. Sem saber quanto o boleto tinha quitado antes, não há como provar.
 */
function coberto(pedido, titulo, todos) {
  const semBase = pedido.quitadoBase == null || !pedido.posicaoEm || (pedido.foraDoSistema && !pedido.saldoBase);
  if (semBase || !(pedido.total > 0)) return false;
  const outros = todos.filter(
    (o) => o.id !== pedido.id && o.titulo === pedido.titulo && o.situacao !== 'cancelado' && !(o.prova && o.prova.quitado <= pedido.quitadoBase),
  );
  return titulo.quitado - pedido.quitadoBase >= pedido.total + outros.reduce((soma, o) => soma + o.total, 0);
}

/**
 * Guarda que o boleto baixou pelo menos no valor pedido: a posição seguinte substitui a anterior e
 * o boleto pago sai dela, então sem isto a prova se perde.
 */
function conferirProvas(db, titulos, em) {
  for (const pedido of pedidos(db)) {
    if (pedido.prova || pedido.situacao === 'cancelado' || em <= pedido.posicaoEm) continue;
    const titulo = titulos.find((t) => t.titulo === pedido.titulo);
    if (titulo && coberto(pedido, titulo, pedidos(db))) gravarPedido(db, { ...pedido, prova: { em, quitado: titulo.quitado } });
  }
}

/** O que uma posição mais nova diz de um pedido ainda aberto. */
function situacaoPela(pedido, titulos, todos) {
  const titulo = titulos.find((t) => t.titulo === pedido.titulo);
  if (!titulo) return 'conferir';
  return coberto(pedido, titulo, todos) ? 'entrou' : 'pedido';
}

export function guardar(db, tipo, novas, agora = new Date()) {
  if (!TIPOS.includes(tipo)) throw falha(404, 'tipo de planilha desconhecido');
  const em = agora.toISOString();
  const inserir = db.prepare('INSERT INTO abat_linhas (tipo, dados) VALUES (?, ?)');
  db.exec('BEGIN');
  try {
    db.prepare('DELETE FROM abat_linhas WHERE tipo = ?').run(tipo);
    for (const linha of novas) inserir.run(tipo, JSON.stringify(linha));
    db.prepare('INSERT INTO abat_importacoes (tipo, em) VALUES (?, ?) ON CONFLICT(tipo) DO UPDATE SET em = excluded.em').run(tipo, em);
    if (tipo === 'titulos') {
      const todos = pedidos(db);
      for (const pedido of todos) {
        if (ABERTOS.includes(pedido.situacao) && em > pedido.posicaoEm) gravarPedido(db, { ...pedido, situacao: situacaoPela(pedido, novas, todos) });
      }
    }
    if (tipo === 'titulos') conferirProvas(db, novas, em);
    db.exec('COMMIT');
  } catch (erro) {
    db.exec('ROLLBACK');
    throw erro;
  }
}

const cnpjDaLoja = (db, codigo) =>
  db.prepare("SELECT cnpj FROM cad_clientes_lojas WHERE codigo = ? AND COALESCE(cnpj, '') <> '' LIMIT 1").get(codigo)?.cnpj ?? '';

/** AP anotada sem a parcela (como vem no formulário por e-mail) vale para todas as parcelas dela. */
const semParcela = (titulo) => titulo.split('-')[0];
function conjuntoDeAps(titulos) {
  const exatos = new Set(titulos);
  return { has: (titulo) => exatos.has(titulo) || exatos.has(semParcela(titulo)) };
}

/** AP de pedido não cancelado não volta a ficar livre; título só enquanto o pedido está aberto. */
function reservados(db) {
  const vivos = pedidos(db).filter((p) => p.situacao !== 'cancelado');
  return {
    aps: conjuntoDeAps(vivos.flatMap((p) => p.aps.map((a) => a.titulo))),
    titulos: new Set(vivos.filter((p) => ABERTOS.includes(p.situacao)).map((p) => p.titulo)),
  };
}

function validar(db, { titulo: numero, aps: escolhidas }, hoje) {
  if (!Array.isArray(escolhidas) || !escolhidas.length || new Set(escolhidas).size !== escolhidas.length) {
    throw falha(400, 'escolha as AP´s, sem repetir');
  }
  const ocupados = reservados(db);
  if (ocupados.titulos.has(numero)) throw falha(409, 'este boleto já tem um pedido em aberto');
  if (escolhidas.some((a) => ocupados.aps.has(a))) throw falha(409, 'uma das AP´s já está em outro pedido');
  const titulo = linhas(db, 'titulos').find((t) => t.titulo === numero);
  if (!titulo || !titulo.boleto || titulo.vencimento < hoje) throw falha(400, 'o abatimento só entra em boleto bancário a vencer');
  const todas = linhas(db, 'ap');
  const aps = escolhidas.map((escolhida) => {
    const ap = todas.find((a) => a.titulo === escolhida);
    if (!ap) throw falha(400, `a AP ${escolhida} não está na planilha atual`);
    if (!ap.assinada) throw falha(400, `a AP ${escolhida} ainda não foi assinada`);
    if (ap.grupo !== titulo.grupo) throw falha(400, `a AP ${escolhida} é de outro grupo de clientes`);
    return { titulo: ap.titulo, valor: ap.saldo, nfd: ap.nfd, ocorrencia: ap.ocorrencia, lancamento: ap.lancamento };
  });
  const total = aps.reduce((soma, a) => soma + a.valor, 0);
  if (total >= titulo.saldo) throw falha(400, `o total (${dinheiro(total)}) precisa ser menor que o saldo do boleto (${dinheiro(titulo.saldo)})`);
  return {
    cliente: { nome: titulo.lojaNome, cnpj: cnpjDaLoja(db, titulo.loja), codigo: titulo.loja },
    titulo: { titulo: titulo.titulo, nf: titulo.nf, vencimento: titulo.vencimento, saldo: titulo.saldo },
    aps,
    total,
    grupoNome: titulo.grupoNome,
    quitado: titulo.quitado,
  };
}

const mesmas = (a, b) => a.length === b.length && a.every((x) => b.includes(x));

/** Para o formulário: o que foi guardado no pedido ou, antes dele, o que a seleção dá hoje. */
export function dadosDoPedido(db, selecao, hoje) {
  const feito = pedidos(db).find(
    (p) => p.situacao !== 'cancelado' && p.titulo === selecao.titulo && Array.isArray(selecao.aps) && mesmas(selecao.aps, p.aps.map((a) => a.titulo)),
  );
  if (!feito) return validar(db, selecao, hoje);
  return {
    cliente: { ...feito.cliente, cnpj: cnpjDaLoja(db, feito.cliente.codigo) },
    titulo: { titulo: feito.titulo, nf: feito.nf, vencimento: feito.vencimento, saldo: feito.saldoBase },
    aps: feito.aps,
    total: feito.total,
  };
}

export function criarPedido(db, selecao, por, agora = new Date()) {
  const dados = validar(db, selecao, diaDe(agora));
  const pedido = {
    titulo: dados.titulo.titulo,
    nf: dados.titulo.nf,
    vencimento: dados.titulo.vencimento,
    grupoNome: dados.grupoNome,
    cliente: { nome: dados.cliente.nome, codigo: dados.cliente.codigo },
    aps: dados.aps,
    total: dados.total,
    situacao: 'pedido',
    quitadoBase: dados.quitado,
    saldoBase: dados.titulo.saldo,
    posicaoEm: importadaEm(db, 'titulos'),
    criadoEm: agora.toISOString(),
    por,
  };
  const { lastInsertRowid } = db.prepare('INSERT INTO abat_pedidos (dados) VALUES (?)').run(JSON.stringify(pedido));
  return { id: Number(lastInsertRowid), ...pedido };
}

/**
 * Pedido que a equipe mandou à JBS por fora. Não repete um que já exista (mesma nota e alguma AP
 * igual), nem um cancelado: cancelar tem de continuar valendo.
 */
export function registrarPedidoDeFora(db, { nf, titulo, vencimento, cliente, aps }, em = new Date()) {
  const novas = new Set(aps.map((a) => semParcela(a.titulo)));
  if (pedidos(db).some((p) => p.nf === nf && p.aps.some((a) => novas.has(semParcela(a.titulo))))) return null;
  const boleto = linhas(db, 'titulos').find((t) => t.titulo === titulo);
  const doPainel = linhas(db, 'ap');
  const pedido = {
    titulo: titulo || `NF ${nf}`,
    nf,
    vencimento: vencimento || boleto?.vencimento || '',
    grupoNome: boleto?.grupoNome ?? '',
    cliente,
    aps,
    total: aps.reduce((soma, a) => soma + a.valor, 0),
    situacao: 'pedido',
    quitadoBase: boleto?.quitado ?? null,
    saldoBase: boleto?.saldo ?? 0,
    // sem o nome do grupo na tela: o da AP, quando ela ainda está na planilha
    ...(boleto ? {} : { grupoNome: doPainel.find((a) => novas.has(semParcela(a.titulo)))?.grupoNome ?? '' }),
    posicaoEm: importadaEm(db, 'titulos'),
    criadoEm: em.toISOString(),
    por: 'e-mail',
    foraDoSistema: true,
  };
  const { lastInsertRowid } = db.prepare('INSERT INTO abat_pedidos (dados) VALUES (?)').run(JSON.stringify(pedido));
  return { id: Number(lastInsertRowid), ...pedido };
}

/**
 * Pedidos a que uma resposta da JBS se refere: mesma nota e vencimento, feitos antes dela e ainda sem
 * resposta. Em aberto têm preferência; um já marcado só entra se nenhum do grupo foi respondido.
 */
export function pedidosSemResposta(db, nf, vencimento, respondidaEm) {
  const doAssunto = pedidos(db).filter(
    (p) => p.nf === nf && p.situacao !== 'cancelado' && p.criadoEm < respondidaEm && (!p.vencimento || !vencimento || p.vencimento === vencimento),
  );
  const abertos = doAssunto.filter((p) => ABERTOS.includes(p.situacao));
  if (abertos.length) return abertos.filter((p) => !p.aceitoEm);
  return doAssunto.some((p) => p.aceitoEm) ? [] : doAssunto.filter((p) => !p.aMao);
}

function mudarSituacao(db, id, situacao, extra = {}) {
  const pedido = pedidos(db).find((p) => p.id === id);
  if (!pedido) throw falha(404, 'pedido não encontrado');
  if (pedido.situacao === 'cancelado') throw falha(409, 'este pedido foi cancelado');
  return gravarPedido(db, { ...pedido, ...extra, situacao });
}

export const marcarEntrou = (db, id, origem) => mudarSituacao(db, id, 'entrou', origem);
export function cancelarPedido(db, id) {
  if (pedidos(db).find((p) => p.id === id)?.prova) throw falha(409, 'o desconto deste pedido já saiu do boleto');
  return mudarSituacao(db, id, 'cancelado');
}

const somar = (aps) => aps.reduce((soma, a) => soma + a.saldo, 0);

export function painel(db, hoje) {
  const ocupados = reservados(db);
  const boletos = linhas(db, 'titulos')
    .filter((t) => t.boleto && t.vencimento >= hoje)
    .sort((a, b) => a.vencimento.localeCompare(b.vencimento));
  const porGrupo = Map.groupBy(linhas(db, 'ap'), (a) => a.grupo);
  const grupos = [...porGrupo].map(([grupo, doGrupo]) => {
    const aps = doGrupo.map((a) => ({ ...a, livre: !ocupados.aps.has(a.titulo) }));
    const livres = aps.filter((a) => a.livre);
    return {
      grupo,
      nome: doGrupo[0].grupoNome,
      aps,
      titulos: boletos.filter((t) => t.grupo === grupo).map((t) => ({ ...t, cnpj: cnpjDaLoja(db, t.loja), livre: !ocupados.titulos.has(t.titulo) })),
      disponivel: somar(livres.filter((a) => a.assinada)),
      semAssinatura: somar(livres.filter((a) => !a.assinada)),
    };
  });
  return {
    importadas: Object.fromEntries(TIPOS.map((tipo) => [tipo, importadaEm(db, tipo)])),
    grupos: grupos.sort((a, b) => b.disponivel - a.disponivel),
    devolucoes: linhas(db, 'ra'),
    pedidos: pedidos(db),
  };
}
