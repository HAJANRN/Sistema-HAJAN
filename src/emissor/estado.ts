import { converterData, converterNumero, dataIso, normalizarBusca } from './formato.ts';
import { categoriasDoPedido, categoriaDoProduto } from './calculo.ts';
import { gruposDeNotas } from './notas.ts';
import type {
  BaseEmissor,
  ClonePayload,
  EntregaForm,
  InfoJbs,
  PedidoForm,
  PedidoJbs,
  ProdutoBase,
  ProdutoForm,
} from './tipos';

export interface DadosGerais {
  numero: string;
  atencao: string;
  local: string;
  unidade: string;
  observacao: string;
  dataEmissao: string;
  dataEmbarque: string;
  dataEntrega: string;
}

export interface Estado {
  carregado: boolean;
  base: BaseEmissor;
  dados: DadosGerais;
  entregas: EntregaForm[];
  avisos: string[];
}

export type Acao =
  | { tipo: 'campo'; campo: keyof DadosGerais; valor: string }
  | { tipo: 'novaEntrega' }
  | { tipo: 'duplicarEntrega'; id: string }
  | { tipo: 'removerEntrega'; id: string }
  | { tipo: 'moverEntrega'; id: string; direcao: -1 | 1 }
  | { tipo: 'novaNota'; entregaId: string }
  | { tipo: 'moverProdutoDeNota'; entregaId: string; produtoId: string; destino: number | 'nova' }
  | { tipo: 'campoEntrega'; id: string; campo: 'cliente' | 'destino'; valor: string }
  | { tipo: 'operacao'; id: string; valor: 3 | 9 }
  | { tipo: 'pesoManual'; id: string; valor: number | null }
  | { tipo: 'novoProduto'; entregaId: string }
  | { tipo: 'campoProduto'; entregaId: string; produtoId: string; campo: keyof ProdutoForm; valor: string | number }
  | { tipo: 'produtoDoCatalogo'; entregaId: string; produtoId: string; produto: ProdutoBase }
  | { tipo: 'limparProduto'; entregaId: string; produtoId: string }
  | { tipo: 'removerProduto'; entregaId: string; produtoId: string }
  | { tipo: 'aplicarClone'; payload: ClonePayload; base: BaseEmissor }
  | { tipo: 'aplicarCorrecao'; payload: ClonePayload; base: BaseEmissor }
  | { tipo: 'aplicarJbs'; pedido: PedidoJbs; comNumero: boolean; base: BaseEmissor }
  | { tipo: 'aviso'; texto: string }
  /** Cadastro alterado pelo pop-up: nova base e, no pedido em andamento, só o que mudou. */
  | {
      tipo: 'cadastroAlterado';
      base: BaseEmissor;
      entidade: 'cliente' | 'produto';
      codigo: string;
      mudou: Record<string, string | number>;
      /** Valores de antes: só a linha que ainda usava o valor antigo acompanha a mudança. */
      antes?: Record<string, string | number>;
    }
  | { tipo: 'limparAvisos' };

let sequencia = 0;
const novoId = () => `id${++sequencia}`;

const isoHoje = () => dataIso(new Date());

/** dd/mm/aaaa (também dd-mm-aaaa, dd.mm.aaaa) → ISO. Vazio ou inválida → ''. */
const brParaIso = (texto: string): string => {
  const data = converterData(texto);
  return data ? dataIso(data) : '';
};

/** Valor numérico do payload; 0 é um valor legítimo, não cai no padrão. */
const numeroOu = (valor: unknown, padrao: number): number => {
  if (typeof valor === 'number') return Number.isFinite(valor) ? valor : padrao;
  if (typeof valor === 'string') {
    const numero = converterNumero(valor);
    return numero === null ? padrao : numero;
  }
  return padrao;
};

/**
 * Produto do catálogo pelo código; código vazio nunca casa (a linha em branco do
 * seletor não é um produto).
 */
const produtoDoCatalogoPorCodigo = (base: BaseEmissor, codigo: string): ProdutoBase | undefined =>
  codigo === '' ? undefined : base.produtos.find((p) => p.codigo === codigo);

const prazoDoCliente = (base: BaseEmissor, cliente: string) => {
  const nome = normalizarBusca(cliente);
  const achado = base.clientes.find(
    (c) => normalizarBusca(c.nome) === nome || normalizarBusca(c.codigo) === nome,
  );
  return achado?.prazo || '';
};

function produtoVazio(base: BaseEmissor, prazo: string, id: string = novoId()): ProdutoForm {
  const primeiro = base.produtos[0];
  return {
    id,
    codigo: primeiro?.codigo ?? '',
    descricao: primeiro?.descricao ?? '',
    qtd: 1,
    unidade: primeiro?.unidade ?? 'kg',
    peso: primeiro?.peso ?? 1,
    preco: 0,
    prazo,
    // Categoria vazia = herdada: o servidor usa a do catálogo e, sem ela, PÇS.
    categoria: '',
  };
}

function entregaVazia(
  base: BaseEmissor,
  id: string = novoId(),
  produtoId: string = novoId(),
): EntregaForm {
  const cliente = base.clientes[0];
  return {
    id,
    cliente: cliente?.nome ?? '',
    operacao: 3,
    destino: 'SEM DESTINO',
    pesoManual: null,
    produtos: [produtoVazio(base, cliente?.prazo ?? '', produtoId)],
  };
}

/**
 * Ids do estado inicial são determinísticos: duas chamadas de estadoInicial(base)
 * devolvem os mesmos ids (o contador global só serve para itens criados depois).
 */
function entregasIniciais(base: BaseEmissor): EntregaForm[] {
  return [entregaVazia(base, 'inicio-entrega-1', 'inicio-produto-1')];
}

export function estadoInicial(base: BaseEmissor): Estado {
  const hoje = isoHoje();
  const entregas = entregasIniciais(base);
  const codigo = entregas[0]?.produtos[0]?.codigo ?? '';
  const categoria =
    categoriaDoProduto(base.produtos.find((produto) => produto.codigo === codigo)?.categoria ?? '') || 'PÇS';
  const numeroSugerido = base.proximosNumeros?.[categoria];
  return {
    carregado: true,
    base,
    dados: {
      numero: numeroSugerido || base.proximoNumero,
      atencao: 'Helcio Venancio',
      local: 'Natal',
      unidade: base.unidades[0]?.rotulo ?? '',
      observacao: '',
      dataEmissao: hoje,
      dataEmbarque: hoje,
      dataEntrega: hoje,
    },
    entregas,
    avisos: [],
  };
}

function numeroSugerido(estado: Estado): string | undefined {
  const categoria = categoriaDoProduto(categoriasDoPedido(pedidoDe(estado), estado.base)[0] ?? '') || 'PÇS';
  return estado.base.proximosNumeros?.[categoria] || estado.base.proximoNumero;
}

function atualizarNumeroSugerido(antes: Estado, depois: Estado): Estado {
  const sugestaoAntes = numeroSugerido(antes);
  if (!sugestaoAntes || antes.dados.numero !== sugestaoAntes) return depois;
  const sugestaoDepois = numeroSugerido(depois);
  return sugestaoDepois
    ? { ...depois, dados: { ...depois.dados, numero: sugestaoDepois } }
    : depois;
}

export function trocarOperacao(estado: Estado, id: string, operacao: 3 | 9): Estado {
  return {
    ...estado,
    entregas: estado.entregas.map((e) =>
      e.id === id ? { ...e, operacao, destino: operacao === 9 ? '' : e.destino || 'SEM DESTINO' } : e,
    ),
  };
}

/** Rota digitada na carne com osso que é sigla (ou nome) de unidade: o rótulo dela; senão null. */
export function unidadeDaRota(unidades: BaseEmissor['unidades'], rota: string | null | undefined): string | null {
  const busca = normalizarBusca(String(rota ?? '').trim());
  if (!busca) return null;
  const achada = unidades.find((u) => [u.sigla, u.rotulo, u.nome].some((texto) => normalizarBusca(texto) === busca));
  return achada?.rotulo ?? null;
}

export function aplicarClone(estadoAtual: Estado, payload: ClonePayload, base: BaseEmissor): Estado {
  const buscaUnidade = normalizarBusca(payload.unidade);
  const unidade =
    base.unidades.find(
      (u) =>
        normalizarBusca(u.rotulo) === buscaUnidade ||
        normalizarBusca(u.sigla) === buscaUnidade ||
        normalizarBusca(u.nome) === buscaUnidade,
    )?.rotulo ??
    payload.unidade;
  const hoje = isoHoje();
  const entregas: EntregaForm[] = (payload.entregas ?? []).map((entrega) => {
    const prazo = prazoDoCliente(base, entrega.cliente);
    const operacao = entrega.operacao === 9 ? 9 : 3;
    return {
      id: novoId(),
      cliente: entrega.cliente,
      operacao,
      // Operação 9 não tem destino (spec): o clone não pode reintroduzi-lo.
      destino: operacao === 9 ? '' : (entrega.destino ?? ''),
      pesoManual: entrega.peso_manual ?? null,
      produtos: (entrega.produtos ?? []).map((produto) => {
        // O servidor recalcula com o peso do catálogo quando o código existe; manter o
        // peso do clone antigo faria o total da tela divergir do PDF.
        const catalogo = produtoDoCatalogoPorCodigo(base, produto.codigo);
        return {
          id: novoId(),
          codigo: produto.codigo,
          descricao: produto.descricao,
          qtd: numeroOu(produto.qtd, 0),
          unidade: produto.unidade || 'kg',
          peso: catalogo ? pesoDoCatalogo(catalogo.peso, produto.unidade || 'kg') : numeroOu(produto.peso, 1),
          preco: numeroOu(produto.preco, 0),
          prazo: produto.prazo || prazo,
          // O clone não traz categoria: o produto herdado do catálogo continua herdando
          // (sem entrada no catálogo, o servidor aplica PÇS, como antes).
          categoria: '',
        };
      }),
    };
  });
  // Clone sem entregas mantém as atuais (contrato do brief) como cópia, sem
  // compartilhar as referências do estado anterior.
  const anteriores: EntregaForm[] = estadoAtual.entregas.map((entrega) => ({
    ...entrega,
    produtos: entrega.produtos.map((produto) => ({ ...produto })),
  }));
  return {
    ...estadoAtual,
    dados: {
      numero: String(payload.numero ?? estadoAtual.dados.numero),
      atencao: payload.atencao || 'Helcio Venancio',
      local: payload.local || 'Natal',
      unidade,
      observacao: payload.observacao ?? '',
      dataEmissao: brParaIso(payload.data_pedido) || hoje,
      dataEmbarque: brParaIso(payload.data_embarque) || hoje,
      dataEntrega: brParaIso(payload.data_entrega) || hoje,
    },
    entregas: entregas.length > 0 ? entregas : anteriores,
  };
}

const CAMPOS_JBS: (keyof InfoJbs)[] = [
  'pedido_jbs',
  'inst_filial',
  'instrucao',
  'transportadora',
  'placa',
  'motorista',
  'cliente_jbs',
  'cidade',
  'uf',
];

/** ISO → dd/mm/aaaa (o formato que o payload de clone usa). */
function isoParaBr(iso: string): string {
  const achado = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  return achado ? `${achado[3]}/${achado[2]}/${achado[1]}` : '';
}

/**
 * Carrega no formulário o pedido montado do PDF da JBS (relatório ou instrução fechada).
 * Entregas, datas, unidade e observação sempre mudam. `comNumero` é o "carregar para gerar"
 * do Emissor Local: também põe o próximo nº da série, A/C Kassius e local Natal; sem ele
 * ("só carregar") nº, A/C e local do pedido atual ficam como estão.
 */
export function aplicarJbs(
  estadoAtual: Estado,
  pedido: PedidoJbs,
  comNumero: boolean,
  base: BaseEmissor,
): Estado {
  const atual = estadoAtual.dados;
  const payload: ClonePayload = {
    numero: comNumero && pedido.numero ? pedido.numero : atual.numero,
    atencao: comNumero ? 'Kassius' : atual.atencao,
    local: comNumero ? 'Natal' : atual.local,
    // Unidade fora do cadastro: fica a atual e o aviso pede para escolher.
    unidade: pedido.unidade || atual.unidade,
    observacao: pedido.observacao ?? '',
    data_pedido: isoParaBr(atual.dataEmissao),
    data_embarque: pedido.data_embarque || isoParaBr(atual.dataEmbarque),
    data_entrega: pedido.data_entrega || isoParaBr(atual.dataEntrega),
    entregas: pedido.entregas.map((entrega) => ({
      cliente: entrega.cliente,
      destino: entrega.destino,
      operacao: entrega.operacao,
      peso_manual: entrega.peso_manual ?? null,
      produtos: entrega.produtos,
    })),
  };
  return comDadosJbs(aplicarClone(estadoAtual, payload, base), pedido.entregas);
}

/**
 * Na correção vale a categoria gravada no pedido: se o produto saiu do cadastro, herdar de lá
 * mudaria a categoria e abriria outro pedido com o mesmo número.
 */
function comCategorias(carregado: Estado, payload: ClonePayload): Estado {
  return {
    ...carregado,
    entregas: carregado.entregas.map((entrega, i) => ({
      ...entrega,
      produtos: entrega.produtos.map((produto, j) => {
        const gravado = payload.entregas?.[i]?.produtos?.[j] as { categoria?: string } | undefined;
        return gravado?.categoria ? { ...produto, categoria: gravado.categoria } : produto;
      }),
    })),
  };
}

/** Devolve a cada entrega o que veio da JBS (instrução, Inst. Filial…), na mesma ordem. */
function comDadosJbs(carregado: Estado, origens: object[]): Estado {
  return {
    ...carregado,
    entregas: carregado.entregas.map((entrega, indice) => {
      const origem = origens[indice] as InfoJbs | undefined;
      if (!origem) return entrega;
      const jbs: InfoJbs = {};
      for (const campo of CAMPOS_JBS) {
        const valor = String(origem[campo] ?? '').trim();
        if (valor) jbs[campo] = valor;
      }
      return Object.keys(jbs).length ? { ...entrega, jbs } : entrega;
    }),
  };
}

/**
 * Peso por unidade de um produto do cadastro, como o servidor calcula: em kg é 1 (a quantidade já
 * é o peso, mesmo para produto vendido em peça/caixa); nas outras unidades, o peso do cadastro.
 */
export function pesoDoCatalogo(pesoCadastro: number, unidade: string): number {
  return String(unidade ?? '').trim().toLowerCase() === 'kg' ? 1 : pesoCadastro;
}

/** Aplica um campo do formulário convertendo o valor para o tipo da coluna. */
function produtoComCampo(
  produto: ProdutoForm,
  campo: keyof ProdutoForm,
  valor: string | number,
): ProdutoForm {
  const copia: ProdutoForm = { ...produto };
  if (campo === 'qtd' || campo === 'peso' || campo === 'preco') {
    const numero = typeof valor === 'number' ? valor : converterNumero(valor);
    if (numero === null || !Number.isFinite(numero)) return produto;
    copia[campo] = numero;
  } else {
    copia[campo] = String(valor ?? '');
  }
  return copia;
}

/**
 * Produto sem código: linha vazia depois de escolher "—" no seletor (o clone de
 * um código fora do catálogo não fica preso). O servidor recusa a emissão
 * enquanto não houver produto escolhido, que é o mesmo que a linha em branco diz.
 */
function produtoLimpo(produto: ProdutoForm): ProdutoForm {
  return { ...produto, codigo: '', descricao: '', categoria: '', qtd: 1, peso: 0, preco: 0 };
}

const mover = <T,>(lista: T[], indice: number, direcao: -1 | 1): T[] => {
  const destino = indice + direcao;
  if (indice < 0 || destino < 0 || destino >= lista.length) return lista;
  const copia = [...lista];
  [copia[indice], copia[destino]] = [copia[destino], copia[indice]];
  return copia;
};

export const temPcs = (estado: Estado): boolean =>
  categoriasDoPedido({ ...estado.dados, entregas: estado.entregas }, estado.base).includes('PÇS');

/** As entregas do pedido por parada: em PÇS, as notas do mesmo cliente andam juntas. */
export function paradasDoPedido(estado: Estado): EntregaForm[][] {
  return temPcs(estado) ? gruposDeNotas(estado.entregas) : estado.entregas.map((e) => [e]);
}

/** Dentro da parada a nota troca de lugar com a vizinha; na ponta, a parada inteira anda. */
function moverNaRota(estado: Estado, id: string, direcao: -1 | 1): EntregaForm[] {
  const paradas = paradasDoPedido(estado);
  const i = paradas.findIndex((notas) => notas.some((e) => e.id === id));
  if (i < 0) return estado.entregas;
  const n = paradas[i].findIndex((e) => e.id === id);
  if (n + direcao >= 0 && n + direcao < paradas[i].length) {
    return paradas.map((notas, j) => (j === i ? mover(notas, n, direcao) : notas)).flat();
  }
  return mover(paradas, i, direcao).flat();
}

/** Outra nota fiscal da mesma parada: mesmo cliente, destino e operação, com uma linha em branco. */
function novaNota(estado: Estado, entregaId: string): Estado {
  const notas = paradasDoPedido(estado).find((grupo) => grupo.some((e) => e.id === entregaId));
  if (!notas) return estado;
  const [primeira] = notas;
  const vazia = entregaVazia(estado.base);
  const prazo = prazoDoCliente(estado.base, primeira.cliente);
  const nova: EntregaForm = {
    ...primeira,
    id: vazia.id,
    pesoManual: null,
    produtos: vazia.produtos.map((p) => ({ ...p, prazo })),
  };
  const ultima = notas[notas.length - 1];
  return { ...estado, entregas: estado.entregas.flatMap((e) => (e === ultima ? [e, nova] : [e])) };
}

function moverProdutoDeNota(estado: Estado, acao: Extract<Acao, { tipo: 'moverProdutoDeNota' }>): Estado {
  const notas = paradasDoPedido(estado).find((grupo) => grupo.some((e) => e.id === acao.entregaId));
  const origem = notas?.find((e) => e.id === acao.entregaId);
  const linha = origem?.produtos.find((p) => p.id === acao.produtoId);
  if (!notas || !origem || !linha) return estado;
  const destino = acao.destino === 'nova' ? null : notas[acao.destino];
  if (destino === origem || destino === undefined || (!destino && origem.produtos.length === 1)) return estado;
  const sobra = origem.produtos.filter((p) => p.id !== linha.id);
  const nova: EntregaForm | null = destino ? null : { ...origem, id: novoId(), pesoManual: null, produtos: [linha] };
  const entregas = estado.entregas.flatMap((e) => {
    const atual = e === origem ? (sobra.length ? [{ ...e, produtos: sobra }] : []) : e === destino ? [{ ...e, produtos: [...e.produtos, linha] }] : [e];
    return nova && e === notas[notas.length - 1] ? [...atual, nova] : atual;
  });
  return { ...estado, entregas };
}

/**
 * "+ Entrega" é outra parada: se o cliente padrão a juntaria a uma já existente (viraria nota dela),
 * nasce sem cliente para ser escolhido.
 */
function entregaNova(estado: Estado): EntregaForm {
  const nova = entregaVazia(estado.base);
  const paradas = paradasDoPedido({ ...estado, entregas: [...estado.entregas, nova] });
  return paradas.some((notas) => notas.length > 1 && notas.includes(nova)) ? { ...nova, cliente: '' } : nova;
}

function cadastroAlterado(estado: Estado, acao: Extract<Acao, { tipo: 'cadastroAlterado' }>): Estado {
  const { base, codigo, mudou } = acao;
  if (acao.entidade === 'cliente') {
    if (mudou.prazo_padrao === undefined) return { ...estado, base };
    const nomes = new Set(base.clientes.filter((c) => c.codigo === codigo).map((c) => c.nome));
    const prazo = String(mudou.prazo_padrao);
    const prazoAntigo = acao.antes?.prazo_padrao === undefined ? null : String(acao.antes.prazo_padrao).trim();
    const seguia = (p: ProdutoForm) => prazoAntigo === null || p.prazo.trim() === prazoAntigo;
    return {
      ...estado,
      base,
      entregas: estado.entregas.map((e) =>
        nomes.has(e.cliente) ? { ...e, produtos: e.produtos.map((p) => (seguia(p) ? { ...p, prazo } : p)) } : e,
      ),
    };
  }
  const produto = produtoDoCatalogoPorCodigo(base, codigo);
  if (!produto) return { ...estado, base };
  const antes = acao.antes;
  const atualizar = (p: ProdutoForm): ProdutoForm => {
    if (p.codigo !== codigo) return p;
    // com `antes`, a linha só acompanha o que ainda estava igual ao cadastro antigo
    const seguiaPeso =
      !antes || (p.unidade === String(antes.unidade ?? p.unidade) && p.peso === pesoDoCatalogo(Number(antes.peso ?? p.peso), p.unidade));
    const seguiaDescricao = !antes || antes.descricao === undefined || p.descricao === antes.descricao;
    const unidade = mudou.unidade === undefined || !seguiaPeso ? p.unidade : produto.unidade;
    const mudouPeso = seguiaPeso && (mudou.unidade !== undefined || mudou.peso !== undefined);
    return {
      ...p,
      descricao: mudou.descricao === undefined || !seguiaDescricao ? p.descricao : produto.descricao,
      unidade,
      peso: mudouPeso ? pesoDoCatalogo(produto.peso, unidade) : p.peso,
    };
  };
  return { ...estado, base, entregas: estado.entregas.map((e) => ({ ...e, produtos: e.produtos.map(atualizar) })) };
}

/** Cliente, destino e operação são da parada: a mudança vale para todas as notas dela. */
export function reduzir(estado: Estado, acao: Acao): Estado {
  if (acao.tipo !== 'campoEntrega' && acao.tipo !== 'operacao') return reduzirUma(estado, acao);
  const notas = paradasDoPedido(estado).find((grupo) => grupo.some((e) => e.id === acao.id));
  if (!notas || notas.length === 1) return reduzirUma(estado, acao);
  return notas.reduce((atual, nota) => reduzirUma(atual, { ...acao, id: nota.id }), estado);
}

function reduzirUma(estado: Estado, acao: Acao): Estado {
  switch (acao.tipo) {
    case 'campo':
      return { ...estado, dados: { ...estado.dados, [acao.campo]: acao.valor } };
    case 'novaEntrega':
      return atualizarNumeroSugerido(estado, { ...estado, entregas: [...estado.entregas, entregaNova(estado)] });
    case 'duplicarEntrega': {
      const indice = estado.entregas.findIndex((e) => e.id === acao.id);
      if (indice < 0) return estado;
      const original = estado.entregas[indice];
      const copia: EntregaForm = {
        ...original,
        id: novoId(),
        produtos: original.produtos.map((p) => ({ ...p, id: novoId() })),
      };
      const entregas = [...estado.entregas];
      entregas.splice(indice + 1, 0, copia);
      return atualizarNumeroSugerido(estado, { ...estado, entregas });
    }
    case 'removerEntrega': {
      if (estado.entregas.length <= 1) return estado;
      return atualizarNumeroSugerido(estado, { ...estado, entregas: estado.entregas.filter((e) => e.id !== acao.id) });
    }
    case 'moverEntrega':
      return { ...estado, entregas: moverNaRota(estado, acao.id, acao.direcao) };
    case 'novaNota':
      return atualizarNumeroSugerido(estado, novaNota(estado, acao.entregaId));
    case 'moverProdutoDeNota':
      return atualizarNumeroSugerido(estado, moverProdutoDeNota(estado, acao));
    case 'campoEntrega': {
      const depois = {
        ...estado,
        entregas: estado.entregas.map((e) => {
          if (e.id !== acao.id) return e;
          // Operação 9 não tem destino (spec): nem um dispatch direto o reintroduz.
          if (acao.campo === 'destino' && e.operacao === 9) return e;
          if (acao.campo === 'destino' || acao.valor === e.cliente) return { ...e, [acao.campo]: acao.valor };
          // outro cliente, outro prazo: nenhuma linha fica com o do anterior
          const prazo = prazoDoCliente(estado.base, acao.valor);
          return { ...e, cliente: acao.valor, produtos: e.produtos.map((p) => ({ ...p, prazo })) };
        }),
      };
      return atualizarNumeroSugerido(estado, depois);
    }
    case 'operacao':
      return atualizarNumeroSugerido(estado, trocarOperacao(estado, acao.id, acao.valor));
    case 'pesoManual':
      return {
        ...estado,
        entregas: estado.entregas.map((e) =>
          e.id === acao.id ? { ...e, pesoManual: acao.valor } : e,
        ),
      };
    case 'novoProduto':
      return atualizarNumeroSugerido(estado, {
        ...estado,
        entregas: estado.entregas.map((e) =>
          e.id === acao.entregaId
            ? {
                ...e,
                produtos: [
                  ...e.produtos,
                  produtoVazio(estado.base, prazoDoCliente(estado.base, e.cliente)),
                ],
              }
            : e,
        ),
      });
    case 'campoProduto': {
      const depois = {
        ...estado,
        entregas: estado.entregas.map((e) =>
          e.id === acao.entregaId
            ? {
                ...e,
                produtos: e.produtos.map((p) =>
                  p.id === acao.produtoId ? produtoComCampo(p, acao.campo, acao.valor) : p,
                ),
              }
            : e,
        ),
      };
      return atualizarNumeroSugerido(estado, depois);
    }
    case 'produtoDoCatalogo': {
      const depois = {
        ...estado,
        entregas: estado.entregas.map((e) =>
          e.id === acao.entregaId
            ? {
                ...e,
                produtos: e.produtos.map((p) =>
                  p.id === acao.produtoId
                    ? {
                        ...p,
                        codigo: acao.produto.codigo,
                        descricao: acao.produto.descricao,
                        unidade: acao.produto.unidade,
                        peso: acao.produto.peso,
                        // Trocar o produto volta a categoria para "herdada": a do
                        // produto anterior não pode continuar valendo para o novo.
                        categoria: '',
                      }
                    : p,
                ),
              }
            : e,
        ),
      };
      return atualizarNumeroSugerido(estado, depois);
    }
    case 'limparProduto':
      return atualizarNumeroSugerido(estado, {
        ...estado,
        entregas: estado.entregas.map((e) =>
          e.id === acao.entregaId
            ? {
                ...e,
                produtos: e.produtos.map((p) => (p.id === acao.produtoId ? produtoLimpo(p) : p)),
              }
            : e,
        ),
      });
    case 'removerProduto':
      return atualizarNumeroSugerido(estado, {
        ...estado,
        entregas: estado.entregas.map((e) =>
          e.id === acao.entregaId
            ? { ...e, produtos: e.produtos.filter((p) => p.id !== acao.produtoId) }
            : e,
        ),
      });
    case 'cadastroAlterado':
      return atualizarNumeroSugerido(estado, cadastroAlterado(estado, acao));
    case 'aplicarClone':
      return aplicarClone(estado, acao.payload, acao.base);
    // corrigir é o mesmo pedido: a instrução continua valendo (clonar para um novo não a copia)
    case 'aplicarCorrecao':
      return comCategorias(
        comDadosJbs(aplicarClone(estado, acao.payload, acao.base), acao.payload.entregas ?? []),
        acao.payload,
      );
    case 'aplicarJbs':
      return aplicarJbs(estado, acao.pedido, acao.comNumero, acao.base);
    case 'aviso':
      return { ...estado, avisos: [...estado.avisos, acao.texto] };
    case 'limparAvisos':
      return { ...estado, avisos: [] };
  }
}

/** O formulário guarda ids locais; a API recebe só os dados. */
export function pedidoDe(estado: Estado): PedidoForm {
  return {
    ...estado.dados,
    entregas: estado.entregas.map((e) => ({
      ...e,
      produtos: e.produtos.map((p) => ({ ...p })),
    })),
  };
}

/** Corpo do POST /api/emissor/pedidos, sem campos de uso local. */
export function paraPayloadApi(pedido: PedidoForm) {
  return {
    numero: pedido.numero,
    atencao: pedido.atencao,
    local: pedido.local,
    unidade: pedido.unidade,
    observacao: pedido.observacao,
    dataEmissao: pedido.dataEmissao,
    dataEmbarque: pedido.dataEmbarque,
    dataEntrega: pedido.dataEntrega,
    entregas: pedido.entregas.map((e) => ({
      cliente: e.cliente,
      operacao: e.operacao,
      destino: e.destino,
      pesoManual: e.pesoManual,
      ...(e.jbs && Object.keys(e.jbs).length ? { jbs: e.jbs } : {}),
      produtos: e.produtos.map((p) => ({
        codigo: p.codigo,
        descricao: p.descricao,
        qtd: p.qtd,
        unidade: p.unidade,
        peso: p.peso,
        preco: p.preco,
        prazo: p.prazo,
        // Categoria vazia = herdada: omitida, o servidor usa a do catálogo e, sem ela, PÇS.
        ...(p.categoria ? { categoria: p.categoria } : {}),
      })),
    })),
  };
}
