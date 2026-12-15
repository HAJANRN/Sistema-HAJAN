import { categoriaDoClone } from './emissorIdentidade.js';

/**
 * O que mudou no cadastro de um cliente ou produto chega aos pedidos emitidos que ainda estão em
 * andamento: o clone do pedido, a carga em Cargas e o PDF. Pedido com todas as entregas encerradas
 * (entregue ou recusado) fica como saiu, porque é o registro do que foi feito.
 *
 * Regra de ouro: só muda a linha do pedido que ainda usava o valor antigo do cadastro. Um prazo ou
 * peso digitado à mão naquele pedido continua valendo.
 */
const ENCERRADAS = new Set(['entregue', 'recusado']);
const TIPO_POR_CATEGORIA = { CXS: 'CXS', 'PÇS': 'PCS', CHQ: 'CHQ', SPG: 'SPG' };

const hojeIso = () => new Date().toLocaleDateString('sv-SE');
const texto = (valor) => String(valor ?? '').trim();
const ehKg = (unidade) => texto(unidade).toLowerCase() === 'kg';
/** Peso por unidade que o pedido usa: em kg a quantidade já é o peso. */
const pesoDaLinha = (unidade, pesoCadastro) => (ehKg(unidade) ? 1 : Number(pesoCadastro) || 1);

const temTabela = (db, nome) =>
  Boolean(db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(nome));

const isoDe = (valor) => {
  const br = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(texto(valor));
  return br ? `${br[3]}-${br[2]}-${br[1]}` : texto(valor);
};

function emAndamento(db, clone) {
  if (temTabela(db, 'orders')) {
    const tipos = categoriaDoClone(clone)
      .split('-')
      .map((categoria) => TIPO_POR_CATEGORIA[categoria])
      .filter(Boolean);
    const situacoes = db
      .prepare(
        `SELECT d.status FROM orders o JOIN deliveries d ON d.order_id = o.id
          WHERE o.number = ? AND o.source_file IS NULL
            AND o.type IN (${tipos.map(() => '?').join(', ')})`,
      )
      .all(Number(clone.numero), ...tipos);
    if (situacoes.length) return situacoes.some((linha) => !ENCERRADAS.has(texto(linha.status)));
  }
  return isoDe(clone.data_entrega) >= hojeIso();
}

/** Clones (já lidos) dos pedidos emitidos que ainda estão em andamento. */
export function clonesEmAndamento(db) {
  if (!temTabela(db, 'emissor_pedidos_clonagem')) return [];
  const clones = [];
  for (const { numero, categoria, payload } of db.prepare('SELECT numero, categoria, payload FROM emissor_pedidos_clonagem').all()) {
    try {
      const clone = { ...JSON.parse(payload), categoria };
      if (emAndamento(db, clone)) clones.push(clone);
    } catch {
      // payload ilegível: o pedido segue como está
    }
  }
  return clones;
}

function mudancaDeProduto(linha, antes, depois) {
  const novo = { ...linha };
  const trocas = [];
  const trocar = (campo, valor) => {
    if (novo[campo] === valor) return;
    trocas.push({ campo, de: novo[campo], para: valor });
    novo[campo] = valor;
  };
  const seguiaUnidade = texto(linha.unidade) === texto(antes.unidade);
  const seguiaPeso = Number(linha.peso) === pesoDaLinha(antes.unidade, antes.peso);
  if (seguiaUnidade && seguiaPeso) {
    trocar('unidade', depois.unidade);
    trocar('peso', pesoDaLinha(depois.unidade, depois.peso));
  }
  if (texto(linha.descricao) === texto(antes.descricao)) trocar('descricao', depois.descricao);
  if (texto(linha.categoria) === texto(antes.categoria) && texto(depois.categoria)) trocar('categoria', depois.categoria);
  return { linha: novo, trocas };
}

/**
 * Aplica a mudança de um cadastro a um clone. Devolve o clone novo (ou o mesmo), o que mudou e se
 * o pedido usa esse cliente/produto (e portanto o PDF e a carga precisam ser refeitos).
 * `cadastro`: { tipo: 'produto'|'cliente', codigo, nome, antes, depois } (campos do pedido).
 */
export function aplicarAoClone(clone, cadastro) {
  const trocas = [];
  let usa = false;
  const entregas = (clone.entregas ?? []).map((entrega) => {
    if (cadastro.tipo === 'cliente') {
      if (entrega.cliente !== cadastro.nome && entrega.destino !== cadastro.nome) return entrega;
      usa = true;
      if (entrega.cliente !== cadastro.nome || cadastro.depois.prazo_padrao === undefined) return entrega;
      const produtos = (entrega.produtos ?? []).map((linha) => {
        if (texto(linha.prazo) !== texto(cadastro.antes.prazo_padrao)) return linha;
        trocas.push({ campo: 'prazo', de: linha.prazo, para: cadastro.depois.prazo_padrao, item: linha.codigo });
        return { ...linha, prazo: cadastro.depois.prazo_padrao };
      });
      return { ...entrega, produtos };
    }
    const produtos = (entrega.produtos ?? []).map((linha) => {
      if (texto(linha.codigo) !== texto(cadastro.codigo)) return linha;
      usa = true;
      const { linha: nova, trocas: feitas } = mudancaDeProduto(linha, cadastro.antes, cadastro.depois);
      trocas.push(...feitas.map((troca) => ({ ...troca, item: linha.codigo })));
      return nova;
    });
    return { ...entrega, produtos };
  });
  return { clone: trocas.length ? { ...clone, entregas } : clone, trocas, usa };
}

export function prepararHistoricoDeCadastro(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS pedidos_historico_cadastro (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      quando TEXT NOT NULL,
      numero TEXT NOT NULL,
      tipo TEXT NOT NULL,
      codigo TEXT NOT NULL,
      campo TEXT NOT NULL,
      de TEXT,
      para TEXT,
      resultado TEXT NOT NULL
    )
  `);
}

/**
 * Leva a mudança aos pedidos em andamento. `agir` faz o que mexe em arquivos e cargas
 * (`sincronizar`, `regerar`, `backup`); nos testes entra um substituto.
 */
export async function aplicarNosPedidos(db, cadastro, agir, agora = new Date().toISOString()) {
  const afetados = [];
  for (const clone of clonesEmAndamento(db)) {
    const resultado = aplicarAoClone(clone, cadastro);
    if (resultado.usa) afetados.push({ antigo: clone, ...resultado });
  }
  if (!afetados.length) return { numeros: [], avisos: [] };

  prepararHistoricoDeCadastro(db);
  agir.backup?.();
  const avisos = [];
  const registrar = db.prepare(
    'INSERT INTO pedidos_historico_cadastro (quando, numero, tipo, codigo, campo, de, para, resultado) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
  );
  for (const { clone, trocas } of afetados) {
    let situacao = 'atualizado';
    try {
      db.exec('BEGIN IMMEDIATE');
      try {
        db.prepare('UPDATE emissor_pedidos_clonagem SET payload = ? WHERE numero = ? AND categoria = ?')
          .run(JSON.stringify(clone), String(clone.numero), categoriaDoClone(clone));
        db.exec('COMMIT');
      } catch (erro) {
        db.exec('ROLLBACK');
        throw erro;
      }
      await agir.sincronizar(clone);
      await agir.regerar(clone);
    } catch (erro) {
      situacao = `erro: ${erro.message}`;
      avisos.push(`pedido ${clone.numero}: ${erro.message}`);
      console.error(`cadastro nos pedidos: pedido ${clone.numero}:`, erro);
    }
    const linhas = trocas.length ? trocas : [{ campo: '(dados do cliente/produto)', de: '', para: '' }];
    for (const troca of linhas) {
      registrar.run(agora, String(clone.numero), cadastro.tipo, String(cadastro.codigo), troca.campo, texto(troca.de), texto(troca.para), situacao);
    }
  }
  return { numeros: afetados.map((a) => String(a.clone.numero)), avisos };
}
