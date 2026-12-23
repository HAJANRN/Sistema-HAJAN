/**
 * Leva ao pedido o que nasce ou some no Cadastros base: loja, produto e unidade criados,
 * excluídos (inativados) ou reativados. As telas de pedido leem emissor_clientes, emissor_produtos
 * e emissor_unidades_carregamento, e a importação das planilhas apaga e recria essas tabelas.
 * Por isso a conciliação roda depois de cada alteração no Cadastros e ao fim de cada importação.
 *
 * Regras:
 * - só entra no pedido o que o usuário criou ou mexeu no Cadastros (uma linha importada que a
 *   planilha deixou de trazer continua fora);
 * - código vazio ou "0" não é conciliado ("0" é de vários clientes: SEM DESTINO e os ESC); código com
 *   duas linhas ativas também não;
 * - não abre transação: quem chama decide (a importação já tem a sua).
 */

const existe = (db, tabela) =>
  Boolean(db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(tabela));

const texto = (valor) => String(valor ?? '').trim();

/** Criado à mão ou alterado depois da carga inicial. */
const mexido = (linha) => linha.origem === 'manual' || linha.atualizado_em !== linha.criado_em;

/** Quantas linhas de `tabela` têm cada valor de `coluna`. */
function contagens(db, tabela, coluna) {
  const mapa = new Map();
  for (const { valor, n } of db.prepare(`SELECT ${coluna} AS valor, COUNT(*) AS n FROM ${tabela} GROUP BY ${coluna}`).all()) {
    mapa.set(texto(valor), (mapa.get(texto(valor)) ?? 0) + n);
  }
  return mapa;
}

/**
 * Cria no pedido o que está ativo e ainda não está, e tira o que foi inativado. Vale a situação do
 * código, não a de cada linha: uma linha ativa entre cópias inativas põe o produto no pedido, e só
 * sai do pedido o código que ficou sem nenhuma linha ativa. Duas ativas com o mesmo código é
 * ambíguo: não mexe. `chave` é a coluna que identifica o registro nas duas tabelas.
 */
function conciliar(db, { cadastro, pedido, chave, linhas, criar, valida }) {
  if (!existe(db, cadastro) || !existe(db, pedido)) return;
  const noPedido = contagens(db, pedido, chave);
  const porCodigo = new Map();
  for (const linha of linhas) {
    const valor = texto(linha[chave]);
    if (valida(valor)) porCodigo.set(valor, [...(porCodigo.get(valor) ?? []), linha]);
  }
  for (const [valor, grupo] of porCodigo) {
    const ativas = grupo.filter((linha) => linha.ativo);
    const presentes = noPedido.get(valor) ?? 0;
    if (ativas.length === 0) {
      if (presentes === 1) db.prepare(`DELETE FROM ${pedido} WHERE ${chave} = ?`).run(valor);
    } else if (ativas.length === 1 && presentes === 0 && mexido(ativas[0])) {
      criar(ativas[0]);
    }
  }
}

const codigoUsavel = (valor) => valor !== '' && valor !== '0';

function conciliarClientes(db) {
  if (!existe(db, 'cad_clientes_lojas') || !existe(db, 'emissor_clientes')) return;
  const linhas = db
    .prepare(
      `SELECT l.*, g.codigo AS codigo_grupo FROM cad_clientes_lojas l
         LEFT JOIN cad_clientes g ON g.id = l.cliente_id`,
    )
    .all();
  const inserir = db.prepare(
    `INSERT INTO emissor_clientes
       (codigo, nome_formatado, cnpj, prazo_padrao, cidade, uf, observacao, codigo_centralizador, status_cliente)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, '')`,
  );
  conciliar(db, {
    cadastro: 'cad_clientes_lojas',
    pedido: 'emissor_clientes',
    chave: 'codigo',
    linhas,
    valida: codigoUsavel,
    criar: (loja) => {
      const codigo = texto(loja.codigo);
      const nome = texto(loja.nome);
      inserir.run(
        codigo,
        nome.endsWith(`(${codigo})`) ? nome : `${nome} (${codigo})`,
        texto(loja.cnpj),
        texto(loja.prazo_padrao),
        texto(loja.cidade),
        texto(loja.uf),
        texto(loja.observacao),
        texto(loja.codigo_grupo) || codigo,
      );
    },
  });
}

function conciliarProdutos(db) {
  if (!existe(db, 'cad_produtos') || !existe(db, 'emissor_produtos')) return;
  const inserir = db.prepare(
    `INSERT INTO emissor_produtos
       (codigo, descricao, produto_pedido, unidade, peso, descricao_completa, estado_fisico, f_s_a, linha_marca, categoria)
     VALUES (?, ?, '', ?, ?, ?, ?, ?, ?, ?)`,
  );
  conciliar(db, {
    cadastro: 'cad_produtos',
    pedido: 'emissor_produtos',
    chave: 'codigo',
    linhas: db.prepare('SELECT * FROM cad_produtos').all(),
    valida: codigoUsavel,
    criar: (produto) =>
      inserir.run(
        texto(produto.codigo),
        texto(produto.descricao),
        texto(produto.unidade) || 'kg',
        Number(produto.peso_padrao) > 0 ? Number(produto.peso_padrao) : 1,
        texto(produto.descricao_completa),
        texto(produto.estado_fisico),
        texto(produto.f_s_a),
        texto(produto.linha_marca),
        texto(produto.categoria),
      ),
  });
}

function conciliarUnidades(db) {
  if (!existe(db, 'cad_unidades') || !existe(db, 'emissor_unidades_carregamento')) return;
  const linhas = db.prepare('SELECT * FROM cad_unidades').all();
  conciliar(db, {
    cadastro: 'cad_unidades',
    pedido: 'emissor_unidades_carregamento',
    chave: 'sigla',
    linhas,
    valida: (sigla) => sigla !== '',
    criar: (unidade) =>
      db
        .prepare('INSERT INTO emissor_unidades_carregamento (sigla, nome, critica) VALUES (?, ?, ?)')
        .run(texto(unidade.sigla), texto(unidade.nome), texto(unidade.critica)),
  });
  // nome e crítica alterados no Cadastros valem no pedido (a sigla é a chave)
  const atualizar = db.prepare('UPDATE emissor_unidades_carregamento SET nome = ?, critica = ? WHERE sigla = ?');
  for (const unidade of linhas) {
    if (unidade.ativo && mexido(unidade)) atualizar.run(texto(unidade.nome), texto(unidade.critica), texto(unidade.sigla));
  }
}

export function conciliarCadastros(db) {
  conciliarClientes(db);
  conciliarProdutos(db);
  conciliarUnidades(db);
}


/** Ao ligar o servidor: o que escapou das outras rotas (cadastro feito com o servidor desligado, por exemplo) se corrige sozinho. */
export function conciliarAoLigar(db) {
  db.exec('BEGIN');
  try {
    conciliarCadastros(db);
    db.exec('COMMIT');
  } catch (erro) {
    db.exec('ROLLBACK');
    throw erro;
  }
}
