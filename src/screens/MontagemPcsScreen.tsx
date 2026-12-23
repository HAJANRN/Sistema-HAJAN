import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent, type PointerEvent as PointerDoReact, type ReactNode } from 'react';
import { sugerirCostume, type Costume } from '../montagem/costume';
import { pecasNoCarro, textoDaContagem } from '../montagem/pecasNoCarro';
import { CASADAS, PECAS_POR_CASADA, produtosDaCasada, type TipoCasada } from '../montagem/casada';
import { clienteDaLoja } from '../montagem/clienteDaLoja';
import { completarPeso, META_KG } from '../montagem/completarPeso';
import { exigeSemFralda, quantidadeFixa, regraDeSeparacao, type RegraCliente } from '../montagem/regrasClientes';
import { dividirFaturamento } from '../montagem/faturarSeparado';
import { RegrasClientesPainel } from './montagem/RegrasClientesPainel';
import '../montagem-pcs.css';
import { agulhaDeVaca, aplicarSemFralda, ehPontaDeAgulha } from '../montagem/semFralda';
import { BotaoCadastro, usePodeGerir } from './EditarCadastro';
import { filtrarLojas, lojasDoCadastro } from '../montagem/lojasDoCadastro';
import { moverParaPosicao, passoDeRolagem, posicaoPeloPonteiro } from '../montagem/arrastarParada';
import { Check, ChevronDown, FilePlus2, GripVertical, Layers, ListChecks, Package, Pencil, Plus, Repeat, Save, Scale, Search, Sparkles, Trash2, Truck, Undo2, X } from 'lucide-react';
import {
  api,
  type CadastroDoPedido,
  type FaturadoComoPcs,
  type GrupoPcs,
  type LojaPcs,
  type MontagemPcs,
  type PanoramaPcs,
  type ParadaPcs,
  type PrecoAnteriorPcs,
  type ProdutoParadaPcs,
  type SugestaoGrupoPcs,
} from '../api';
import type { BaseEmissor, ClienteBase, PedidoDaMontagem, ProdutoBase } from '../emissor/tipos';
import { fmtKg, fmtMoney, todayISO } from '../utils';

const CORES = ['#0b63a8', '#13695d', '#94601f', '#84322c', '#4a3e86', '#1d7a4b', '#b56d0c', '#2e3a33'];
// Escuro o bastante para o número e o nome em branco serem legíveis (contraste ≥ 4,5:1).
const SEM_GRUPO = '#5f6b64';
const SEM_REGRAS: RegraCliente[] = [];

/**
 * Nomes curtos para a carreta: tira as palavras do começo que todas as paradas repetem
 * ("J L MEDEIROS LOJA 01" → "LOJA 01"), para o pedaço que distingue a loja caber no bloco.
 */
function nomesCurtos(nomes: string[]): string[] {
  if (nomes.length < 2) return nomes;
  const palavras = nomes.map((n) => n.trim().split(/\s+/));
  let comum = 0;
  while (palavras.every((p) => p.length > comum + 1 && p[comum] === palavras[0][comum])) comum += 1;
  return palavras.map((p) => p.slice(comum).join(' '));
}

const corDoGrupo = (grupo: GrupoPcs | undefined) => (grupo ? grupo.cor ?? CORES[grupo.id % CORES.length] : SEM_GRUPO);

const dataBr = (iso: string | null | undefined) => (iso ? iso.slice(0, 10).split('-').reverse().join('/') : '—');

const rotasTexto = (rotas: Record<string, number>) =>
  Object.entries(rotas)
    .sort((a, b) => b[1] - a[1])
    .map(([rota, vezes]) => `${rota} ${vezes}×`)
    .join(' · ');

const montagemVazia = (): MontagemPcs => ({
  id: null,
  titulo: '',
  rota: null,
  data_embarque: todayISO(),
  data_entrega: null,
  capacidade_kg: null,
  paradas: [],
  pedido_id: null,
});

/** "Faturado como" que mais cobre as lojas do grupo (nota emitida para o CD da rede). */
function faturadoDoGrupo(grupo: GrupoPcs, faturados: FaturadoComoPcs[]) {
  const chaves = new Set(grupo.lojas.map((l) => l.chave));
  let melhor: FaturadoComoPcs | null = null;
  for (const fat of faturados) {
    const comuns = fat.lojas.filter((c) => chaves.has(c)).length;
    if (comuns < 2 || comuns * 2 < fat.lojas.length) continue;
    if (!melhor || fat.cargas > melhor.cargas) melhor = fat;
  }
  return melhor;
}

const lojaParaParada = (loja: LojaPcs, grupoId: number | null): ParadaPcs => ({
  chave: loja.chave,
  nome: loja.nome,
  cidade: loja.cidade,
  uf: loja.uf,
  kg: loja.peso_medio_kg,
  origem_kg: loja.peso_medio_kg != null ? 'media' : null,
  grupo_id: grupoId,
});

const ORIGEM: Record<string, string> = {
  nota: 'nota',
  media: 'média',
  rateio: 'rateio',
  manual: 'digitado',
  produtos: 'produtos',
};

// Mesma chave do servidor (montagemPcs.js): nome sem "#(...)#", sem "(código)", sem acento.
const semAcento = (texto: string) => texto.normalize('NFD').replace(/[̀-ͯ]/g, '');
const chaveNome = (nome: string) =>
  semAcento(
    String(nome ?? '')
      .replace(/#\(.*?\)#/g, ' ')
      .replace(/\(\s*\d+\s*\)\s*$/, ' ')
      .toUpperCase(),
  )
    .replace(/[^A-Z0-9 ]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
const codigoNoNome = (nome: string) => /\((\d{3,})\)\s*$/.exec(String(nome ?? ''))?.[1] ?? null;
/** Código do cadastro quando o nome traz "(1234567)"; senão o nome (como `chaveCliente` do servidor). */
const chaveCliente = (nome: string) => {
  const codigo = codigoNoNome(nome);
  if (codigo && !/^0+$/.test(codigo)) return codigo;
  return chaveNome(nome);
};
const ehEscritorio = (nome: string) => /^(ESC\b|SEM DESTINO)/i.test(String(nome ?? '').trim());

const pesoDosProdutos = (produtos: ProdutoParadaPcs[]) => produtos.reduce((soma, p) => soma + p.qtd * p.peso, 0);
const valorDosProdutos = (produtos: ProdutoParadaPcs[]) => produtos.reduce((soma, p) => soma + p.qtd * p.peso * p.preco, 0);
const arredondar = (valor: number) => Math.round(valor * 1000) / 1000;

/** Com produtos, o peso da parada é a soma deles; sem produtos volta a ser digitado. */
function recalcularParada(parada: ParadaPcs): ParadaPcs {
  const produtos = parada.produtos ?? [];
  if (produtos.length) return { ...parada, kg: arredondar(pesoDosProdutos(produtos)), origem_kg: 'produtos', rateio_de: undefined };
  if (parada.origem_kg === 'produtos') return { ...parada, kg: null, origem_kg: null };
  return parada;
}

const produtoVazio = (): ProdutoParadaPcs => ({ codigo: '', descricao: '', qtd: 0, unidade: 'kg', peso: 1, preco: 0 });

const ehKg = (unidade: string | null | undefined) => String(unidade ?? '').trim().toLowerCase() === 'kg';

/** Produto vendido por peça/caixa com peso no cadastro: a linha pode ir em peça ou em kg. */
const podeTrocarUnidade = (catalogo: ProdutoBase | undefined) =>
  Boolean(catalogo && !ehKg(catalogo.unidade) && Number(catalogo.peso) > 0);

/**
 * Passa a linha de peça para kg (ou de volta), mantendo o peso: 3 pç × 11,6 kg viram 35 kg, e
 * 35 kg voltam a 3 pç. Em kg o peso por unidade é 1, como nos produtos vendidos por kg.
 */
function trocarUnidade(item: ProdutoParadaPcs, catalogo: ProdutoBase | undefined): ProdutoParadaPcs {
  if (!catalogo || !podeTrocarUnidade(catalogo)) return item;
  if (ehKg(item.unidade)) {
    return { ...item, unidade: catalogo.unidade, peso: catalogo.peso, qtd: item.qtd ? Math.max(1, Math.round(item.qtd / catalogo.peso)) : 0 };
  }
  return { ...item, unidade: 'kg', peso: 1, qtd: Math.round(item.qtd * item.peso) };
}

/**
 * Troca o produto da linha guardando o peso que já estava nela: 3 pç de 11,6 kg trocadas por um
 * produto vendido em kg viram 35 kg; linha que estava em kg continua em kg.
 */
function trocarProdutoDaLinha(item: ProdutoParadaPcs, produto: ProdutoBase, preco: number | null): ProdutoParadaPcs {
  const kg = item.qtd * (item.peso || 1);
  // Linha nova (sem quantidade) entra na unidade do cadastro.
  const emKg = ehKg(item.unidade) && item.qtd > 0 && podeTrocarUnidade(produto);
  const unidade = emKg ? 'kg' : produto.unidade || 'kg';
  const peso = emKg || ehKg(unidade) ? 1 : produto.peso || 1;
  const qtd = !kg ? 0 : peso === 1 ? Math.round(kg) : Math.max(1, Math.round(kg / peso));
  return { ...item, codigo: produto.codigo, descricao: produto.descricao, unidade, peso, qtd, preco: preco ?? item.preco };
}

/** Título de uma etapa da montagem (carga → ordem de entrega → produtos), com ações à direita. */
function Etapa({ numero, titulo, children }: { numero: number; titulo: string; children?: ReactNode }) {
  return (
    <div className="mpcs-etapa">
      <span className="mpcs-etapa-num" aria-hidden="true">
        {numero}
      </span>
      <h3>{titulo}</h3>
      {children && <div className="mpcs-etapa-acoes">{children}</div>}
    </div>
  );
}

/** Peça ⇄ kg da linha: dois botões, o ativo marcado; produto só em kg mostra só a unidade. */
/** Total de cada produto no carro, para conferir o carregamento. */
function PecasNoCarro({ contagens }: { contagens: ReturnType<typeof pecasNoCarro> }) {
  if (!contagens.length) return null;
  const total = contagens.reduce((soma, c) => soma + c.kg, 0);
  return (
    <section className="mpcs-pecas" aria-label="Peças no carro">
      <h4>Peças no carro</h4>
      <ul>
        {contagens.map((c) => (
          <li key={c.codigo}>
            <span className="mpcs-pecas-nome">{c.descricao}</span>
            {c.quantidade === null ? (
              <strong>{fmtKg(c.kg)}</strong>
            ) : (
              <>
                <strong>
                  {c.aproximado && <span title="cerca de">≈ </span>}
                  {c.quantidade}
                  <small> {textoDaContagem({ ...c, aproximado: false }).replace(/^\d+ /, '')}</small>
                </strong>
                <span className="mpcs-pecas-kg">{fmtKg(c.kg)}</span>
              </>
            )}
            {/* quanto do peso da carga é deste produto */}
            <i aria-hidden="true" style={{ width: `${total ? (c.kg / total) * 100 : 0}%` }} />
          </li>
        ))}
      </ul>
    </section>
  );
}

function UnidadeDaLinha({ item, catalogo, onTrocar }: { item: ProdutoParadaPcs; catalogo: ProdutoBase | undefined; onTrocar: () => void }) {
  if (!podeTrocarUnidade(catalogo)) return <small>{item.unidade}</small>;
  const emKg = ehKg(item.unidade);
  return (
    <span className="mpcs-unidade" role="group" aria-label="Unidade da quantidade">
      <button type="button" aria-pressed={!emKg} className={emKg ? '' : 'ativo'} onClick={() => emKg && onTrocar()}>
        {catalogo!.unidade}
      </button>
      <button type="button" aria-pressed={emKg} className={emKg ? 'ativo' : ''} onClick={() => !emKg && onTrocar()}>
        kg
      </button>
      {!emKg && <small>× {String(item.peso).replace('.', ',')} kg</small>}
    </span>
  );
}

interface Props {
  pedidoInicial?: string | null;
  onPedidoAberto?: () => void;
  /** Carga fechada: abre o Novo pedido já preenchido (lá o pedido é gravado e sai o PDF). */
  onGerarPedido?: (pedido: PedidoDaMontagem) => void;
}

export function MontagemPcsScreen({ pedidoInicial, onPedidoAberto, onGerarPedido }: Props) {
  const [dados, setDados] = useState<PanoramaPcs | null>(null);
  const [salvas, setSalvas] = useState<MontagemPcs[]>([]);
  const [erro, setErro] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [aba, setAba] = useState<'grupos' | 'sugestoes' | 'lojas'>('grupos');
  const [busca, setBusca] = useState('');
  const [aberto, setAberto] = useState<number | null>(null);
  const [editor, setEditor] = useState<{ grupo?: GrupoPcs; sugestao?: SugestaoGrupoPcs } | null>(null);
  const [verRegras, setVerRegras] = useState(false);
  const fecharRegras = useCallback(() => setVerRegras(false), []);
  const [carga, setCarga] = useState<MontagemPcs>(montagemVazia);
  // Grupos, sugestões e lojas: abertos para começar uma carga; recolhidos quando ela já tem paradas.
  const [mostrarLojas, setMostrarLojas] = useState(true);
  const temParadas = carga.paradas.length > 0;
  useEffect(() => {
    setMostrarLojas(!temParadas);
    // Só ao trocar de montagem/pedido; pôr ou tirar lojas não fecha nem abre a seção.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [carga.id, carga.pedido_id]);
  const [salvando, setSalvando] = useState(false);
  const [base, setBase] = useState<BaseEmissor | null>(null);
  const [erroBase, setErroBase] = useState<string | null>(null);
  const [comProdutos, setComProdutos] = useState<Set<string>>(() => new Set());

  // Clientes e produtos do cadastro do Emissor (os mesmos do Novo pedido).
  useEffect(() => {
    const controle = new AbortController();
    api
      .emissorBase(controle.signal)
      .then((dados) => !controle.signal.aborted && setBase(dados))
      .catch((causa) => {
        if (!controle.signal.aborted) setErroBase(causa instanceof Error ? causa.message : 'sem resposta do servidor');
      });
    return () => controle.abort();
  }, []);

  const recarregar = useCallback(async () => {
    try {
      const [panorama, lista] = await Promise.all([api.montagemPcs(), api.montagemPcsListar()]);
      setDados(panorama);
      setSalvas(lista);
      setErro(null);
    } catch (causa) {
      setErro(causa instanceof Error ? causa.message : 'Não consegui carregar a montagem.');
    }
  }, []);

  useEffect(() => {
    void recarregar();
  }, [recarregar]);

  const abrirPedido = useCallback(async (id: string) => {
    if (!id) return;
    try {
      setCarga(await api.montagemPcsPedido(id));
      setAviso(null);
      setErro(null);
    } catch (causa) {
      setErro(causa instanceof Error ? causa.message : 'Não consegui abrir o pedido.');
    }
  }, []);

  useEffect(() => {
    if (!pedidoInicial) return;
    void abrirPedido(pedidoInicial);
    onPedidoAberto?.();
  }, [pedidoInicial, abrirPedido, onPedidoAberto]);

  const grupos = dados?.grupos ?? [];
  const grupoPorId = useMemo(() => new Map(grupos.map((g) => [g.id, g])), [grupos]);
  const grupoDaLoja = useMemo(() => {
    const mapa = new Map<string, GrupoPcs>();
    for (const g of grupos) for (const l of g.lojas) mapa.set(l.chave, g);
    return mapa;
  }, [grupos]);
  const lojaPorChave = useMemo(() => new Map((dados?.lojas ?? []).map((l) => [l.chave, l])), [dados]);
  const naCarga = useMemo(() => new Set(carga.paradas.map((p) => p.chave)), [carga.paradas]);

  const alterarCarga = (mudanca: Partial<MontagemPcs>) => setCarga((atual) => ({ ...atual, ...mudanca }));
  const alterarParadas = (fn: (paradas: ParadaPcs[]) => ParadaPcs[]) =>
    setCarga((atual) => ({ ...atual, paradas: fn(atual.paradas) }));
  const alterarParada = (chave: string, fn: (parada: ParadaPcs) => ParadaPcs) =>
    alterarParadas((paradas) => paradas.map((p) => (p.chave === chave ? recalcularParada(fn(p)) : p)));

  const clientePorCodigo = useMemo(() => new Map((base?.clientes ?? []).map((c) => [c.codigo, c])), [base]);
  const clientePorNome = useMemo(() => new Map((base?.clientes ?? []).map((c) => [c.nome, c])), [base]);
  const clientesPorChave = useMemo(() => {
    const mapa = new Map<string, ClienteBase[]>();
    for (const c of base?.clientes ?? []) {
      const chave = chaveNome(c.nome);
      mapa.set(chave, [...(mapa.get(chave) ?? []), c]);
    }
    return mapa;
  }, [base]);
  // PÇS primeiro: é o que esta carga leva; os demais continuam disponíveis.
  const produtosOrdenados = useMemo(
    () =>
      [...(base?.produtos ?? [])].sort(
        (a, b) => Number(b.categoria.toUpperCase() === 'PÇS') - Number(a.categoria.toUpperCase() === 'PÇS'),
      ),
    [base],
  );
  const produtoPorRotulo = useMemo(() => {
    const mapa = new Map<string, ProdutoBase>();
    for (const p of base?.produtos ?? []) {
      mapa.set(p.rotulo, p);
      mapa.set(p.codigo, p);
    }
    return mapa;
  }, [base]);

  /** Cliente do cadastro pela loja (ver `clienteDaLoja`). */
  const clienteSugerido = (parada: ParadaPcs): string | null => {
    const doHistorico = lojaPorChave.get(parada.chave);
    const loja = {
      chave: parada.chave,
      nome: doHistorico?.nome ?? parada.nome,
      codigo: doHistorico?.codigo,
      cidade: doHistorico?.cidade ?? parada.cidade,
    };
    return clienteDaLoja(loja, base?.clientes ?? [], dados?.cliente_por_loja?.[parada.chave])?.nome ?? null;
  };
  const regras = dados?.regras ?? SEM_REGRAS;
  const clienteDa = (parada: ParadaPcs) => parada.cliente ?? clienteSugerido(parada) ?? '';

  const precoAnterior = (cliente: string, codigo: string): (PrecoAnteriorPcs & { de: 'cliente' | 'produto' }) | null => {
    const precos = dados?.precos;
    if (!precos || !codigo) return null;
    const doCliente = cliente ? precos.porCliente[chaveCliente(cliente)]?.[codigo] : undefined;
    if (doCliente) return { ...doCliente, de: 'cliente' };
    const doProduto = precos.porProduto[codigo];
    return doProduto ? { ...doProduto, de: 'produto' } : null;
  };

  /** Cadastro alterado no pop-up: relê clientes/produtos e acerta as linhas da carga. */
  const cadastroAlterado = async (entidade: 'cliente' | 'produto', depois: CadastroDoPedido) => {
    try {
      const nova = await api.emissorBase();
      setBase(nova);
      const produto = entidade === 'produto' ? nova.produtos.find((p) => p.codigo === depois.codigo) : undefined;
      if (produto) {
        alterarParadas((paradas) =>
          paradas.map((parada) =>
            recalcularParada({
              ...parada,
              produtos: (parada.produtos ?? []).map((item) => {
                if (item.codigo !== produto.codigo) return item;
                const emKg = ehKg(item.unidade);
                return {
                  ...item,
                  descricao: produto.descricao,
                  unidade: emKg ? item.unidade : produto.unidade,
                  peso: emKg || ehKg(produto.unidade) ? 1 : produto.peso,
                };
              }),
            }),
          ),
        );
      }
      setAviso(`Cadastro de ${depois.nome} atualizado.`);
    } catch {
      setErro('Cadastro salvo, mas não consegui reler a lista: recarregue a página.');
    }
  };
  const podeGerir = usePodeGerir();

  const alterarProduto = (parada: ParadaPcs, indice: number, mudanca: Partial<ProdutoParadaPcs>) =>
    alterarParada(parada.chave, (p) => ({
      ...p,
      produtos: (p.produtos ?? []).map((item, i) => (i === indice ? { ...item, ...mudanca } : item)),
    }));

  const escolherProduto = (parada: ParadaPcs, indice: number, texto: string) => {
    const achado = produtoPorRotulo.get(texto.trim());
    if (!achado) return alterarProduto(parada, indice, { codigo: '', descricao: texto });
    const anterior = precoAnterior(clienteDa(parada), achado.codigo);
    const atual = parada.produtos?.[indice] ?? produtoVazio();
    // Produto trocado: preço do último pedido do novo produto, quando há; senão fica o digitado.
    alterarParada(parada.chave, (p) => ({
      ...p,
      produtos: (p.produtos ?? []).map((item, i) => (i === indice ? trocarProdutoDaLinha(atual, achado, anterior?.preco ?? null) : item)),
    }));
  };

  const trocarUnidadeDaLinha = (parada: ParadaPcs, indice: number) =>
    alterarParada(parada.chave, (p) => ({
      ...p,
      produtos: (p.produtos ?? []).map((item, i) => (i === indice ? trocarUnidade(item, produtoPorRotulo.get(item.codigo)) : item)),
    }));

  // Arrastar a parada (pela alça da lista ou pelo bloco no caminhão): segue o ponteiro (mouse ou
  // dedo) e troca de lugar quando ele passa da metade da parada vizinha, para não ficar indo e
  // voltando entre paradas de tamanhos diferentes. Na lista o eixo é vertical; no caminhão, horizontal.
  const [arrastando, setArrastando] = useState<string | null>(null);
  const iniciarArraste = (
    evento: PointerDoReact<HTMLElement>,
    chave: string,
    { seletor, eixo }: { seletor: string; eixo: 'x' | 'y' } = { seletor: '.mpcs-paradas > li[data-chave]', eixo: 'y' },
  ) => {
    if (evento.button !== 0) return;
    evento.preventDefault();
    const alca = evento.currentTarget;
    const ponteiro = evento.pointerId;
    setArrastando(chave);
    // Perto da borda do contêiner que rola (cima/baixo na lista, esquerda/direita no caminhão) ele rola,
    // para levar a parada além do que está à vista.
    const rola = (el: HTMLElement) =>
      eixo === 'y'
        ? el.scrollHeight > el.clientHeight && /(auto|scroll)/.test(getComputedStyle(el).overflowY)
        : el.scrollWidth > el.clientWidth && /(auto|scroll)/.test(getComputedStyle(el).overflowX);
    let rolagem: HTMLElement | null = alca.parentElement;
    while (rolagem && !rola(rolagem)) rolagem = rolagem.parentElement;
    const seguir = (ev: PointerEvent) => {
      if (ev.pointerId !== ponteiro) return;
      if (eixo === 'y') {
        const caixaTela = rolagem?.getBoundingClientRect() ?? { top: 0, bottom: window.innerHeight };
        const passo = passoDeRolagem(ev.clientY, caixaTela.top, caixaTela.bottom);
        if (passo) {
          if (rolagem) rolagem.scrollBy(0, passo);
          else window.scrollBy(0, passo);
        }
      } else if (rolagem) {
        const caixaTela = rolagem.getBoundingClientRect();
        const passo = passoDeRolagem(ev.clientX, caixaTela.left, caixaTela.right);
        if (passo) rolagem.scrollBy(passo, 0);
      }
      const meios = [...document.querySelectorAll<HTMLElement>(seletor)]
        .filter((el) => el.dataset.chave !== chave)
        .map((el) => {
          const caixa = el.getBoundingClientRect();
          return eixo === 'y' ? caixa.top + caixa.height / 2 : caixa.left + caixa.width / 2;
        });
      const posicao = posicaoPeloPonteiro(meios, eixo === 'y' ? ev.clientY : ev.clientX);
      alterarParadas((paradas) => moverParaPosicao(paradas, chave, posicao));
    };
    // Ouve a janela, não o elemento: ao trocar de lugar o React tira o elemento do DOM por um
    // instante e a captura do ponteiro se perde, e com ela os movimentos e o soltar seguintes.
    const soltar = (ev: PointerEvent) => {
      if (ev.pointerId !== ponteiro) return;
      // Onde o ponteiro foi solto vale, mesmo que o último movimento não tenha chegado a tempo.
      if (ev.type === 'pointerup') seguir(ev);
      window.removeEventListener('pointermove', seguir);
      window.removeEventListener('pointerup', soltar);
      window.removeEventListener('pointercancel', soltar);
      setArrastando(null);
    };
    window.addEventListener('pointermove', seguir);
    window.addEventListener('pointerup', soltar);
    window.addEventListener('pointercancel', soltar);
  };

  const abrirProdutos = (chave: string) =>
    setComProdutos((atual) => {
      const nova = new Set(atual);
      if (nova.has(chave)) nova.delete(chave);
      else nova.add(chave);
      return nova;
    });

  const adicionarLojas = (lojas: LojaPcs[]) =>
    alterarParadas((paradas) => [
      ...paradas,
      ...lojas
        .filter((l) => !paradas.some((p) => p.chave === l.chave))
        .map((l) => lojaParaParada(l, grupoDaLoja.get(l.chave)?.id ?? null)),
    ]);

  const mover = (indice: number, passo: number) =>
    alterarParadas((paradas) => {
      const destino = indice + passo;
      if (destino < 0 || destino >= paradas.length) return paradas;
      const nova = [...paradas];
      [nova[indice], nova[destino]] = [nova[destino], nova[indice]];
      return nova;
    });

  // Mover pelo teclado tira o elemento do lugar no DOM e o navegador perde o foco: devolve depois.
  const focoPendente = useRef<string | null>(null);
  useEffect(() => {
    if (!focoPendente.current) return;
    const alvo = document.querySelector<HTMLElement>(focoPendente.current);
    alvo?.focus();
    // Bloco movido pelo teclado ja pode ter foco: focus() nao rola, entao garante que fique visivel.
    alvo?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    focoPendente.current = null;
  }, [carga.paradas]);
  const moverComFoco = (indice: number, passo: number, seletorDoFoco: string) => {
    focoPendente.current = seletorDoFoco;
    mover(indice, passo);
  };

  const ordenarPeloHistorico = () =>
    alterarParadas((paradas) =>
      [...paradas].sort((a, b) => {
        const pa = lojaPorChave.get(a.chave)?.posicao_media;
        const pb = lojaPorChave.get(b.chave)?.posicao_media;
        if (pa == null && pb == null) return 0;
        if (pa == null) return 1;
        if (pb == null) return -1;
        return pa - pb;
      }),
    );

  // Ordem por distância: sai da cidade da unidade da rota e vai de vizinha mais próxima em vizinha.
  const [avisoOrdem, setAvisoOrdem] = useState<{ paradas: ParadaPcs[]; texto: string } | null>(null);
  const unidadeDaRota = (dados?.unidades ?? []).find(
    (u) => String(u.sigla ?? '').trim().toUpperCase() === String(carga.rota ?? '').trim().toUpperCase(),
  );
  const rotuloSaida = unidadeDaRota?.cidade && unidadeDaRota.uf ? `${unidadeDaRota.sigla} – ${unidadeDaRota.cidade}/${unidadeDaRota.uf}` : null;
  // A lista de cidades carrega no clique; a ordem é calculada com a carga de depois do carregamento.
  const cargaAtual = useRef(carga);
  cargaAtual.current = carga;
  const ordenarPorCidade = async () => {
    let modulos;
    try {
      modulos = await Promise.all([import('../montagem/municipios'), import('../montagem/coordenadas'), import('../montagem/ordemPorCidade')]);
    } catch {
      setAvisoOrdem({ paradas: cargaAtual.current.paradas, texto: 'Não foi possível carregar a lista de cidades. Recarregue a página e tente de novo.' });
      return;
    }
    const [{ MUNICIPIOS }, { criarBuscaCoordenada }, { ordemDaCarga }] = modulos;
    const base = cargaAtual.current;
    const r = ordemDaCarga(base, dados?.unidades ?? [], criarBuscaCoordenada(MUNICIPIOS), (p) => lojaPorChave.get(p.chave)?.posicao_media ?? null, ehEscritorio);
    if (r.paradas) {
      const paradas = r.paradas;
      setCarga((atual) => (atual.paradas === base.paradas ? { ...atual, paradas } : atual));
      setAvisoOrdem(r.aviso ? { paradas, texto: r.aviso } : null);
    } else {
      setAvisoOrdem(r.aviso ? { paradas: base.paradas, texto: r.aviso } : null);
    }
  };

  /** Média faturada para o CD da rede, repartida entre as lojas do grupo que estão sem peso. */
  const rateios = useMemo(() => {
    if (!dados) return [];
    const lista: { grupo: GrupoPcs; fat: FaturadoComoPcs; chaves: string[] }[] = [];
    for (const grupo of grupos) {
      const fat = faturadoDoGrupo(grupo, dados.faturados);
      if (!fat?.peso_medio_kg) continue;
      const chaves = carga.paradas.filter((p) => p.kg == null && grupo.lojas.some((l) => l.chave === p.chave)).map((p) => p.chave);
      if (chaves.length) lista.push({ grupo, fat, chaves });
    }
    return lista;
  }, [dados, grupos, carga.paradas]);

  const ratear = (fat: FaturadoComoPcs, chaves: string[]) => {
    const parte = Math.round((fat.peso_medio_kg ?? 0) / chaves.length);
    alterarParadas((paradas) =>
      paradas.map((p) => (chaves.includes(p.chave) ? { ...p, kg: parte, origem_kg: 'rateio', rateio_de: fat.nome } : p)),
    );
  };

  const total = carga.paradas.reduce((soma, p) => soma + (p.kg ?? 0), 0);
  const semPeso = carga.paradas.filter((p) => p.kg == null).length;
  const limite = dados?.limite_bitruck_kg ?? 18000;
  const veiculo = total <= limite ? 'Bitruck' : 'Carreta';
  const capacidade = veiculo === 'Bitruck' ? limite : carga.capacidade_kg;
  const escala = Math.max(capacidade ?? total, total, 1);
  const ocupacao = capacidade ? Math.round((total / capacidade) * 100) : null;

  // Vale para qualquer forma de lançar (loja a loja, várias lojas, costume ou montagem salva).
  useEffect(() => {
    if (!base) return;
    const { paradas, trocas } = aplicarSemFralda(carga.paradas, base.produtos, (p) => exigeSemFralda(regras, p.nome, clienteDa(p)));
    if (!trocas.length) return;
    alterarCarga({ paradas });
    setAviso(`Só aceita ponta de agulha sem fralda, troquei: ${trocas.join('; ')}. Confira o preço.`);
  }, [carga.paradas, base, dados]);

  // "Completar 16.000 kg": guarda o antes para desfazer, enquanto nada mais mudar
  const [ajuste, setAjuste] = useState<{ antes: ParadaPcs[]; depois: ParadaPcs[] } | null>(null);
  const [metaDigitada, setMetaDigitada] = useState(String(META_KG));
  // vazio volta para a base
  const meta = Number(metaDigitada) || META_KG;
  const faltaParaMeta = total > 0 && total < meta ? meta - total : 0;
  const completar = () => {
    // o cliente sugerido também vale para a lista dos que não mudam
    if (!faltaParaMeta) return;
    const { paradas, acrescentado } = completarPeso(carga.paradas, (p) => quantidadeFixa(regras, p.nome, p.cliente, clienteDa(p)), meta);
    if (!acrescentado) {
      setAviso('Nada para ajustar: só há quantidades que não podem mudar, ou nenhum produto foi posto.');
      return;
    }
    setAjuste({ antes: carga.paradas, depois: paradas });
    alterarCarga({ paradas });
    setAviso(`Ajuste feito: mais ${fmtKg(acrescentado)}, distribuídos na proporção. Confira as quantidades antes de gerar o pedido.`);
  };
  const desfazerAjuste = () => {
    if (!ajuste) return;
    alterarCarga({ paradas: ajuste.antes });
    setAjuste(null);
    setAviso('Ajuste desfeito.');
  };

  const valorTotal = carga.paradas.reduce((soma, p) => soma + valorDosProdutos(p.produtos ?? []), 0);
  const comItens = carga.paradas.filter((p) => (p.produtos ?? []).length).length;
  const curtos = nomesCurtos(carga.paradas.map((p) => p.nome));
  // Faixas do medidor: folga, quase cheio (≥ 90%) e acima da capacidade.
  const nivelOcupacao = ocupacao == null ? 'sem-capacidade' : ocupacao > 100 ? 'excesso' : ocupacao >= 90 ? 'cheio' : 'folga';

  /** Grava a montagem (cliente sugerido entra como escolhido); devolve a salva ou null. */
  const gravarMontagem = async (lista: ParadaPcs[] = carga.paradas): Promise<MontagemPcs | null> => {
    if (!lista.length) {
      setErro('Coloque ao menos uma loja na carga antes de salvar.');
      return null;
    }
    setSalvando(true);
    try {
      const titulo = carga.titulo.trim() || `Montagem ${carga.rota ?? 'PÇS'} ${dataBr(carga.data_embarque)}`;
      const paradas = lista.map((p) => ({ ...p, cliente: clienteDa(p) || null }));
      const salva = await api.montagemPcsSalvar({ ...carga, titulo, paradas });
      setCarga(salva);
      setErro(null);
      setSalvas(await api.montagemPcsListar());
      return salva;
    } catch (causa) {
      setErro(causa instanceof Error ? causa.message : 'Não consegui salvar.');
      return null;
    } finally {
      setSalvando(false);
    }
  };

  const salvar = async (evento?: FormEvent) => {
    evento?.preventDefault();
    const salva = await gravarMontagem();
    if (salva) setAviso(`Montagem "${salva.titulo}" salva.`);
  };

  /** O que falta para virar pedido (as mesmas regras que o Novo pedido confere ao gerar). */
  /** O que falta numa parada para virar pedido; vazio = pronta. */
  const pendenciasDaParada = (p: ParadaPcs): string[] => {
    const lista: string[] = [];
    const cliente = clienteDa(p);
    if (!cliente) lista.push('escolha o cliente do cadastro');
    else if (base && !clientePorNome.has(cliente)) lista.push(`cliente "${cliente}" não está no cadastro`);
    if (ehEscritorio(p.nome) || ehEscritorio(cliente)) {
      if (!(Number(p.kg) > 0)) lista.push('digite o peso do escritório');
      return lista;
    }
    const produtos = p.produtos ?? [];
    if (!produtos.length) lista.push('ponha os produtos');
    if (produtos.some((item) => !item.codigo)) lista.push('escolha o produto em todas as linhas');
    if (produtos.some((item) => !(item.qtd >= 1))) lista.push('quantidade mínima 1');
    if (exigeSemFralda(regras, p.nome, cliente) && produtos.some((item) => agulhaDeVaca(item, base?.produtos ?? []))) {
      lista.push('só aceita ponta de agulha sem fralda: troque a de vaca');
    }
    const regra = regraDeSeparacao(regras, p.nome, cliente);
    for (const lugar of [regra?.fatQuartos, regra?.fatAgulha]) {
      if (lugar && base && !clientePorNome.has(lugar)) lista.push(`regra manda faturar em "${lugar}", que não está no cadastro`);
    }
    return lista;
  };

  /** Produto sem preço não impede o pedido, mas o operador precisa ver antes de gerar. */
  const semPrecoNaParada = (p: ParadaPcs) => (p.produtos ?? []).some((item) => item.codigo && !(item.preco > 0));

  const pendenciasDoPedido = (): string[] =>
    carga.paradas.flatMap((p, i) => pendenciasDaParada(p).map((texto) => `${i + 1}ª ${p.nome}: ${texto}`));
  const paradasComFalta = carga.paradas.filter((p) => pendenciasDaParada(p).length).length;
  const mostrarPendencia = () => {
    const indice = carga.paradas.findIndex((p) => pendenciasDaParada(p).length);
    document.querySelectorAll('.mpcs-paradas > li')[indice]?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  };

  /** Cliente de faturamento sugerido para a loja: última operação 3 dela ou a nota do CD da rede. */
  const faturamentoSugerido = (parada: ParadaPcs): { cliente: string; motivo: string } | null => {
    const remessa = clienteDa(parada);
    const anterior = remessa ? dados?.faturamento_anterior?.[chaveCliente(remessa)] : undefined;
    if (anterior) {
      const codigo = codigoNoNome(anterior.cliente);
      const doCadastro = clientePorNome.get(anterior.cliente) ?? (codigo ? clientePorCodigo.get(codigo) : undefined);
      if (doCadastro) return { cliente: doCadastro.nome, motivo: `pedido ${anterior.numero}` };
    }
    for (const fat of dados?.faturados ?? []) {
      if (!fat.codigo || !fat.lojas.includes(parada.chave)) continue;
      const doCadastro = clientePorCodigo.get(fat.codigo);
      if (doCadastro) return { cliente: doCadastro.nome, motivo: `notas faturadas para ${fat.nome}` };
    }
    return null;
  };

  const [operacoes, setOperacoes] = useState(false);

  const gerarPedido = () => {
    if (!onGerarPedido) return;
    if (!base) return setErro('O cadastro de clientes e produtos ainda não carregou.');
    const pendencias = pendenciasDoPedido();
    if (pendencias.length) {
      setAviso(null);
      return setErro(`Antes de gerar o pedido: ${pendencias.join('; ')}.`);
    }
    setErro(null);
    // só há lojas com regra de faturamento (ou escritórios): não há o que perguntar
    if (!paradasSemRegra().length) return void concluirPedido(new Map());
    setOperacoes(true);
  };

  const regraDaParada = (p: ParadaPcs) => regraDeSeparacao(regras, p.nome, clienteDa(p));
  /** Lojas em que o faturamento ainda é escolhido na pergunta das operações. */
  const paradasSemRegra = () => carga.paradas.filter((p) => !ehEscritorio(p.nome) && !ehEscritorio(clienteDa(p)) && !regraDaParada(p));

  /** Depois da pergunta das operações: grava o faturamento escolhido e abre o Novo pedido. */
  const concluirPedido = async (faturamentoPorChave: Map<string, string>) => {
    if (!onGerarPedido) return;
    const paradas = carga.paradas.map((p) => {
      const regra = regraDaParada(p);
      // com regra, o faturamento sai dela; fica gravado o de dianteiro e traseiro
      return { ...p, faturamento: regra ? regra.fatQuartos || null : (faturamentoPorChave.get(p.chave) ?? null) };
    });
    const salva = await gravarMontagem(paradas);
    if (!salva) return;
    setOperacoes(false);
    // Número relido na hora: outro pedido PÇS pode ter entrado desde que a tela abriu.
    let numero: string | null;
    try {
      numero = (await api.montagemPcsProximoNumero()).numero;
    } catch {
      numero = dados?.proximo_numero_pcs ?? null;
    }
    onGerarPedido({
      titulo: salva.titulo,
      numero,
      rota: salva.rota,
      data_embarque: salva.data_embarque,
      data_entrega: salva.data_entrega,
      // Como nos pedidos emitidos: operação 9 fatura na própria loja (sem destino); operação 3
      // fatura no cliente escolhido e a loja vai como destino (remessa).
      entregas: salva.paradas.flatMap((p) => {
        const cliente = p.cliente ?? '';
        if (ehEscritorio(p.nome) || ehEscritorio(cliente)) {
          return [{ cliente, destino: '', operacao: 9 as const, peso_manual: p.kg, produtos: [] }];
        }
        const produtos = (p.produtos ?? []).map((item) => ({
          codigo: item.codigo,
          descricao: item.descricao,
          qtd: item.qtd,
          unidade: item.unidade,
          peso: item.peso,
          preco: item.preco,
          // Vazio: o Novo pedido usa o prazo do cadastro do cliente.
          prazo: '',
        }));
        const regra = regraDeSeparacao(regras, p.nome, cliente);
        if (regra) return dividirFaturamento(produtos, cliente, regra, (item) => ehPontaDeAgulha(item, base?.produtos ?? []));
        const op3 = Boolean(p.faturamento);
        return [{ cliente: op3 ? p.faturamento! : cliente, destino: op3 ? cliente : '', operacao: op3 ? (3 as const) : (9 as const), produtos }];
      }),
    });
  };

  const apagar = async () => {
    if (!carga.id || !window.confirm(`Apagar a montagem "${carga.titulo}"?`)) return;
    try {
      await api.montagemPcsApagar(carga.id);
      setCarga(montagemVazia());
      setAviso('Montagem apagada.');
      setSalvas(await api.montagemPcsListar());
    } catch (causa) {
      setErro(causa instanceof Error ? causa.message : 'Não consegui apagar.');
    }
  };

  const descartar = async (sugestao: SugestaoGrupoPcs) => {
    try {
      await api.montagemPcsDescartar(sugestao.marca);
      await recarregar();
    } catch (causa) {
      setErro(causa instanceof Error ? causa.message : 'Não consegui descartar a sugestão.');
    }
  };

  const termo = busca.trim().toLowerCase();
  // Código do cliente da loja: o da entrega ou, se o nome só bate com um cliente do cadastro, o dele.
  const codigoDaLoja = (l: LojaPcs) => {
    if (l.codigo) return l.codigo;
    const mesmos = clientesPorChave.get(l.chave) ?? [];
    return mesmos.length === 1 ? mesmos[0].codigo : null;
  };
  const lojasFiltradas = filtrarLojas(dados?.lojas ?? [], busca, codigoDaLoja);
  const semPcsNoCadastro = useMemo(() => lojasDoCadastro(base?.clientes ?? [], dados?.lojas ?? [], '').length, [base, dados]);
  // Cliente do cadastro que ainda não recebeu PÇS: só aparece na busca, já com o cliente escolhido.
  const doCadastro = useMemo(
    () => lojasDoCadastro(base?.clientes ?? [], dados?.lojas ?? [], busca),
    [base, dados, busca],
  );
  const adicionarDoCadastro = (loja: LojaPcs, cliente: string) =>
    alterarParadas((paradas) =>
      paradas.some((p) => p.chave === loja.chave) ? paradas : [...paradas, { ...lojaParaParada(loja, null), cliente }],
    );

  return (
    <div className="mpcs-tela">
      <section className="panel mpcs-topo">
        <h2 className="visually-hidden">Carne com osso</h2>
        <div className="mpcs-topo-linha">
          <label>
            <span>Abrir pedido PÇS</span>
            <select value="" onChange={(e) => void abrirPedido(e.target.value)}>
              <option value="">Escolha o pedido…</option>
              {(dados?.pedidos ?? []).map((p) => (
                <option key={p.id} value={p.id}>
                  {p.numero} · {p.rota} · embarque {dataBr(p.embarque)}
                </option>
              ))}
            </select>
          </label>
          <label>
            <span>Montagens salvas</span>
            <select
              value={carga.id ?? ''}
              onChange={(e) => {
                const escolhida = salvas.find((m) => m.id === Number(e.target.value));
                if (escolhida) setCarga(escolhida);
              }}
            >
              <option value="">{salvas.length ? 'Abrir montagem…' : 'Nenhuma salva'}</option>
              {salvas.map((m) => (
                <option key={m.id} value={m.id ?? ''}>
                  {m.titulo}
                </option>
              ))}
            </select>
          </label>
          <button type="button" className="btn ghost" onClick={() => setCarga(montagemVazia())}>
            <Plus size={15} aria-hidden="true" /> Nova montagem
          </button>
          <button type="button" className="btn ghost mpcs-regras-abrir" disabled={!dados} onClick={() => setVerRegras(true)}>
            <ListChecks size={15} aria-hidden="true" /> Regras de clientes <span className="cad-conta">{regras.length}</span>
          </button>
        </div>
        {erro && <p className="alert">{erro}</p>}
        {aviso && <p className="cad-aviso">{aviso}</p>}
      </section>

      {!dados ? (
        !erro && <p className="panel-sub">Carregando histórico PÇS…</p>
      ) : (
        <div className="mpcs-grid">
          <form className="panel mpcs-carga" onSubmit={salvar}>
            <Etapa numero={1} titulo="Carga" />
            <div className="mpcs-campos">
              <label className="cad-campo largo">
                <span>Título</span>
                <input value={carga.titulo} maxLength={120} placeholder="ex.: TCM Mossoró semana 50" onChange={(e) => alterarCarga({ titulo: e.target.value })} />
              </label>
              <label className="cad-campo">
                <span>Rota</span>
                <input list="mpcs-rotas" value={carga.rota ?? ''} maxLength={10} onChange={(e) => alterarCarga({ rota: e.target.value.toUpperCase() || null })} />
                <datalist id="mpcs-rotas">
                  {dados.rotas.map((r) => (
                    <option key={r.rota} value={r.rota}>{`${r.pedidos} pedidos`}</option>
                  ))}
                </datalist>
              </label>
              <label className="cad-campo">
                <span>Embarque</span>
                <input type="date" value={carga.data_embarque ?? ''} onChange={(e) => alterarCarga({ data_embarque: e.target.value || null })} />
              </label>
              <label className="cad-campo">
                <span>Entrega</span>
                <input type="date" value={carga.data_entrega ?? ''} onChange={(e) => alterarCarga({ data_entrega: e.target.value || null })} />
              </label>
              {veiculo === 'Carreta' && (
                <label className="cad-campo">
                  <span>Capacidade da carreta (kg)</span>
                  <input
                    type="number"
                    min={0}
                    step="any"
                    value={carga.capacidade_kg ?? ''}
                    placeholder="opcional"
                    onChange={(e) => alterarCarga({ capacidade_kg: e.target.value === '' ? null : Number(e.target.value) })}
                  />
                </label>
              )}
            </div>

            <div className={`mpcs-ocupacao ${nivelOcupacao}`}>
              <div className="mpcs-ocupacao-veiculo">
                <Truck size={20} aria-hidden="true" />
                <div>
                  <strong>{veiculo}</strong>
                  <span>{capacidade ? `até ${fmtKg(capacidade)}` : 'informe a capacidade da carreta'}</span>
                </div>
              </div>
              <div className="mpcs-ocupacao-peso">
                <strong>{fmtKg(total)}</strong>
                <span>
                  {ocupacao != null ? `${ocupacao}% da capacidade` : `${carga.paradas.length} parada(s)`}
                  {semPeso ? ` · ${semPeso} parada(s) sem peso` : ''}
                </span>
                {ocupacao != null && (
                  <span
                    className="mpcs-medidor"
                    role="meter"
                    aria-label="Ocupação do veículo"
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-valuenow={Math.min(ocupacao, 100)}
                  >
                    <span style={{ width: `${Math.min(ocupacao, 100)}%` }} />
                  </span>
                )}
              </div>
              {carga.pedido_id && (
                <div className="mpcs-ocupacao-faturado">
                  <strong>{carga.kg_faturado != null ? fmtKg(carga.kg_faturado) : 'sem faturamento'}</strong>
                  <span>faturado no pedido{carga.placa ? ` · placa ${carga.placa}` : ''}</span>
                </div>
              )}
            </div>

            <div className={`mpcs-veiculo${arrastando ? ' mpcs-veiculo-arrastando' : ''}`}>
              <div className="mpcs-caminhao">
                <div className="mpcs-bau" role="list" aria-label={`${veiculo} com ${carga.paradas.length} paradas, ${fmtKg(total)}`}>
                  <span className="mpcs-portas" aria-hidden="true" />
                  {carga.paradas.length === 0 && <span className="mpcs-bau-vazio">Ponha grupos ou lojas na carga</span>}
                  {carga.paradas.map((parada, indice) => {
                    const grupo = parada.grupo_id != null ? grupoPorId.get(parada.grupo_id) : grupoDaLoja.get(parada.chave);
                    const cidade = [parada.cidade, parada.uf].map((s) => s?.trim()).filter(Boolean).join('/');
                    const peso = parada.kg != null ? fmtKg(parada.kg) : 'sem peso';
                    const classes = ['mpcs-bloco', parada.kg == null && 'sem-peso', arrastando === parada.chave && 'arrastando'].filter(Boolean).join(' ');
                    return (
                      <div key={parada.chave} role="listitem" className={`mpcs-bloco-item${parada.kg == null ? ' sem-peso' : ''}`} style={{ flexGrow: parada.kg ? parada.kg / escala : 0 }}>
                        <button
                          type="button"
                          data-chave={parada.chave}
                          className={classes}
                          style={{ ['--cor' as string]: corDoGrupo(grupo) }}
                          title={`${indice + 1}ª entrega · ${parada.nome} · ${peso}\nArraste para mudar a ordem`}
                          aria-label={`${indice + 1}ª entrega: ${parada.nome}, ${peso}. Arraste ou use as setas para os lados para mudar a ordem.`}
                          onPointerDown={(e) => iniciarArraste(e, parada.chave, { seletor: '.mpcs-bau .mpcs-bloco[data-chave]', eixo: 'x' })}
                          onKeyDown={(e) => {
                            if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
                              e.preventDefault();
                              moverComFoco(indice, e.key === 'ArrowLeft' ? -1 : 1, `.mpcs-bau .mpcs-bloco[data-chave="${CSS.escape(parada.chave)}"]`);
                            }
                          }}
                        >
                          <b>{indice + 1}</b>
                          <span className="mpcs-bloco-nome">{curtos[indice]}</span>
                          {cidade && <small className="mpcs-bloco-cidade">{cidade}</small>}
                          {parada.kg != null && <i>{fmtKg(parada.kg)}</i>}
                        </button>
                      </div>
                    );
                  })}
                  {capacidade != null && total < capacidade && carga.paradas.length > 0 && (
                    <div className="mpcs-livre" style={{ flexGrow: (capacidade - total) / escala }}>
                      livre {fmtKg(capacidade - total)}
                    </div>
                  )}
                </div>
                <div className="mpcs-cabine" aria-hidden="true">
                  <span className="mpcs-janela" />
                  <span className="mpcs-farol" />
                </div>
                <span className="mpcs-chassi" aria-hidden="true" />
                <span className="mpcs-rodas" aria-hidden="true">
                  <i />
                  <i />
                  <i />
                  <i />
                </span>
              </div>
              {capacidade != null && total > capacidade && <p className="mpcs-excesso">Passou {fmtKg(total - capacidade)} da capacidade.</p>}
              <p className="mpcs-legenda">
                <span>← Portas: 1ª entrega, carrega por último</span>
                <span>Cabine: última entrega, carrega primeiro →</span>
              </p>
            </div>

            <PecasNoCarro contagens={pecasNoCarro(carga.paradas, (codigo) => produtoPorRotulo.get(codigo))} />

            {rateios.map(({ grupo, fat, chaves }) => (
              <p key={grupo.id} className="mpcs-dica">
                <Layers size={14} aria-hidden="true" />
                <span>
                  {grupo.nome}: {chaves.length} loja(s) sem peso. Histórico faturado como {fat.nome}: média{' '}
                  {fmtKg(fat.peso_medio_kg)}.
                </span>
                <button type="button" className="btn ghost small" onClick={() => ratear(fat, chaves)}>
                  Ratear média
                </button>
              </p>
            ))}
            {(carga.faturado_sem_loja ?? []).map((item) => (
              <p key={item.nome} className="mpcs-dica">
                Faturado no pedido para {item.nome}: {fmtKg(item.kg)} sem loja correspondente na carga.
              </p>
            ))}

            <Etapa numero={2} titulo="Pôr lojas na carga">
              <button type="button" className="btn ghost small" aria-expanded={mostrarLojas} aria-controls="mpcs-por-lojas" onClick={() => setMostrarLojas((v) => !v)}>
                {mostrarLojas ? 'Esconder grupos e lojas' : 'Mostrar grupos, sugestões e lojas'}
              </button>
            </Etapa>            <section className="mpcs-por-lojas" id="mpcs-por-lojas" hidden={!mostrarLojas}>
            <div className="cad-abas" role="tablist" aria-label="Clientes">
              {(
                [
                  ['grupos', 'Grupos', grupos.length],
                  ['sugestoes', 'Sugestões', dados.sugestoes.length],
                  ['lojas', 'Lojas e clientes', dados.lojas.length + semPcsNoCadastro],
                ] as const
              ).map(([id, rotulo, conta]) => (
                <button key={id} type="button" role="tab" aria-selected={aba === id} className={aba === id ? 'active' : ''} onClick={() => setAba(id)}>
                  {rotulo}
                  <span className="cad-conta">{conta}</span>
                </button>
              ))}
            </div>

            {aba === 'grupos' && (
              <div className="mpcs-lista grupos">
                <button type="button" className="btn ghost small" onClick={() => setEditor({})}>
                  <Plus size={14} aria-hidden="true" /> Novo grupo
                </button>
                {!grupos.length && (
                  <p className="mpcs-vazio">
                    Nenhum grupo confirmado ainda. Veja a aba <strong>Sugestões</strong>: o sistema achou redes que se repetem
                    no histórico.
                  </p>
                )}
                {grupos.map((grupo) => {
                  const fat = faturadoDoGrupo(grupo, dados.faturados);
                  const pesoLojas = grupo.lojas.reduce((s, l) => s + (l.peso_medio_kg ?? 0), 0);
                  const fora = grupo.lojas.filter((l) => !naCarga.has(l.chave));
                  return (
                    <article key={grupo.id} className="mpcs-grupo" style={{ ['--cor' as string]: corDoGrupo(grupo) }}>
                      <header>
                        <button type="button" className="mpcs-grupo-nome" onClick={() => setAberto(aberto === grupo.id ? null : grupo.id)} aria-expanded={aberto === grupo.id}>
                          <span className="mpcs-cor" aria-hidden="true" />
                          <strong>{grupo.nome}</strong>
                          <span>{grupo.lojas.length} lojas</span>
                        </button>
                        <div>
                          <button type="button" className="btn ghost small" onClick={() => setEditor({ grupo })} aria-label={`Editar ${grupo.nome}`}>
                            <Pencil size={13} aria-hidden="true" />
                          </button>
                          <button type="button" className="btn ghost small" disabled={!fora.length} onClick={() => adicionarLojas(fora)}>
                            <Plus size={13} aria-hidden="true" /> Carga
                          </button>
                        </div>
                      </header>
                      <p className="mpcs-info">
                        {fat
                          ? `Faturado como ${fat.nome}: média ${fmtKg(fat.peso_medio_kg)} em ${fat.cargas} ${fat.cargas === 1 ? 'carga' : 'cargas'}`
                          : pesoLojas
                            ? `Soma das médias por loja: ${fmtKg(pesoLojas)}`
                            : 'Sem peso nas notas do histórico'}
                      </p>
                      {aberto === grupo.id && (
                        <ul>
                          {grupo.lojas.map((loja) => (
                            <li key={loja.chave}>
                              <div>
                                <strong>{loja.nome}</strong>
                                <span>
                                  {[loja.cidade, loja.uf].filter(Boolean).join('/') || 'cidade não informada'} · {loja.vezes}× ·{' '}
                                  {loja.peso_medio_kg != null ? `média ${fmtKg(loja.peso_medio_kg)}` : 'sem nota própria'}
                                </span>
                              </div>
                              <button type="button" className="btn ghost small" disabled={naCarga.has(loja.chave)} onClick={() => adicionarLojas([loja])} aria-label={`Pôr ${loja.nome} na carga`}>
                                <Plus size={13} aria-hidden="true" />
                              </button>
                            </li>
                          ))}
                        </ul>
                      )}
                    </article>
                  );
                })}
              </div>
            )}

            {aba === 'sugestoes' && (
              <div className="mpcs-lista">
                {!dados.sugestoes.length && <p className="mpcs-vazio">Sem sugestões pendentes.</p>}
                {dados.sugestoes.map((sugestao) => (
                  <article key={sugestao.marca} className="mpcs-sugestao">
                    <header>
                      <div>
                        <span className="cad-selo">
                          <Sparkles size={11} aria-hidden="true" /> {sugestao.tipo === 'marca' ? 'mesma rede' : 'mesmo faturamento'}
                        </span>
                        <strong>{sugestao.nome}</strong>
                      </div>
                      <div>
                        <button type="button" className="btn ghost small" onClick={() => void descartar(sugestao)}>
                          Descartar
                        </button>
                        <button type="button" className="btn small" onClick={() => setEditor({ sugestao })}>
                          Criar grupo
                        </button>
                      </div>
                    </header>
                    <p className="mpcs-info">{sugestao.motivo}</p>
                    <p className="mpcs-chips">{sugestao.lojas.map((l) => l.nome).join(' · ')}</p>
                  </article>
                ))}
              </div>
            )}

            {aba === 'lojas' && (
              <div className="mpcs-lista">
                <label className="mpcs-busca">
                  <Search size={14} aria-hidden="true" />
                  <input value={busca} onChange={(e) => setBusca(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && e.preventDefault()} placeholder="Loja, cidade ou código do cliente" aria-label="Buscar loja ou cliente" />
                </label>
                <ul className="mpcs-lojas">
                  {lojasFiltradas.map((loja) => {
                    const grupo = grupoDaLoja.get(loja.chave);
                    const codigo = codigoDaLoja(loja);
                    return (
                      <li key={loja.chave}>
                        <span className="mpcs-cor" style={{ background: corDoGrupo(grupo) }} aria-hidden="true" />
                        <div>
                          <strong>
                            {loja.nome}
                            {codigo ? ` (${codigo})` : ''}
                          </strong>
                          <span>
                            {[loja.cidade, loja.uf].filter(Boolean).join('/') || 'cidade não informada'} · {loja.vezes}× ·{' '}
                            {rotasTexto(loja.rotas)}
                            {grupo ? ` · ${grupo.nome}` : ''}
                          </span>
                        </div>
                        <span className="mpcs-kg">{loja.peso_medio_kg != null ? fmtKg(loja.peso_medio_kg) : '—'}</span>
                        <button type="button" className="btn ghost small" disabled={naCarga.has(loja.chave)} onClick={() => adicionarLojas([loja])} aria-label={`Pôr ${loja.nome} na carga`}>
                          <Plus size={13} aria-hidden="true" />
                        </button>
                      </li>
                    );
                  })}
                </ul>
                {doCadastro.length > 0 && (
                  <>
                    <p className="mpcs-info">Outros clientes do cadastro, ainda sem PÇS ({doCadastro.length})</p>
                    <ul className="mpcs-lojas">
                      {doCadastro.map(({ loja, cliente }) => (
                        <li key={loja.chave}>
                          <span className="mpcs-cor" style={{ background: corDoGrupo(undefined) }} aria-hidden="true" />
                          <div>
                            <strong>{cliente}</strong>
                            <span>{[loja.cidade, loja.uf].filter(Boolean).join('/') || 'cidade não informada'} · nunca recebeu PÇS</span>
                          </div>
                          <span className="mpcs-kg">—</span>
                          <button type="button" className="btn ghost small" disabled={naCarga.has(loja.chave)} onClick={() => adicionarDoCadastro(loja, cliente)} aria-label={`Pôr ${loja.nome} na carga`}>
                            <Plus size={13} aria-hidden="true" />
                          </button>
                        </li>
                      ))}
                    </ul>
                  </>
                )}
                {termo && !lojasFiltradas.length && !doCadastro.length && (
                  <p className="mpcs-vazio">Nenhuma loja nem cliente do cadastro com esse nome, cidade ou código.</p>
                )}
              </div>
            )}
          </section>

            <ProdutosDaCarga
              paradas={carga.paradas}
              produtoPorRotulo={produtoPorRotulo}
              disponivel={Boolean(base)}
              clienteDa={clienteDa}
              regras={regras}
              precoAnterior={precoAnterior}
              costume={dados?.costume ?? {}}
              chaveClienteDaLoja={(chave) => {
                const parada = carga.paradas.find((p) => p.chave === chave);
                const nome = parada ? clienteDa(parada) : clienteSugerido({ chave, nome: lojaPorChave.get(chave)?.nome ?? chave } as ParadaPcs);
                // sem cliente achado no cadastro, o código da própria loja ainda acha o histórico
                const codigo = lojaPorChave.get(chave)?.codigo;
                return [nome ? chaveCliente(nome) || null : null, codigo && !/^0+$/.test(codigo) ? codigo : null];
              }}
              lojasDoGrupo={(id) => grupos.find((g) => g.id === id)?.lojas.map((l) => l.chave) ?? []}
              atualizar={(fn) => alterarParadas((paradas) => fn(paradas).map(recalcularParada))}
              onCadastroProduto={(depois) => void cadastroAlterado('produto', depois)}
            />

            <Etapa numero={4} titulo="Ordem de entrega">
              {carga.paradas.length > 0 && (
                <>
              <button type="button" className="btn ghost small" disabled={carga.paradas.length < 2} onClick={ordenarPeloHistorico}>
                Ordenar pelo histórico
              </button>
              <button type="button" className="btn ghost small" disabled={carga.paradas.length < 2} onClick={() => void ordenarPorCidade()}>
                {rotuloSaida ? `Ordenar por distância (saída ${rotuloSaida})` : 'Ordenar por distância'}
              </button>
              <button
                type="button"
                className="btn ghost small"
                disabled={!carga.paradas.length}
                onClick={() => window.confirm('Tirar todas as lojas da carga?') && alterarParadas(() => [])}
              >
                Esvaziar
              </button>
                </>
              )}
            </Etapa>
            {avisoOrdem && avisoOrdem.paradas === carga.paradas && <p className="alert">{avisoOrdem.texto}</p>}
            {!carga.paradas.length && (
              <p className="mpcs-vazio mpcs-vazio-etapa">
                Ponha lojas pela etapa 2 (grupos, sugestões ou lojas) ou abra um pedido PÇS lá em cima. Depois arraste as
                paradas pela alça para acertar a ordem.
              </p>
            )}
            {erroBase && <p className="alert">Cadastro de clientes e produtos indisponível ({erroBase}): dá para montar a carga, mas não para pôr produtos.</p>}
            <datalist id="mpcs-clientes">
              {(base?.clientes ?? []).map((c) => (
                <option key={c.codigo + c.nome} value={c.nome} />
              ))}
            </datalist>
            <datalist id="mpcs-produtos">
              {produtosOrdenados.map((p) => (
                <option key={p.codigo} value={p.rotulo}>
                  {p.categoria}
                </option>
              ))}
            </datalist>
            <ol className="mpcs-paradas">
              {carga.paradas.map((parada, indice) => {
                const grupo = parada.grupo_id != null ? grupoPorId.get(parada.grupo_id) : grupoDaLoja.get(parada.chave);
                const produtos = parada.produtos ?? [];
                const aberta = comProdutos.has(parada.chave);
                const escritorio = ehEscritorio(parada.nome);
                const cliente = clienteDa(parada);
                const falta = pendenciasDaParada(parada);
                const semPreco = semPrecoNaParada(parada);
                const classes = [arrastando === parada.chave && 'mpcs-arrastando', aberta && 'mpcs-aberta'].filter(Boolean).join(' ');
                return (
                  <li key={parada.chave} data-chave={parada.chave} className={classes || undefined}>
                    <button
                      type="button"
                      className="mpcs-alca"
                      aria-label={`Arrastar ${parada.nome} para mudar a ordem (ou use as setas do teclado)`}
                      title="Segure e arraste para mudar a ordem"
                      onPointerDown={(e) => iniciarArraste(e, parada.chave)}
                      onKeyDown={(e) => {
                        if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
                          e.preventDefault();
                          moverComFoco(indice, e.key === 'ArrowUp' ? -1 : 1, `.mpcs-paradas > li[data-chave="${CSS.escape(parada.chave)}"] .mpcs-alca`);
                        }
                      }}
                    >
                      <GripVertical size={16} aria-hidden="true" />
                    </button>
                    <span className="mpcs-num" style={{ background: corDoGrupo(grupo) }}>
                      {indice + 1}
                    </span>
                    <div className="mpcs-parada-info">
                      <strong>{parada.nome}</strong>
                      <span>
                        {[parada.cidade, parada.uf].filter(Boolean).join('/') || 'cidade não informada'}
                        {grupo ? ` · ${grupo.nome}` : ''}
                        {parada.origem_kg ? ` · peso: ${ORIGEM[parada.origem_kg]}${parada.rateio_de ? ` de ${parada.rateio_de}` : ''}` : ''}
                        {parada.faturamento && !regraDeSeparacao(regras, parada.nome, cliente) ? ` · op. 3: fatura em ${parada.faturamento}` : ''}
                      </span>
                      {clientePorNome.has(cliente) && <span className="mpcs-cliente-linha">Cliente: {cliente}</span>}
                      {quantidadeFixa(regras, parada.nome, cliente) && <span className="mpcs-cliente-linha">Quantidade fixa: não entra no ajuste de peso</span>}
                      {exigeSemFralda(regras, parada.nome, cliente) && <span className="mpcs-cliente-linha">Ponta de agulha: só sem fralda</span>}
                      {((regra) =>
                        regra && (
                          <span className="mpcs-cliente-linha">
                            Ponta de agulha fatura em {regra.fatAgulha || 'própria loja'} · demais em {regra.fatQuartos || 'própria loja'}
                          </span>
                        ))(regraDeSeparacao(regras, parada.nome, cliente))}
                      <span className={`mpcs-situacao ${falta.length ? 'falta' : semPreco ? 'aviso' : 'pronta'}`}>
                        {falta.length ? `Falta: ${falta.join(', ')}` : semPreco ? 'Pronta, mas há produto sem preço' : 'Pronta para o pedido'}
                      </span>
                    </div>
                    {produtos.length > 0 ? (
                      <span className="mpcs-kg-fixo" title="Soma dos produtos">
                        {fmtKg(parada.kg ?? 0)}
                      </span>
                    ) : (
                      <input
                        type="number"
                        min={0}
                        step="any"
                        className="mpcs-kg-input"
                        value={parada.kg ?? ''}
                        placeholder="kg"
                        aria-label={`Peso de ${parada.nome}`}
                        onChange={(e) => {
                          const valor = e.target.value === '' ? null : Number(e.target.value);
                          alterarParadas((paradas) =>
                            paradas.map((p, i) => (i === indice ? { ...p, kg: valor, origem_kg: valor == null ? null : 'manual', rateio_de: undefined } : p)),
                          );
                        }}
                      />
                    )}
                    {!escritorio && (
                      <button
                        type="button"
                        className="btn ghost small mpcs-btn-produtos"
                        aria-expanded={aberta}
                        onClick={() => abrirProdutos(parada.chave)}
                      >
                        <Package size={13} aria-hidden="true" />
                        {produtos.length ? `${produtos.length} produto(s) · ${fmtMoney(valorDosProdutos(produtos))}` : 'Pôr produtos'}
                      </button>
                    )}
                    <div className="mpcs-acoes">
                      <button type="button" className="btn ghost small" onClick={() => alterarParadas((paradas) => paradas.filter((_, i) => i !== indice))} aria-label={`Tirar ${parada.nome}`}>
                        <X size={13} aria-hidden="true" />
                      </button>
                    </div>
                    {(aberta || escritorio || (base && !clientePorNome.has(cliente))) && (
                      <div className="mpcs-itens">
                        <label className="mpcs-cliente">
                          <span>Cliente no pedido</span>
                          <input
                            list="mpcs-clientes"
                            value={cliente}
                            placeholder={base ? 'Nome ou código do cadastro' : 'Carregando cadastro…'}
                            aria-label={`Cliente do pedido para ${parada.nome}`}
                            onChange={(e) => alterarParada(parada.chave, (p) => ({ ...p, cliente: e.target.value }))}
                            // apagado e deixado em branco: volta a puxar o cliente do cadastro
                            onBlur={() => !cliente.trim() && alterarParada(parada.chave, (p) => ({ ...p, cliente: undefined }))}
                          />
                          {!parada.cliente && cliente && <small>sugerido pelo cadastro</small>}
                          {base && cliente && !clientePorNome.has(cliente) && <small className="mpcs-alerta">fora do cadastro</small>}
                        </label>
                        {podeGerir && clientePorNome.has(cliente) && (
                          <BotaoCadastro tipo="cliente" codigo={clientePorNome.get(cliente)!.codigo} onSalvo={(d) => void cadastroAlterado('cliente', d)} />
                        )}
                        {escritorio ? (
                          null
                        ) : (
                          <>
                            {produtos.length > 0 && (
                              <table className="mpcs-tabela-itens">
                                <thead>
                                  <tr>
                                    <th>Produto</th>
                                    <th>Qtd</th>
                                    <th>Preço (R$/kg)</th>
                                    <th>Peso</th>
                                    <th>Valor</th>
                                    <th aria-label="Ações" />
                                  </tr>
                                </thead>
                                <tbody>
                                  {produtos.map((item, i) => {
                                    const anterior = precoAnterior(cliente, item.codigo);
                                    return (
                                      <tr key={i}>
                                        <td>
                                          <input
                                            list="mpcs-produtos"
                                            value={item.codigo ? `${item.codigo} - ${item.descricao}` : item.descricao}
                                            placeholder="Código ou nome"
                                            title="Clique e digite para trocar o produto"
                                            aria-label={`Produto ${i + 1} de ${parada.nome}`}
                                            onFocus={(e) => e.currentTarget.select()}
                                            onChange={(e) => escolherProduto(parada, i, e.target.value)}
                                          />
                                          {item.codigo && (
                                            <BotaoCadastro tipo="produto" codigo={item.codigo} onSalvo={(d) => void cadastroAlterado('produto', d)} />
                                          )}
                                          {anterior && (
                                            <small>
                                              último {anterior.de === 'cliente' ? 'deste cliente' : 'do produto'}: R$ {anterior.preco.toFixed(2).replace('.', ',')}
                                              {' '}(pedido {anterior.numero})
                                              {item.preco !== anterior.preco && (
                                                <button type="button" className="mpcs-link" onClick={() => alterarProduto(parada, i, { preco: anterior.preco })}>
                                                  usar
                                                </button>
                                              )}
                                            </small>
                                          )}
                                        </td>
                                        <td>
                                          <input
                                            type="number"
                                            min={0}
                                            step="any"
                                            value={item.qtd || ''}
                                            aria-label={`Quantidade (${item.unidade})`}
                                            onChange={(e) => alterarProduto(parada, i, { qtd: e.target.value === '' ? 0 : Number(e.target.value) })}
                                          />
                                          <UnidadeDaLinha item={item} catalogo={produtoPorRotulo.get(item.codigo)} onTrocar={() => trocarUnidadeDaLinha(parada, i)} />
                                        </td>
                                        <td>
                                          <input
                                            type="number"
                                            min={0}
                                            step="any"
                                            value={item.preco || ''}
                                            aria-label="Preço por kg"
                                            onChange={(e) => alterarProduto(parada, i, { preco: e.target.value === '' ? 0 : Number(e.target.value) })}
                                          />
                                        </td>
                                        <td className="num">{fmtKg(item.qtd * item.peso)}</td>
                                        <td className="num">{fmtMoney(item.qtd * item.peso * item.preco)}</td>
                                        <td>
                                          <button
                                            type="button"
                                            className="btn ghost small"
                                            aria-label="Tirar produto"
                                            onClick={() =>
                                              alterarParada(parada.chave, (p) => ({ ...p, produtos: (p.produtos ?? []).filter((_, j) => j !== i) }))
                                            }
                                          >
                                            <X size={13} aria-hidden="true" />
                                          </button>
                                        </td>
                                      </tr>
                                    );
                                  })}
                                </tbody>
                              </table>
                            )}
                            <button
                              type="button"
                              className="btn ghost small"
                              disabled={!base}
                              onClick={() => alterarParada(parada.chave, (p) => ({ ...p, produtos: [...(p.produtos ?? []), produtoVazio()] }))}
                            >
                              <Plus size={13} aria-hidden="true" /> Produto
                            </button>
                          </>
                        )}
                      </div>
                    )}
                  </li>
                );
              })}
            </ol>

            <div className="mpcs-barra" role="region" aria-label="Resumo e ações da carga">
              <div className="mpcs-barra-numeros">
                <div className="mpcs-barra-peso">
                  <span>
                    <strong>{fmtKg(total)}</strong> {veiculo.toLowerCase()}
                  </span>
                  <span className={faltaParaMeta > 0 ? 'mpcs-barra-trilho' : 'mpcs-barra-trilho cheio'} aria-hidden="true">
                    <i style={{ width: `${Math.min(100, (total / meta) * 100)}%` }} />
                  </span>
                  {total > 0 && <small>{faltaParaMeta > 0 ? `faltam ${fmtKg(faltaParaMeta)}` : 'meta atingida'}</small>}
                </div>
                <span className="mpcs-barra-dado">
                  <strong>{carga.paradas.length}</strong> {carga.paradas.length === 1 ? 'parada' : 'paradas'}
                </span>
                {comItens > 0 && (
                  <span className="mpcs-barra-dado">
                    <strong>{fmtMoney(valorTotal)}</strong> em produtos
                  </span>
                )}
                {carga.paradas.length > 0 && (
                  paradasComFalta ? (
                    <button type="button" className="mpcs-barra-situacao falta" onClick={mostrarPendencia}>
                      {paradasComFalta === 1 ? '1 parada com pendência' : `${paradasComFalta} paradas com pendência`}: ver
                    </button>
                  ) : (
                    <span className="mpcs-barra-situacao pronta">
                      <Check size={13} aria-hidden="true" /> Tudo pronto para o pedido
                    </span>
                  )
                )}
              </div>
              <div className="mpcs-barra-acoes">
                {total > 0 && (
                  <div className="mpcs-meta">
                    <label>
                      Meta
                      <input
                        aria-label="Meta (kg)"
                        inputMode="numeric"
                        value={metaDigitada && Number(metaDigitada).toLocaleString('pt-BR')}
                        placeholder={META_KG.toLocaleString('pt-BR')}
                        onChange={(e) => setMetaDigitada(e.target.value.replace(/\D/g, '').slice(0, 6))}
                        onKeyDown={(e) => {
                          // Enter completa; sem isto salvaria a montagem
                          if (e.key !== 'Enter') return;
                          e.preventDefault();
                          completar();
                        }}
                      />
                      kg
                    </label>
                    <button type="button" disabled={!faltaParaMeta} onClick={completar}>
                      <Scale size={14} aria-hidden="true" /> Completar
                    </button>
                  </div>
                )}
                {ajuste && ajuste.depois === carga.paradas && (
                  <button type="button" className="btn ghost small" onClick={desfazerAjuste}>
                    <Undo2 size={14} aria-hidden="true" /> Desfazer ajuste
                  </button>
                )}
                {carga.id && (
                  <button type="button" className="btn ghost small mpcs-apagar" onClick={() => void apagar()}>
                    <Trash2 size={14} aria-hidden="true" /> Apagar
                  </button>
                )}
                <button type="submit" className="btn ghost" disabled={salvando || !carga.paradas.length}>
                  <Save size={14} aria-hidden="true" /> {salvando ? 'Salvando…' : carga.id ? 'Salvar alterações' : 'Salvar montagem'}
                </button>
                {onGerarPedido && (
                  <button type="button" className="btn primary" disabled={salvando || !carga.paradas.length || !base} onClick={() => void gerarPedido()}>
                    <FilePlus2 size={14} aria-hidden="true" /> Gerar pedido
                  </button>
                )}
              </div>
            </div>
          </form>
        </div>
      )}

      {operacoes && (
        <PerguntaOperacoes
          paradas={paradasSemRegra()}
          clienteDa={clienteDa}
          sugerido={faturamentoSugerido}
          clienteValido={(nome) => clientePorNome.has(nome)}
          salvando={salvando}
          onFechar={() => setOperacoes(false)}
          onConfirmar={(mapa) => void concluirPedido(mapa)}
        />
      )}

      {editor && dados && (
        <EditorGrupo
          grupo={editor.grupo}
          sugestao={editor.sugestao}
          lojas={dados.lojas}
          grupoDaLoja={grupoDaLoja}
          onFechar={() => setEditor(null)}
          onSalvo={async (mensagem) => {
            setEditor(null);
            setAviso(mensagem);
            setAba('grupos');
            await recarregar();
          }}
        />
      )}
      {verRegras && (
        <RegrasClientesPainel
          regras={regras}
          clientes={(base?.clientes ?? []).map((c) => c.nome)}
          nomes={[...new Set([...(dados?.lojas ?? []).map((l) => l.nome), ...(base?.clientes ?? []).map((c) => c.nome.replace(/\s*\(\d+\)\s*$/, ''))])].sort((a, b) => a.localeCompare(b, 'pt-BR'))}
          onFechar={fecharRegras}
          onMudou={recarregar}
        />
      )}
    </div>
  );
}

interface EditorProps {
  grupo?: GrupoPcs;
  sugestao?: SugestaoGrupoPcs;
  lojas: LojaPcs[];
  grupoDaLoja: Map<string, GrupoPcs>;
  onFechar: () => void;
  onSalvo: (mensagem: string) => Promise<void>;
}

function EditorGrupo({ grupo, sugestao, lojas, grupoDaLoja, onFechar, onSalvo }: EditorProps) {
  const [nome, setNome] = useState(grupo?.nome ?? sugestao?.nome ?? '');
  const [cor, setCor] = useState<string>(grupo?.cor ?? CORES[(grupo?.id ?? Math.floor(Math.random() * CORES.length)) % CORES.length]);
  const [marcadas, setMarcadas] = useState<Set<string>>(
    () => new Set((grupo?.lojas ?? sugestao?.lojas ?? []).map((l) => l.chave)),
  );
  const [filtro, setFiltro] = useState('');
  const [erro, setErro] = useState<string | null>(null);
  const [salvando, setSalvando] = useState(false);

  const termo = filtro.trim().toLowerCase();
  const visiveis = lojas
    .filter((l) => !l.escritorio)
    .filter((l) => marcadas.has(l.chave) || !termo || `${l.nome} ${l.cidade ?? ''}`.toLowerCase().includes(termo))
    .sort((a, b) => Number(marcadas.has(b.chave)) - Number(marcadas.has(a.chave)) || b.vezes - a.vezes);

  const alternar = (chave: string) =>
    setMarcadas((atual) => {
      const nova = new Set(atual);
      if (nova.has(chave)) nova.delete(chave);
      else nova.add(chave);
      return nova;
    });

  const salvar = async (evento: FormEvent) => {
    evento.preventDefault();
    setSalvando(true);
    try {
      const escolhidas = lojas.filter((l) => marcadas.has(l.chave)).map((l) => ({ chave: l.chave, nome: l.nome }));
      await api.montagemPcsGrupoSalvar({ nome, cor, lojas: escolhidas }, grupo?.id);
      await onSalvo(grupo ? `Grupo ${nome} atualizado.` : `Grupo ${nome} criado com ${escolhidas.length} lojas.`);
    } catch (causa) {
      setErro(causa instanceof Error ? causa.message : 'Não consegui salvar o grupo.');
      setSalvando(false);
    }
  };

  const desfazer = async () => {
    if (!grupo || !window.confirm(`Desfazer o grupo ${grupo.nome}? As lojas continuam no histórico.`)) return;
    try {
      await api.montagemPcsGrupoRemover(grupo.id);
      await onSalvo(`Grupo ${grupo.nome} desfeito.`);
    } catch (causa) {
      setErro(causa instanceof Error ? causa.message : 'Não consegui desfazer o grupo.');
    }
  };

  const titulo = grupo ? `Editar ${grupo.nome}` : 'Novo grupo de clientes';

  return (
    <div className="overlay" role="presentation" onMouseDown={(e) => e.target === e.currentTarget && onFechar()}>
      <form className="modal cad-modal" role="dialog" aria-modal="true" aria-label={titulo} onSubmit={salvar}>
        <div className="modal-head">
          <div>
            <span className="eyebrow">{sugestao ? `Sugestão · ${sugestao.motivo}` : 'Grupos PÇS'}</span>
            <h2>{titulo}</h2>
          </div>
          <button type="button" className="btn ghost small" onClick={onFechar} aria-label="Fechar">
            <X size={15} aria-hidden="true" />
          </button>
        </div>
        <div className="cad-campos">
          <label className="cad-campo">
            <span>Nome do grupo</span>
            <input value={nome} maxLength={80} required onChange={(e) => setNome(e.target.value)} />
          </label>
          <div className="cad-campo">
            <span>Cor</span>
            <div className="mpcs-cores" role="radiogroup" aria-label="Cor do grupo">
              {CORES.map((c) => (
                <button key={c} type="button" role="radio" aria-checked={cor === c} aria-label={c} className={cor === c ? 'ativa' : ''} style={{ background: c }} onClick={() => setCor(c)} />
              ))}
            </div>
          </div>
          <label className="cad-campo largo">
            <span>Lojas ({marcadas.size} marcadas)</span>
            <input value={filtro} onChange={(e) => setFiltro(e.target.value)} placeholder="Buscar loja ou cidade para acrescentar" />
          </label>
        </div>
        <ul className="mpcs-escolha">
          {visiveis.map((loja) => {
            const dono = grupoDaLoja.get(loja.chave);
            const deOutro = dono && dono.id !== grupo?.id;
            return (
              <li key={loja.chave}>
                <label className={deOutro ? 'bloqueada' : ''}>
                  <input type="checkbox" checked={marcadas.has(loja.chave)} disabled={Boolean(deOutro)} onChange={() => alternar(loja.chave)} />
                  <span>
                    <strong>{loja.nome}</strong>
                    <small>
                      {[loja.cidade, loja.uf].filter(Boolean).join('/') || 'cidade não informada'} · {loja.vezes}×
                      {deOutro ? ` · já está em ${dono.nome}` : ''}
                    </small>
                  </span>
                </label>
              </li>
            );
          })}
        </ul>
        {erro && <p className="alert">{erro}</p>}
        <div className="modal-foot">
          {grupo ? (
            <button type="button" className="btn ghost" onClick={() => void desfazer()}>
              Desfazer grupo
            </button>
          ) : (
            <span />
          )}
          <div>
            <button type="button" className="btn ghost" onClick={onFechar}>
              Cancelar
            </button>
            <button type="submit" className="btn primary" disabled={salvando || !nome.trim() || !marcadas.size}>
              {salvando ? 'Salvando…' : grupo ? 'Salvar grupo' : 'Criar grupo'}
            </button>
          </div>
        </div>
      </form>
    </div>
  );
}

interface ProdutosDaCargaProps {
  paradas: ParadaPcs[];
  produtoPorRotulo: Map<string, ProdutoBase>;
  /** Cadastro de produtos carregado. */
  disponivel: boolean;
  regras: RegraCliente[];
  clienteDa: (parada: ParadaPcs) => string;
  precoAnterior: (cliente: string, codigo: string) => (PrecoAnteriorPcs & { de: 'cliente' | 'produto' }) | null;
  atualizar: (fn: (paradas: ParadaPcs[]) => ParadaPcs[]) => void;
  /** Produtos PÇS da última entrega de cada loja (chave do cliente). */
  costume: Costume;
  chaveClienteDaLoja: (chaveLoja: string) => (string | null)[];
  lojasDoGrupo: (grupoId: number) => string[];
  onCadastroProduto: (depois: CadastroDoPedido) => void;
}

interface NovoProdutoCarga {
  texto: string;
  produto: ProdutoBase | null;
  qtd: string;
  preco: string;
  /** Produto vendido por peça: quantidade digitada em kg. */
  emKg: boolean;
  marcadas: Set<string>;
  /** Boi ou vaca casada: a quantidade é de casadas, e cada uma vira três produtos. */
  casada?: TipoCasada;
}

const numeroOuZero = (texto: string) => {
  const valor = Number(String(texto).replace(',', '.'));
  return Number.isFinite(valor) && valor > 0 ? valor : 0;
};

/**
 * Produtos olhados pelo lado do produto: escolhe um produto e as lojas que vão recebê-lo, quantas
 * vezes quiser. Tudo é guardado nas próprias paradas (as mesmas linhas do botão Produtos de cada
 * loja), então editar aqui ou lá dá no mesmo.
 */
function ProdutosDaCarga({ paradas, produtoPorRotulo, disponivel, clienteDa, regras, precoAnterior, atualizar, costume, chaveClienteDaLoja, lojasDoGrupo, onCadastroProduto }: ProdutosDaCargaProps) {
  const [novo, setNovo] = useState<NovoProdutoCarga | null>(null);
  const [trocando, setTrocando] = useState<{ codigo: string; texto: string } | null>(null);
  // Produtos recolhidos mostram só o resumo; abrir um mostra as lojas, quantidades e preços.
  const [abertos, setAbertos] = useState<Set<string>>(() => new Set());
  const alternar = (codigo: string) =>
    setAbertos((atual) => {
      const novos = new Set(atual);
      if (novos.has(codigo)) novos.delete(codigo);
      else novos.add(codigo);
      return novos;
    });
  const abrirProduto = (codigo: string) => setAbertos((atual) => new Set(atual).add(codigo));
  const lojas = paradas.filter((p) => !ehEscritorio(p.nome));
  // Resultado do último "Pôr produtos de costume"; some quando muda a lista de lojas.
  const [avisoCostume, setAvisoCostume] = useState<{ lojas: string; postos: number; semHistorico: string[] } | null>(null);
  const assinaturaLojas = lojas.map((p) => p.chave).join('|');
  const avisoAtual = avisoCostume?.lojas === assinaturaLojas ? avisoCostume : null;

  /** Põe em cada loja sem produto o produto de costume dela (ou do grupo): quantidade vazia, último preço. */
  const porCostume = () => {
    const porCodigo = new Map([...produtoPorRotulo.values()].map((p) => [p.codigo, p]));
    const { sugestoes, semHistorico } = sugerirCostume(
      lojas.map((p) => ({ chave: p.chave, grupo_id: p.grupo_id, temProduto: (p.produtos ?? []).some((item) => item.codigo) })),
      costume,
      chaveClienteDaLoja,
      lojasDoGrupo,
    );
    const linhasPorLoja = new Map<string, ProdutoBase[]>();
    for (const sugestao of sugestoes) {
      const produtos = sugestao.codigos.map((codigo) => porCodigo.get(codigo)).filter((p): p is ProdutoBase => Boolean(p));
      if (produtos.length) linhasPorLoja.set(sugestao.chave, produtos);
    }
    const sem = [...semHistorico, ...sugestoes.filter((s) => !linhasPorLoja.has(s.chave)).map((s) => s.chave)];
    atualizar((lista) =>
      lista.map((p) => {
        const produtos = linhasPorLoja.get(p.chave);
        if (!produtos || (p.produtos ?? []).some((item) => item.codigo)) return p;
        const cliente = clienteDa(p);
        const linhas: ProdutoParadaPcs[] = produtos.map((produto) => ({
          codigo: produto.codigo,
          descricao: produto.descricao,
          unidade: produto.unidade || 'kg',
          peso: produto.peso || 1,
          qtd: 0,
          preco: precoAnterior(cliente, produto.codigo)?.preco || 0,
        }));
        return { ...p, produtos: linhas };
      }),
    );
    setAbertos((atual) => new Set([...atual, ...[...linhasPorLoja.values()].flat().map((p) => p.codigo)]));
    const nomes = new Map(lojas.map((p) => [p.chave, p.nome]));
    setAvisoCostume({ lojas: assinaturaLojas, postos: linhasPorLoja.size, semHistorico: sem.map((c) => nomes.get(c) ?? c) });
  };

  // Linhas de produto agrupadas por código, na ordem em que aparecem na carga.
  const grupos = useMemo(() => {
    const mapa = new Map<string, { codigo: string; descricao: string; unidade: string; peso: number; linhas: { parada: ParadaPcs; indice: number; item: ProdutoParadaPcs }[] }>();
    for (const parada of paradas) {
      (parada.produtos ?? []).forEach((item, indice) => {
        if (!item.codigo) return;
        const grupo = mapa.get(item.codigo) ?? { codigo: item.codigo, descricao: item.descricao, unidade: item.unidade, peso: item.peso, linhas: [] };
        grupo.linhas.push({ parada, indice, item });
        mapa.set(item.codigo, grupo);
      });
    }
    return [...mapa.values()];
  }, [paradas]);

  const mudarLinha = (chave: string, indice: number, mudanca: Partial<ProdutoParadaPcs>) =>
    atualizar((lista) =>
      lista.map((p) =>
        p.chave === chave ? { ...p, produtos: (p.produtos ?? []).map((item, i) => (i === indice ? { ...item, ...mudanca } : item)) } : p,
      ),
    );

  const tirarLinha = (chave: string, indice: number) =>
    atualizar((lista) => lista.map((p) => (p.chave === chave ? { ...p, produtos: (p.produtos ?? []).filter((_, i) => i !== indice) } : p)));

  const tirarProduto = (codigo: string) =>
    atualizar((lista) => lista.map((p) => ({ ...p, produtos: (p.produtos ?? []).filter((item) => item.codigo !== codigo) })));

  const precoParaTodos = (codigo: string, preco: number) =>
    atualizar((lista) =>
      lista.map((p) => ({ ...p, produtos: (p.produtos ?? []).map((item) => (item.codigo === codigo ? { ...item, preco } : item)) })),
    );

  /** Põe o produto nas lojas escolhidas; loja que já tem o produto só tem quantidade e preço trocados. */
  const aplicar = (produto: ProdutoBase, chaves: Set<string>, qtd: number, preco: number, emKg = false) =>
    atualizar((lista) =>
      lista.map((p) => {
        if (!chaves.has(p.chave)) return p;
        const itens = p.produtos ?? [];
        const existente = itens.findIndex((item) => item.codigo === produto.codigo);
        if (existente >= 0) {
          return {
            ...p,
            produtos: itens.map((item, i) => (i === existente ? { ...item, ...(qtd ? { qtd } : {}), ...(preco ? { preco } : {}) } : item)),
          };
        }
        const linha: ProdutoParadaPcs = {
          codigo: produto.codigo,
          descricao: produto.descricao,
          unidade: emKg ? 'kg' : produto.unidade || 'kg',
          peso: emKg ? 1 : produto.peso || 1,
          qtd,
          preco: preco || precoAnterior(clienteDa(p), produto.codigo)?.preco || 0,
        };
        return { ...p, produtos: [...itens, linha] };
      }),
    );

  /**
   * Troca o produto em todas as lojas que o têm, guardando o peso de cada linha. Loja que já tinha
   * o produto novo na mesma unidade fica com uma linha só, somando as quantidades.
   */
  const trocarProduto = (antigo: string, produto: ProdutoBase) =>
    atualizar((lista) =>
      lista.map((p) => {
        const itens = p.produtos ?? [];
        if (!itens.some((item) => item.codigo === antigo)) return p;
        const preco = precoAnterior(clienteDa(p), produto.codigo)?.preco ?? null;
        const novos: ProdutoParadaPcs[] = [];
        for (const item of itens) {
          const linha = item.codigo === antigo ? trocarProdutoDaLinha(item, produto, preco) : item;
          const igual = novos.findIndex((n) => n.codigo === linha.codigo && n.unidade === linha.unidade);
          if (igual >= 0 && linha !== item) novos[igual] = { ...novos[igual], qtd: novos[igual].qtd + linha.qtd };
          else novos.push(linha);
        }
        return { ...p, produtos: novos };
      }),
    );

  const confirmarTroca = (texto: string) => {
    if (!trocando) return;
    const produto = produtoPorRotulo.get(texto.trim());
    if (!produto) return setTrocando({ ...trocando, texto });
    if (produto.codigo !== trocando.codigo) {
      trocarProduto(trocando.codigo, produto);
      abrirProduto(produto.codigo);
    }
    setTrocando(null);
  };

  const unidadeDoGrupo = (codigo: string, emKg: boolean) =>
    atualizar((lista) =>
      lista.map((p) => ({
        ...p,
        produtos: (p.produtos ?? []).map((item) =>
          item.codigo === codigo && ehKg(item.unidade) !== emKg ? trocarUnidade(item, produtoPorRotulo.get(codigo)) : item,
        ),
      })),
    );

  const abrirNovo = (casada?: TipoCasada) => setNovo({ texto: '', produto: null, qtd: '', preco: '', emKg: false, marcadas: new Set(), casada });

  const catalogoDaCarga = () => [...new Set(produtoPorRotulo.values())];
  const faltaCadastro = Boolean(novo?.casada && !produtosDaCasada(novo.casada, catalogoDaCarga()));

  const escolher = (texto: string) =>
    setNovo((atual) => {
      if (!atual) return atual;
      // Preço em branco: cada loja recebe o último preço dela (ou o último do produto).
      return { ...atual, texto, produto: produtoPorRotulo.get(texto.trim()) ?? null };
    });

  const marcar = (chave: string) =>
    setNovo((atual) => {
      if (!atual) return atual;
      const marcadas = new Set(atual.marcadas);
      if (marcadas.has(chave)) marcadas.delete(chave);
      else marcadas.add(chave);
      return { ...atual, marcadas };
    });

  /** Cada loja marcada recebe os três produtos, 2 de cada por casada. */
  const confirmarCasada = (casada: TipoCasada, chaves: Set<string>, casadas: number, preco: number) => {
    const catalogo = catalogoDaCarga();
    for (const parada of lojas.filter((p) => chaves.has(p.chave))) {
      const produtos = produtosDaCasada(casada, catalogo, exigeSemFralda(regras, parada.nome, clienteDa(parada)));
      if (!produtos) return;
      for (const produto of produtos) {
        aplicar(produto, new Set([parada.chave]), casadas * PECAS_POR_CASADA, preco);
        abrirProduto(produto.codigo);
      }
    }
  };

  const confirmarNovo = () => {
    if (novo?.casada) {
      if (!novo.marcadas.size) return;
      confirmarCasada(novo.casada, novo.marcadas, Math.round(numeroOuZero(novo.qtd)), numeroOuZero(novo.preco));
      return setNovo(null);
    }
    if (!novo?.produto || !novo.marcadas.size) return;
    const emKg = novo.emKg && podeTrocarUnidade(novo.produto);
    aplicar(novo.produto, novo.marcadas, emKg ? Math.round(numeroOuZero(novo.qtd)) : numeroOuZero(novo.qtd), numeroOuZero(novo.preco), emKg);
    abrirProduto(novo.produto.codigo);
    setNovo(null);
  };

  return (
    <section className="mpcs-por-produto" aria-label="Produtos da carga">
      <Etapa numero={3} titulo="Produtos">
        {lojas.length > 0 && (
          <>
        {grupos.length > 1 && (
          <button
            type="button"
            className="btn ghost small"
            onClick={() => setAbertos(abertos.size === grupos.length ? new Set() : new Set(grupos.map((g) => g.codigo)))}
          >
            {abertos.size === grupos.length ? 'Recolher todos' : 'Abrir todos'}
          </button>
        )}
        <button type="button" className="btn ghost small" disabled={!disponivel || !lojas.length} onClick={porCostume}>
          <Sparkles size={13} aria-hidden="true" /> Pôr produtos de costume
        </button>
        {(Object.keys(CASADAS) as TipoCasada[]).map((tipo) => (
          <button key={tipo} type="button" className="btn ghost small" disabled={!disponivel || !lojas.length || Boolean(novo)} onClick={() => abrirNovo(tipo)}>
            <Plus size={13} aria-hidden="true" /> {CASADAS[tipo].nome}
          </button>
        ))}
        <button type="button" className="btn small" disabled={!disponivel || !lojas.length || Boolean(novo)} onClick={() => abrirNovo()}>
          <Plus size={13} aria-hidden="true" /> Produto para várias lojas
        </button>
          </>
        )}
      </Etapa>
      {avisoAtual && (
        <p className="mpcs-costume-aviso" role="status">
          {avisoAtual.postos ? `Produtos postos em ${avisoAtual.postos} loja(s); falta digitar as quantidades.` : 'Nenhuma loja sem produto tinha histórico.'}
          {avisoAtual.semHistorico.length > 0 && <span> Sem histórico: {avisoAtual.semHistorico.join(', ')}.</span>}
        </p>
      )}
      {!grupos.length && !novo && (
        <p className="mpcs-vazio mpcs-vazio-etapa">
          {lojas.length
            ? 'Escolha um produto e marque as lojas que vão recebê-lo; repita com outros produtos. Também dá para pôr produto loja por loja, em “Pôr produtos”, na ordem de entrega logo abaixo.'
            : 'Ponha lojas na carga para distribuir produtos.'}
        </p>
      )}

      {novo && (
        <div className="mpcs-novo-produto">
          <div className="mpcs-novo-campos">
            {novo.casada ? (
              null
            ) : (
              <label className="cad-campo largo">
                <span>Produto</span>
                <input list="mpcs-produtos" value={novo.texto} placeholder="Código ou nome" autoFocus onChange={(e) => escolher(e.target.value)} />
              </label>
            )}
            <label className="cad-campo">
              <span>
                {novo.casada ? 'Casadas por loja' : `Qtd por loja (${novo.emKg && podeTrocarUnidade(novo.produto ?? undefined) ? 'kg' : novo.produto?.unidade ?? 'kg'})`}
              </span>
              <input type="number" min={0} step={novo.casada ? 1 : 'any'} value={novo.qtd} placeholder="opcional" autoFocus={Boolean(novo.casada)} onChange={(e) => setNovo({ ...novo, qtd: e.target.value })} />
            </label>
            {novo.produto && podeTrocarUnidade(novo.produto) && (
              <div className="cad-campo">
                <span>Vender em</span>
                <span className="mpcs-unidade" role="group" aria-label="Unidade da quantidade">
                  <button type="button" aria-pressed={!novo.emKg} className={novo.emKg ? '' : 'ativo'} onClick={() => setNovo({ ...novo, emKg: false })}>
                    {novo.produto.unidade}
                  </button>
                  <button type="button" aria-pressed={novo.emKg} className={novo.emKg ? 'ativo' : ''} onClick={() => setNovo({ ...novo, emKg: true })}>
                    kg
                  </button>
                  {!novo.emKg && <small>× {String(novo.produto.peso).replace('.', ',')} kg</small>}
                </span>
              </div>
            )}
            <label className="cad-campo">
              <span>Preço (R$/kg)</span>
              <input type="number" min={0} step="any" value={novo.preco} placeholder="último de cada cliente" onChange={(e) => setNovo({ ...novo, preco: e.target.value })} />
            </label>
          </div>
          <div className="mpcs-novo-lojas">
            <div className="mpcs-novo-lojas-head">
              <span>Lojas que recebem ({novo.marcadas.size} de {lojas.length})</span>
              <button
                type="button"
                className="mpcs-link"
                onClick={() =>
                  setNovo({ ...novo, marcadas: novo.marcadas.size === lojas.length ? new Set() : new Set(lojas.map((l) => l.chave)) })
                }
              >
                {novo.marcadas.size === lojas.length ? 'desmarcar todas' : 'marcar todas'}
              </button>
            </div>
            <ul>
              {lojas.map((parada) => {
                const ja = novo.produto && (parada.produtos ?? []).some((item) => item.codigo === novo.produto!.codigo);
                return (
                  <li key={parada.chave}>
                    <label>
                      <input type="checkbox" checked={novo.marcadas.has(parada.chave)} onChange={() => marcar(parada.chave)} />
                      <span>
                        {parada.nome}
                        {ja ? <small> · já tem: troca qtd/preço</small> : null}
                      </span>
                    </label>
                  </li>
                );
              })}
            </ul>
          </div>
          <div className="mpcs-novo-acoes">
            <button type="button" className="btn ghost small" onClick={() => setNovo(null)}>
              Cancelar
            </button>
            <button type="button" className="btn primary small" disabled={!(novo.produto || (novo.casada && !faltaCadastro)) || !novo.marcadas.size} onClick={confirmarNovo}>
              Pôr em {novo.marcadas.size} loja(s)
            </button>
          </div>
          {!novo.produto && novo.texto.trim() && <p className="mpcs-info">Escolha um produto da lista.</p>}
          {faltaCadastro && <p className="alert">Falta no cadastro um dos três produtos da casada.</p>}
        </div>
      )}

      {grupos.map((grupo) => {
        const kg = grupo.linhas.reduce((s, l) => s + l.item.qtd * l.item.peso, 0);
        const valor = grupo.linhas.reduce((s, l) => s + l.item.qtd * l.item.peso * l.item.preco, 0);
        const fora = lojas.filter((p) => !grupo.linhas.some((l) => l.parada.chave === p.chave));
        const catalogo = produtoPorRotulo.get(grupo.codigo);
        const [contagem] = pecasNoCarro(grupo.linhas.map((l) => ({ produtos: [l.item] })), () => catalogo);
        const todasEmKg = grupo.linhas.every((l) => ehKg(l.item.unidade));
        const nenhumaEmKg = grupo.linhas.every((l) => !ehKg(l.item.unidade));
        const aberto = abertos.has(grupo.codigo);
        const semPreco = grupo.linhas.filter((l) => !(l.item.preco > 0)).length;
        const idCorpo = `mpcs-produto-${grupo.codigo}`;
        return (
          <article key={grupo.codigo} className={`mpcs-produto-carga${aberto ? ' aberto' : ''}`}>
            <header>
              <button type="button" className="mpcs-produto-toggle" aria-expanded={aberto} aria-controls={idCorpo} onClick={() => alternar(grupo.codigo)}>
                <ChevronDown size={16} aria-hidden="true" className="mpcs-seta" />
                <span className="mpcs-produto-titulo">
                  <strong>
                    {grupo.codigo} - {grupo.descricao}
                  </strong>
                  <span>
                    {grupo.linhas.length} loja(s){contagem?.quantidade != null && ` · ${textoDaContagem(contagem)}`} · {fmtKg(kg)} · {fmtMoney(valor)}
                    {semPreco > 0 && <em className="mpcs-produto-alerta"> · {semPreco} sem preço</em>}
                  </span>
                </span>
              </button>
              {aberto && (
              <div className="mpcs-produto-acoes">
                {podeTrocarUnidade(catalogo) && (
                  <span className="mpcs-unidade" role="group" aria-label={`Unidade de ${grupo.descricao} em todas as lojas`}>
                    <button type="button" aria-pressed={nenhumaEmKg} className={nenhumaEmKg ? 'ativo' : ''} onClick={() => unidadeDoGrupo(grupo.codigo, false)}>
                      tudo em {catalogo!.unidade}
                    </button>
                    <button type="button" aria-pressed={todasEmKg} className={todasEmKg ? 'ativo' : ''} onClick={() => unidadeDoGrupo(grupo.codigo, true)}>
                      tudo em kg
                    </button>
                  </span>
                )}
                <BotaoCadastro tipo="produto" codigo={grupo.codigo} onSalvo={onCadastroProduto} />
                <button type="button" className="btn ghost small" disabled={!disponivel} onClick={() => setTrocando({ codigo: grupo.codigo, texto: '' })}>
                  <Repeat size={13} aria-hidden="true" /> Trocar produto
                </button>
                <PrecoParaTodos onAplicar={(preco) => precoParaTodos(grupo.codigo, preco)} />
                <button
                  type="button"
                  className="btn ghost small"
                  onClick={() => window.confirm(`Tirar ${grupo.descricao} de todas as lojas?`) && tirarProduto(grupo.codigo)}
                >
                  <Trash2 size={13} aria-hidden="true" /> Tirar de todas
                </button>
              </div>
              )}
            </header>
            {aberto && (
            <div className="mpcs-produto-corpo" id={idCorpo}>
            {trocando?.codigo === grupo.codigo && (
              <div className="mpcs-trocar">
                <label className="cad-campo largo">
                  <span>Trocar {grupo.descricao} por</span>
                  <input
                    list="mpcs-produtos"
                    value={trocando.texto}
                    placeholder="Código ou nome do novo produto"
                    autoFocus
                    onChange={(e) => confirmarTroca(e.target.value)}
                    onKeyDown={(e) => e.key === 'Escape' && setTrocando(null)}
                  />
                </label>
                <small>Troca em {grupo.linhas.length} loja(s), mantendo o peso de cada uma; o preço vem do último pedido do novo produto.</small>
                <button type="button" className="btn ghost small" onClick={() => setTrocando(null)}>
                  Cancelar
                </button>
              </div>
            )}
            <table className="mpcs-tabela-itens">
              <thead>
                <tr>
                  <th>Loja</th>
                  <th>Qtd</th>
                  <th>Preço (R$/kg)</th>
                  <th>Peso</th>
                  <th>Valor</th>
                  <th aria-label="Ações" />
                </tr>
              </thead>
              <tbody>
                {grupo.linhas.map(({ parada, indice, item }) => (
                  <tr key={`${parada.chave}-${indice}`}>
                    <td>
                      {paradas.indexOf(parada) + 1}ª {parada.nome}
                    </td>
                    <td>
                      <input
                        type="number"
                        min={0}
                        step="any"
                        value={item.qtd || ''}
                        aria-label={`Quantidade de ${grupo.descricao} para ${parada.nome}`}
                        onChange={(e) => mudarLinha(parada.chave, indice, { qtd: e.target.value === '' ? 0 : Number(e.target.value) })}
                      />
                      <UnidadeDaLinha item={item} catalogo={catalogo} onTrocar={() => mudarLinha(parada.chave, indice, trocarUnidade(item, catalogo))} />
                    </td>
                    <td>
                      <input
                        type="number"
                        min={0}
                        step="any"
                        value={item.preco || ''}
                        aria-label={`Preço de ${grupo.descricao} para ${parada.nome}`}
                        onChange={(e) => mudarLinha(parada.chave, indice, { preco: e.target.value === '' ? 0 : Number(e.target.value) })}
                      />
                    </td>
                    <td className="num">{fmtKg(item.qtd * item.peso)}</td>
                    <td className="num">{fmtMoney(item.qtd * item.peso * item.preco)}</td>
                    <td>
                      <button type="button" className="btn ghost small" aria-label={`Tirar ${grupo.descricao} de ${parada.nome}`} onClick={() => tirarLinha(parada.chave, indice)}>
                        <X size={13} aria-hidden="true" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {fora.length > 0 && (
              <p className="mpcs-por-em">
                <span>Pôr também em:</span>
                {fora.map((parada) => (
                  <button
                    key={parada.chave}
                    type="button"
                    className="btn ghost small"
                    onClick={() => {
                      if (catalogo) aplicar(catalogo, new Set([parada.chave]), 0, 0, todasEmKg && podeTrocarUnidade(catalogo));
                    }}
                  >
                    <Plus size={12} aria-hidden="true" /> {parada.nome}
                  </button>
                ))}
              </p>
            )}
            </div>
            )}
          </article>
        );
      })}
    </section>
  );
}

function PrecoParaTodos({ onAplicar }: { onAplicar: (preco: number) => void }) {
  const [texto, setTexto] = useState('');
  const preco = numeroOuZero(texto);
  return (
    <span className="mpcs-preco-todos">
      <input type="number" min={0} step="any" value={texto} placeholder="R$/kg" aria-label="Preço para todas as lojas" onChange={(e) => setTexto(e.target.value)} />
      <button
        type="button"
        className="btn ghost small"
        disabled={!preco}
        onClick={() => {
          onAplicar(preco);
          setTexto('');
        }}
      >
        Preço p/ todas
      </button>
    </span>
  );
}

interface BlocoFaturamento {
  id: number;
  cliente: string;
  chaves: Set<string>;
}

interface PerguntaOperacoesProps {
  /** Lojas da carga (escritórios ficam de fora: vão em operação 9 com peso digitado). */
  paradas: ParadaPcs[];
  clienteDa: (parada: ParadaPcs) => string;
  sugerido: (parada: ParadaPcs) => { cliente: string; motivo: string } | null;
  clienteValido: (nome: string) => boolean;
  salvando: boolean;
  onFechar: () => void;
  /** chave da loja → cliente de faturamento (operação 3); loja fora do mapa vai em operação 9. */
  onConfirmar: (faturamento: Map<string, string>) => void;
}

let proximoBloco = 1;

/**
 * Pergunta das operações ao gerar o pedido: sem operação 3, cada loja é faturada nela mesma
 * (operação 9). Com operação 3, escolhe um ou mais clientes de faturamento e, para cada um, as
 * lojas da carga que recebem a remessa — como JL CENTRAL DISTRIBUIÇÃO → lojas J L Medeiros.
 */
function PerguntaOperacoes({ paradas, clienteDa, sugerido, clienteValido, salvando, onFechar, onConfirmar }: PerguntaOperacoesProps) {
  // Blocos iniciais: o que já está na montagem; senão o que o histórico sugere.
  const iniciais = useMemo(() => {
    const porCliente = new Map<string, Set<string>>();
    const jaTem = paradas.some((p) => p.faturamento);
    for (const p of paradas) {
      const cliente = jaTem ? p.faturamento : sugerido(p)?.cliente;
      if (!cliente) continue;
      porCliente.set(cliente, new Set([...(porCliente.get(cliente) ?? []), p.chave]));
    }
    return { jaTem, blocos: [...porCliente].map(([cliente, chaves]) => ({ id: proximoBloco++, cliente, chaves })) };
  }, []);
  const [etapa, setEtapa] = useState<'pergunta' | 'clientes'>(iniciais.jaTem ? 'clientes' : 'pergunta');
  const [blocos, setBlocos] = useState<BlocoFaturamento[]>(iniciais.blocos);
  const [erro, setErro] = useState<string | null>(null);

  const donoDa = (chave: string) => blocos.find((b) => b.chaves.has(chave));
  const naOperacao9 = paradas.filter((p) => !donoDa(p.chave));

  const alterarBloco = (id: number, fn: (b: BlocoFaturamento) => BlocoFaturamento) =>
    setBlocos((atual) => atual.map((b) => (b.id === id ? fn(b) : b)));

  const alternar = (id: number, chave: string) =>
    alterarBloco(id, (b) => {
      const chaves = new Set(b.chaves);
      if (chaves.has(chave)) chaves.delete(chave);
      else chaves.add(chave);
      return { ...b, chaves };
    });

  const querOperacao3 = () => {
    if (!blocos.length) setBlocos([{ id: proximoBloco++, cliente: '', chaves: new Set() }]);
    setEtapa('clientes');
  };

  const confirmar = () => {
    const usados = blocos.filter((b) => b.cliente.trim() || b.chaves.size);
    const problemas: string[] = [];
    usados.forEach((b, i) => {
      const nome = b.cliente.trim() || `${i + 1}º cliente de faturamento`;
      if (!b.cliente.trim()) problemas.push(`${nome}: escolha o cliente`);
      else if (!clienteValido(b.cliente.trim())) problemas.push(`${nome}: não está no cadastro`);
      if (!b.chaves.size) problemas.push(`${nome}: marque ao menos uma loja da remessa`);
    });
    if (problemas.length) return setErro(problemas.join('; '));
    const mapa = new Map<string, string>();
    for (const b of usados) for (const chave of b.chaves) mapa.set(chave, b.cliente.trim());
    onConfirmar(mapa);
  };

  const sugestoes = iniciais.blocos;

  return (
    <div className="overlay" role="presentation" onMouseDown={(e) => e.target === e.currentTarget && onFechar()}>
      <div className="modal cad-modal mpcs-operacoes" role="dialog" aria-modal="true" aria-label="Operações do pedido">
        <div className="modal-head">
          <div>
            <span className="eyebrow">Gerar pedido</span>
            <h2>{etapa === 'pergunta' ? 'Vai ter operação 3?' : 'Operação 3: faturamento e remessa'}</h2>
          </div>
          <button type="button" className="btn ghost small" onClick={onFechar} aria-label="Fechar">
            <X size={15} aria-hidden="true" />
          </button>
        </div>

        {etapa === 'pergunta' ? (
          <>
            {sugestoes.length > 0 && (
              <ul className="mpcs-sugestao-op3">
                {sugestoes.map((b) => (
                  <li key={b.id}>
                    <strong>{b.cliente}</strong> já faturou para {b.chaves.size} loja(s) desta carga
                  </li>
                ))}
              </ul>
            )}
            <div className="modal-foot">
              <button type="button" className="btn ghost" disabled={salvando} onClick={() => onConfirmar(new Map())}>
                Não, todas em operação 9
              </button>
              <button type="button" className="btn primary" onClick={querOperacao3}>
                Sim, escolher os clientes
              </button>
            </div>
          </>
        ) : (
          <>
            <div className="mpcs-blocos-op3">
              {blocos.map((bloco, indice) => (
                <section key={bloco.id} className="mpcs-bloco-op3">
                  <header>
                    <label className="cad-campo largo">
                      <span>Cliente de faturamento {blocos.length > 1 ? indice + 1 : ''}</span>
                      <input
                        list="mpcs-clientes"
                        value={bloco.cliente}
                        placeholder="Nome ou código do cadastro"
                        onChange={(e) => alterarBloco(bloco.id, (b) => ({ ...b, cliente: e.target.value }))}
                      />
                      {bloco.cliente.trim() && !clienteValido(bloco.cliente.trim()) && <small className="mpcs-alerta">fora do cadastro</small>}
                    </label>
                    {blocos.length > 1 && (
                      <button type="button" className="btn ghost small" onClick={() => setBlocos((atual) => atual.filter((b) => b.id !== bloco.id))}>
                        <Trash2 size={13} aria-hidden="true" /> Tirar
                      </button>
                    )}
                  </header>
                  <span className="mpcs-op3-rotulo">Clientes da remessa ({bloco.chaves.size})</span>
                  <ul className="mpcs-escolha">
                    {paradas.map((p) => {
                      const dono = donoDa(p.chave);
                      const deOutro = dono && dono.id !== bloco.id;
                      const sugestao = sugerido(p);
                      return (
                        <li key={p.chave}>
                          <label className={deOutro ? 'bloqueada' : ''}>
                            <input type="checkbox" checked={bloco.chaves.has(p.chave)} disabled={Boolean(deOutro)} onChange={() => alternar(bloco.id, p.chave)} />
                            <span>
                              <strong>{clienteDa(p) || p.nome}</strong>
                              <small>
                                {deOutro
                                  ? `já vai faturada em ${dono.cliente || 'outro cliente'}`
                                  : sugestao
                                    ? `costuma faturar em ${sugestao.cliente} (${sugestao.motivo})`
                                    : 'sem operação 3 no histórico'}
                              </small>
                            </span>
                          </label>
                        </li>
                      );
                    })}
                  </ul>
                </section>
              ))}
              <button type="button" className="btn ghost small" onClick={() => setBlocos((atual) => [...atual, { id: proximoBloco++, cliente: '', chaves: new Set() }])}>
                <Plus size={13} aria-hidden="true" /> Outro cliente de faturamento
              </button>
            </div>
            <p className="mpcs-info">
              {naOperacao9.length
                ? `Operação 9 (faturadas na própria loja): ${naOperacao9.map((p) => clienteDa(p) || p.nome).join(' · ')}`
                : 'Todas as lojas vão em operação 3.'}
            </p>
            {erro && <p className="alert">{erro}</p>}
            <div className="modal-foot">
              <button type="button" className="btn ghost" onClick={() => setEtapa('pergunta')}>
                Voltar
              </button>
              <button type="button" className="btn primary" disabled={salvando} onClick={confirmar}>
                <FilePlus2 size={14} aria-hidden="true" /> {salvando ? 'Salvando…' : 'Gerar pedido'}
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
