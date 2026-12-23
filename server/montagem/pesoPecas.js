/**
 * Peso padrão por peça (PÇS vendido em "pç"), definido pelo escritório. Vale sobre o peso da
 * planilha de produtos: é aplicado ao importar o cadastro e uma vez ao ligar o servidor.
 * Produto em kg (peso 1 por kg) ou em caixa não muda; peça fora das regras mantém o peso da planilha.
 */
const REGRAS = [
  { padrao: /^TRASEIRO BOI\b/, peso: 70 },
  { padrao: /^DIANTEIRO BOI\b/, peso: 60 },
  { padrao: /^(PONTA DE AGULHA|P\s*\.?\s*AGULHA|PA)\b/, peso: 15 },
  { padrao: /^TRASEIRO VACA\b/, peso: 50 },
];

const normalizar = (texto) =>
  String(texto ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .trim()
    .toUpperCase();

const ehPeca = (unidade) => ['PC', 'PCA', 'PECA'].includes(normalizar(unidade).replace(/[^A-Z]/g, ''));

/** Peso padrão da peça, ou null quando nenhuma regra vale (kg, caixa, outro produto). */
export function pesoPadraoDaPeca(descricao, unidade) {
  if (!ehPeca(unidade)) return null;
  const texto = normalizar(descricao);
  return REGRAS.find((regra) => regra.padrao.test(texto))?.peso ?? null;
}

/** Ajusta o cadastro `emissor_produtos` às regras; devolve quantos produtos mudaram de peso. */
export function aplicarPesosPadrao(db) {
  let linhas;
  try {
    linhas = db.prepare('SELECT rowid AS id, descricao, unidade, peso FROM emissor_produtos').all();
  } catch {
    return 0;
  }
  const atualizar = db.prepare('UPDATE emissor_produtos SET peso = ? WHERE rowid = ?');
  let mudou = 0;
  for (const linha of linhas) {
    const peso = pesoPadraoDaPeca(linha.descricao, linha.unidade);
    if (peso != null && Number(linha.peso) !== peso) {
      atualizar.run(peso, linha.id);
      mudou += 1;
    }
  }
  return mudou;
}

/**
 * Leva o peso padrão às montagens PÇS já salvas: troca o peso das linhas em peça e recalcula o kg
 * da loja (soma de qtd × peso, como em `salvarMontagem`). Devolve quantas montagens mudaram.
 */
export function aplicarPesosNasMontagens(db) {
  let linhas;
  try {
    linhas = db.prepare('SELECT id, paradas FROM pcs_montagens').all();
  } catch {
    return 0;
  }
  const atualizar = db.prepare('UPDATE pcs_montagens SET paradas = ? WHERE id = ?');
  let mudou = 0;
  for (const linha of linhas) {
    let paradas;
    try {
      paradas = JSON.parse(linha.paradas);
    } catch {
      continue;
    }
    if (!Array.isArray(paradas)) continue;
    let alterada = false;
    for (const parada of paradas) {
      const produtos = Array.isArray(parada?.produtos) ? parada.produtos : [];
      let trocou = false;
      for (const produto of produtos) {
        const peso = pesoPadraoDaPeca(produto?.descricao, produto?.unidade);
        if (peso != null && Number(produto.peso) !== peso) {
          produto.peso = peso;
          trocou = true;
        }
      }
      if (trocou) {
        parada.kg = Math.round(produtos.reduce((soma, p) => soma + Number(p.qtd || 0) * Number(p.peso || 0), 0) * 1000) / 1000;
        parada.origem_kg = 'produtos';
        alterada = true;
      }
    }
    if (alterada) {
      atualizar.run(JSON.stringify(paradas), linha.id);
      mudou += 1;
    }
  }
  return mudou;
}

const existeTabela = (db, nome) =>
  Boolean(db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(nome));

/**
 * Pares do sistema antigo: "204" (kg) e "-204" (o mesmo produto em peça). Só conta quando o
 * código sem "-" existe; peça sem par fica como está.
 */
export function paresDePecas(db) {
  if (!existeTabela(db, 'emissor_produtos')) return [];
  return db
    .prepare(
      `SELECT codigo, unidade, peso FROM emissor_produtos p
        WHERE codigo LIKE '-%' AND EXISTS (SELECT 1 FROM emissor_produtos q WHERE q.codigo = substr(p.codigo, 2))`,
    )
    .all()
    .filter((linha) => ehPeca(linha.unidade));
}

/** Troca `codigo: "-204"` por `"204"` em qualquer nível do JSON, devolvendo uma cópia. */
function trocarCodigos(valor, novos) {
  if (Array.isArray(valor)) return valor.map((item) => trocarCodigos(item, novos));
  if (!valor || typeof valor !== 'object') return valor;
  return Object.fromEntries(
    Object.entries(valor).map(([chave, item]) => [
      chave,
      chave === 'codigo' && novos.has(item) ? novos.get(item) : trocarCodigos(item, novos),
    ]),
  );
}

function trocarCodigosNaColuna(db, tabela, coluna, novos) {
  if (!existeTabela(db, tabela)) return;
  const atualizar = db.prepare(`UPDATE ${tabela} SET ${coluna} = ? WHERE rowid = ?`);
  for (const linha of db.prepare(`SELECT rowid AS id, ${coluna} AS json FROM ${tabela}`).all()) {
    let dados;
    try {
      dados = JSON.parse(linha.json);
    } catch {
      continue;
    }
    const trocado = JSON.stringify(trocarCodigos(dados, novos));
    if (trocado !== JSON.stringify(dados)) atualizar.run(trocado, linha.id);
  }
}

/**
 * Junta cada par no código sem "-", vendido em peça com o peso da peça (a tela Carne com osso
 * converte para kg), apaga o "-" e leva montagens e clones salvos para o código que ficou.
 * Usa SAVEPOINT para valer também dentro da transação da importação. Devolve quantos pares juntou.
 */
export function unificarPecas(db) {
  const pares = paresDePecas(db);
  if (!pares.length) return 0;
  const novos = new Map(pares.map((par) => [par.codigo, par.codigo.slice(1)]));
  db.exec('SAVEPOINT unificar_pecas');
  try {
    const manter = db.prepare(
      `UPDATE emissor_produtos
          SET unidade = ?, peso = ?,
              produto_pedido = CASE WHEN produto_pedido LIKE '% KG' THEN substr(produto_pedido, 1, length(produto_pedido) - 3)
                                    ELSE produto_pedido END
        WHERE codigo = ?`,
    );
    const apagar = db.prepare('DELETE FROM emissor_produtos WHERE codigo = ?');
    const temCadastro = existeTabela(db, 'cad_produtos');
    for (const par of pares) {
      const codigo = novos.get(par.codigo);
      manter.run(par.unidade, par.peso, codigo);
      apagar.run(par.codigo);
      if (!temCadastro) continue;
      db.prepare('UPDATE cad_produtos SET unidade = ?, peso_padrao = ?, atualizado_em = ? WHERE codigo = ?').run(
        par.unidade,
        par.peso,
        new Date().toISOString(),
        codigo,
      );
      db.prepare('DELETE FROM cad_produtos WHERE codigo = ?').run(par.codigo);
    }
    trocarCodigosNaColuna(db, 'pcs_montagens', 'paradas', novos);
    trocarCodigosNaColuna(db, 'emissor_pedidos_clonagem', 'payload', novos);
    db.exec('RELEASE unificar_pecas');
  } catch (erro) {
    db.exec('ROLLBACK TO unificar_pecas; RELEASE unificar_pecas');
    throw erro;
  }
  return pares.length;
}

// Peças que o sistema antigo só cadastrou em kg; peso por peça definido pelo escritório.
const SO_EM_KG = new Map([
  ['201', 70], // Traseiro Boi Capão
  ['372672', 70], // Traseiro Boi Capão (1)
  ['352120', 70], // Traseiro Boi Capão (2)
  ['359458', 70], // Traseiro Boi Inteiro
  ['368225', 70], // Traseiro Boi Sem Fralda
  ['209', 50], // Traseiro Vaca c/ Fralda
  ['203', 15], // P. Agulha Boi Capão
  ['205', 45], // Dianteiro Vaca
]);

/** Produtos da lista acima que ainda estão em kg no cadastro. */
export function pecasSoEmKg(db) {
  if (!existeTabela(db, 'emissor_produtos')) return [];
  return db
    .prepare("SELECT codigo FROM emissor_produtos WHERE lower(unidade) = 'kg'")
    .all()
    .filter((linha) => SO_EM_KG.has(linha.codigo));
}

/** Passa essas peças para "pç", para a tela Carne com osso converter entre peça e kg. */
export function converterPecasSoEmKg(db) {
  const linhas = pecasSoEmKg(db);
  if (!linhas.length) return 0;
  const produto = db.prepare("UPDATE emissor_produtos SET unidade = 'pç', peso = ? WHERE codigo = ?");
  const cadastro = existeTabela(db, 'cad_produtos')
    ? db.prepare("UPDATE cad_produtos SET unidade = 'pç', peso_padrao = ?, atualizado_em = ? WHERE codigo = ?")
    : null;
  for (const { codigo } of linhas) {
    produto.run(SO_EM_KG.get(codigo), codigo);
    cadastro?.run(SO_EM_KG.get(codigo), new Date().toISOString(), codigo);
  }
  return linhas.length;
}
