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
