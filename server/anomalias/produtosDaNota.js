/**
 * A nota fiscal diz quais são os produtos, os quilos e o preço: completa as linhas da anomalia só no que está
 * vazio. Sem certeza de qual produto é a linha, ela fica como está.
 */
const PESO_IGUAL = 0.01;

const codigoDe = (produto) => /^\d{4,}/.exec(String(produto ?? '').trim())?.[0] ?? '';
const corteDe = (produto) =>
  String(produto ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase()
    .replace(/^[\s\d]+/, '')
    .split(/\s+/)[0];

/** `valores`: valor total de cada código de produto na nota. */
export function comPreco(itensDaNota, valores = {}) {
  return itensDaNota.map((item) => {
    const valor = valores[codigoDe(item.produto) || item.produto];
    return !item.preco && valor > 0 && item.faturado_kg > 0
      ? { ...item, preco: Math.round((valor / item.faturado_kg) * 10_000) / 10_000 }
      : item;
  });
}

export function completarPelaNota(itens, itensDaNota) {
  const livres = new Set(itensDaNota);
  const pares = new Map();
  const casar = (serve) => {
    for (const linha of itens) {
      if (pares.has(linha)) continue;
      const candidatos = [...livres].filter((n) => serve(linha, n));
      if (candidatos.length !== 1) continue;
      pares.set(linha, candidatos[0]);
      livres.delete(candidatos[0]);
    }
  };
  casar((l, n) => codigoDe(l.produto) !== '' && codigoDe(l.produto) === codigoDe(n.produto));
  casar((l, n) => l.faturado_kg > 0 && Math.abs(l.faturado_kg - n.faturado_kg) < PESO_IGUAL);
  // a última linha, só com o nome, é o último produto da nota quando o corte é o mesmo
  if (itens.length === itensDaNota.length && pares.size === itens.length - 1) {
    casar((l, n) => !l.faturado_kg && corteDe(l.produto) !== '' && corteDe(l.produto) === corteDe(n.produto));
  }
  return itens.map((linha) => {
    const nota = pares.get(linha);
    if (!nota) return linha;
    return {
      ...linha,
      produto: linha.produto || nota.produto,
      faturado_kg: linha.faturado_kg || nota.faturado_kg,
      preco: linha.preco || nota.preco,
    };
  });
}
