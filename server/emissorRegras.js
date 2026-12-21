export const CATEGORIAS = ['CXS', 'PÇS', 'CHQ', 'SPG'];

export function ehEsc(texto) {
  return /^ESC(\s|$)/i.test(String(texto ?? '').trim());
}

/**
 * Quem recebe a entrega de outro representante (ESC): nome e cidade que vieram do PDF da JBS,
 * já que o cadastro do ESC não os tem. Aceita a entrega com `jbs` ou no formato do clone.
 */
export function clienteFinalEsc(entrega) {
  // vale o nome que a entrega leva: com destino próprio, não é a loja de fora que recebe
  if (!ehEsc(String(entrega?.destino ?? '').trim() || entrega?.cliente)) return null;
  const origem = entrega.jbs ?? entrega;
  const [nome, cidade, uf] = [origem.cliente_jbs, origem.cidade, origem.uf].map((v) => String(v ?? '').trim());
  return nome || cidade ? { nome, cidade, uf } : null;
}

/** "ESC … - NOME DO CLIENTE", como o Emissor Local gravava: continua começando por ESC, que é como as telas sabem que não é nosso. */
export function nomeComClienteFinal(esc, final) {
  const nome = String(final?.nome ?? '').replace(/\s*\(\d+\)\s*$/, '');
  return nome ? `${esc} - ${nome}` : esc;
}

export function categoriaDoProduto(categoria) {
  const texto = String(categoria ?? '').trim().toUpperCase();
  return CATEGORIAS.includes(texto) ? texto : '';
}

function produtoDeCategoria(produto) {
  return categoriaDoProduto(produto?.categoria);
}

const CATEGORIAS_CAIXARIA = ['CXS', 'CHQ', 'SPG'];

/**
 * Produtos sem categoria num pedido de caixaria: sem a regra eles cairiam em PÇS em silêncio e o
 * pedido ganharia um cartão PÇS com o mesmo número. PÇS escolhido de propósito (no formulário ou no
 * cadastro) não entra aqui. `semCategoria` marca o produto que já caiu no padrão PÇS ao ser montado.
 * Só olha entregas com produtos (ESC não tem); sem produto de caixaria no pedido devolve lista vazia.
 */
export function produtosForaDeCaixaria(entregas) {
  const lista = [];
  let temCaixaria = false;
  (entregas ?? []).forEach((entrega, indice) => {
    if (ehEsc(entrega.cliente) || ehEsc(entrega.destino)) return;
    for (const produto of entrega.produtos ?? []) {
      const categoria = produtoDeCategoria(produto);
      if (CATEGORIAS_CAIXARIA.includes(categoria)) temCaixaria = true;
      if (produto.semCategoria === true || !categoria) {
        lista.push({ entrega: indice + 1, codigo: String(produto.codigo ?? ''), descricao: String(produto.descricao ?? '') });
      }
    }
  });
  return temCaixaria ? lista : [];
}

export function categoriasDoPedido(entregas) {
  const presentes = new Set();
  for (const entrega of entregas ?? []) {
    if (ehEsc(entrega.cliente) || ehEsc(entrega.destino)) continue;
    for (const produto of entrega.produtos ?? []) {
      const categoria = produtoDeCategoria(produto);
      if (categoria) presentes.add(categoria);
    }
  }
  if (presentes.size === 0) presentes.add('PÇS');
  return CATEGORIAS.filter((c) => presentes.has(c));
}

export function pesoEntrega(entrega) {
  if (ehEsc(entrega.cliente) || ehEsc(entrega.destino)) return Number(entrega.pesoManual ?? 0);
  return (entrega.produtos ?? []).reduce(
    (soma, p) => soma + Number(p.qtd ?? 0) * Number(p.peso ?? 0),
    0,
  );
}

export function valorEntrega(entrega) {
  return (entrega.produtos ?? []).reduce(
    (soma, p) => soma + Number(p.qtd ?? 0) * Number(p.peso ?? 0) * Number(p.preco ?? 0),
    0,
  );
}

export function veiculoDoPeso(peso) {
  return peso <= 18000 ? 'Bi-truck' : 'Carreta';
}

export function resumoPedido(pedido) {
  const entregas = pedido.entregas ?? [];
  const pesoTotal = entregas.reduce((soma, e) => soma + pesoEntrega(e), 0);
  return {
    categorias: categoriasDoPedido(entregas).join('-'),
    pesoTotal,
    valor: entregas.reduce((soma, e) => soma + valorEntrega(e), 0),
    veiculo: veiculoDoPeso(pesoTotal),
    entregas: entregas.length,
    nfsRemessa: entregas.filter((e) => Number(e.operacao) !== 9).length,
  };
}

/** Linhas de uma categoria, como registrar_pedidos_semana do Emissor: só entregas com produto da categoria (ESC entra em PÇS). */
export function linhasHistorico(entregas, clientesPorNome, categoria) {
  return (entregas ?? [])
    .map((entrega, indice) => ({ entrega, indice }))
    .filter(({ entrega }) => {
      if (ehEsc(entrega.cliente) || ehEsc(entrega.destino)) return categoria === 'PÇS';
      return (entrega.produtos ?? []).some((p) => produtoDeCategoria(p) === categoria);
    })
    .map(({ entrega, indice }) => {
      const cliente = String(entrega.cliente ?? '').trim();
      const esc = ehEsc(cliente) || ehEsc(entrega.destino);
      const destinoBruto = String(entrega.destino ?? '').trim() || cliente;
      const destino = esc ? destinoBruto.replace(/\s*\(0\)\s*$/, '').trim() : destinoBruto;
      const final = clienteFinalEsc(entrega);
      const clienteLinha = esc ? nomeComClienteFinal(destino, final) : cliente;
      const dados = clientesPorNome.get(esc ? destinoBruto : cliente) ?? clientesPorNome.get(destino);
      return {
        indice: indice + 1,
        destino,
        cliente: clienteLinha,
        localizacao: final?.cidade ? `${final.cidade}-${final.uf}` : dados ? `${dados.cidade}-${dados.uf}` : '',
      };
    });
}

export function dataBr(iso) {
  const achado = String(iso ?? '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
  return achado ? `${achado[3]}/${achado[2]}/${achado[1]}` : String(iso ?? '');
}

export function dataBrCurta(iso) {
  const achado = String(iso ?? '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
  return achado ? `${achado[3]}/${achado[2]}/${achado[1].slice(2)}` : String(iso ?? '');
}

export function dataCurta(iso) {
  const achado = String(iso ?? '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
  return achado ? `${achado[3]}.${achado[2]}.${achado[1].slice(2)}` : String(iso ?? '');
}

export function nomeArquivoPdf({ numero, categorias, sigla, dataEmbarque }) {
  const bruto = `Pedido Hajan ${categorias} nº ${numero} (Embarque ${sigla} ${dataCurta(dataEmbarque)}).pdf`;
  const limpo = bruto.replace(/[<>:"/\\|?*\u0000-\u001f]+/g, '_').replace(/^[\s.]+|[\s.]+$/g, '');
  return limpo || 'pedido.pdf';
}
