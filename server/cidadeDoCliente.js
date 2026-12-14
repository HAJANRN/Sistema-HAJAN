/** Há planilha que traz o código do cliente na coluna da cidade; a cidade certa está no cadastro. */
export function cidadesPorCodigo(db) {
  try {
    const clientes = db.prepare('SELECT nome_formatado AS nome, cidade, uf FROM emissor_clientes').all();
    return new Map(
      clientes.flatMap((c) => {
        const codigo = /\((\d+)\)\s*$/.exec(String(c.nome ?? ''))?.[1];
        return codigo && c.cidade ? [[codigo, { city: c.cidade, uf: c.uf ?? '' }]] : [];
      }),
    );
  } catch (erro) {
    if (/no such table/i.test(String(erro?.message))) return new Map();
    throw erro;
  }
}

export function comCidade(entrega, mapa) {
  const achado = mapa.get(String(entrega.city ?? '').trim());
  return achado ? { ...entrega, city: achado.city, uf: entrega.uf || achado.uf } : entrega;
}
