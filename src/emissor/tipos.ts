export interface ClienteBase {
  codigo: string;
  nome: string;
  cnpj: string;
  cidade: string;
  uf: string;
  prazo: string;
  codigoCentralizador: string;
  centralizador: string;
  statusCliente: string;
  limite: number;
  disponivel: number;
}

export interface ProdutoBase {
  codigo: string;
  descricao: string;
  rotulo: string;
  unidade: string;
  peso: number;
  categoria: string;
}

export interface UnidadeBase {
  sigla: string;
  nome: string;
  rotulo: string;
  critica: string;
}

export interface BaseEmissor {
  revision: string;
  /** Muda a cada alteração de cadastro; a tela aberta compara para saber se deve reler. */
  versao?: string;
  clientes: ClienteBase[];
  /** Títulos HAJAN em aberto (R$) por grupo, da última posição de títulos importada. */
  titulosEmAberto?: Record<string, number>;
  posicaoTitulos?: string | null;
  produtos: ProdutoBase[];
  unidades: UnidadeBase[];
  /** Maior número do histórico + 1 (sugestão para o formulário). */
  proximoNumero: string;
  /** Próxima numeração separada por categoria. */
  proximosNumeros?: Partial<Record<'CXS' | 'PÇS' | 'CHQ' | 'SPG', string>>;
  /** Todos os clientes; SEM DESTINO primeiro (operação 3). */
  destinos: string[];
}

export interface ProdutoForm {
  id: string;
  codigo: string;
  descricao: string;
  qtd: number;
  unidade: string;
  peso: number;
  preco: number;
  prazo: string;
  categoria: string;
}

/** Dados que vieram do PDF da JBS; vão para o clone do pedido (mesmo formato do Emissor Local). */
export interface InfoJbs {
  pedido_jbs?: string;
  inst_filial?: string;
  instrucao?: string;
  transportadora?: string;
  placa?: string;
  motorista?: string;
  cliente_jbs?: string;
  cidade?: string;
  uf?: string;
}

export interface EntregaForm {
  id: string;
  cliente: string;
  operacao: 3 | 9;
  destino: string;
  pesoManual: number | null;
  produtos: ProdutoForm[];
  /** Só nas entregas importadas do PDF da JBS. */
  jbs?: InfoJbs;
}

export interface PedidoForm {
  numero: string;
  atencao: string;
  local: string;
  unidade: string;
  observacao: string;
  /** Datas ISO (a tela usa <input type="date">). */
  dataEmissao: string;
  dataEmbarque: string;
  dataEntrega: string;
  entregas: EntregaForm[];
}

export interface CloneProduto {
  codigo: string;
  descricao: string;
  qtd: number;
  unidade: string;
  peso: number;
  preco: number;
  prazo: string;
}

export interface CloneEntrega {
  cliente: string;
  destino: string;
  operacao: number;
  peso_manual?: number | null;
  produtos: CloneProduto[];
}

export interface ClonePayload {
  numero: string;
  categoria?: string;
  atencao: string;
  local: string;
  unidade: string;
  observacao: string;
  data_pedido: string;
  data_embarque: string;
  data_entrega: string;
  entregas: CloneEntrega[];
}

export interface ResumoPedido {
  categorias: string;
  pesoTotal: number;
  valor: number;
  veiculo: 'Bi-truck' | 'Carreta';
  entregas: number;
  nfsRemessa: number;
}

// ---- Importação de pedidos JBS (PDF) ----

export interface StatusJbs {
  /** gerado: ligado pelo nº do pedido JBS ou Inst. Filial; provavel: mesma unidade e datas. */
  /** Pedido com duas instruções de datas próprias: informação, não pede atualização. */
  datas?: string[];
  tipo: 'gerado' | 'provavel' | 'pendente';
  numeros: string[];
  /** Pedidos já feitos cujo carro ou local de carregamento mudou no PDF novo. */
  mudancas?: string[];
  /** As mesmas mudanças por pedido, separadas por assunto, para a tela mostrar antes → depois. */
  alteracoes?: AlteracaoPedido[];
}

export type TipoAlteracao =
  | 'instfilial' | 'local' | 'carro' | 'motorista' | 'transportadora' | 'entregas' | 'embarque' | 'entrega' | 'produtos';

export interface ItemAlteracao {
  tipo: TipoAlteracao;
  rotulo: string;
  /** Valor do pedido já feito e o valor novo (troca simples). */
  antes?: string;
  depois?: string;
  /** Vários detalhes (entregas que faltam, produtos). */
  lista?: string[];
  /** Data ou local de um pedido que tem entregas de outra instrução: só muda com confirmação. */
  pedidoTodo?: boolean;
  texto: string;
}

/** O que o botão "Atualizar o pedido" mudou. */
export interface ResultadoAtualizacaoPedido {
  numero: string;
  trocas: { campo: string; de: string; para: string }[];
  avisos: string[];
}

export interface AlteracaoPedido {
  numero: string;
  itens: ItemAlteracao[];
}

export interface LinhaJbs {
  entrega: string;
  escala: string;
  pedidoJbs: string;
  operacao: number | null;
  representante: string;
  /** Só nas entregas de outro representante (ESC): quem recebe e a cidade, do PDF da JBS. */
  clienteFinal?: string;
  cidadeFinal?: string;
  cliente: string;
  destino: string;
  itens: string;
  peso: number;
  valor: number;
  situacao: string;
}

export interface EntregaJbs extends InfoJbs {
  cliente: string;
  destino: string;
  operacao: number;
  produtos: CloneProduto[];
  peso_manual?: number | null;
}

/** Pedido montado a partir do PDF, pronto para carregar no formulário. */
export interface PedidoJbs {
  /** Próximo nº da série; CHQ usa a faixa numérica de CXS. Vazio se não deu para calcular. */
  numero: string;
  unidade: string;
  sigla: string;
  instFilial: string;
  categoria: string;
  data_embarque: string;
  data_entrega: string;
  observacao: string;
  entregas: EntregaJbs[];
  avisos: string[];
  linhas: LinhaJbs[];
  status: StatusJbs;
}

export interface GrupoJbs extends PedidoJbs {
  rotulo: string;
}

export interface LinhaSolicitacao {
  escala: string;
  pedidoJbs: string;
  operacao: number;
  cliente: string;
  destino: string;
  itens: string;
  peso: number;
  valor: number;
  situacao: string;
  /** Itens sem cadastro: aparecem no quadro, mas ficam fora do peso e do valor. */
  foraDoCadastro: string[];
}

export interface InstrucaoRelatorioJbs extends InstrucaoJbs {
  linhas: LinhaSolicitacao[];
  pdfRecebido: boolean;
}

export interface InstrucaoJbs {
  unidade: string;
  instFilial: string;
  instrucao: string;
  dtInstrucao: string;
  embarque: string;
  entrega: string;
  pedidosJbs: string[];
  pedidosTexto: string;
  status: StatusJbs;
  /** PDF da instrução que chegou pelo Gmail (pasta do Drive); só na lista guardada. */
  recebido?: RecebidoJbs | null;
}

/** PDF de instrução recebido pelo Gmail. */
export interface RecebidoJbs {
  driveId: string;
  nome: string;
  /** ISO: quando o arquivo chegou à pasta. */
  recebidoEm: string;
  instrucao?: string;
  instFilial?: string;
  erro?: string;
}

export interface SituacaoDriveInstrucoes {
  configurado: boolean;
  sincronizando: boolean;
  erro: string | null;
  ultima: string | null;
}

export interface ListaInstrucoesJbs {
  instrucoes: InstrucaoJbs[];
  recebidosForaDaLista: RecebidoJbs[];
  recebidosComErro: RecebidoJbs[];
  drive: SituacaoDriveInstrucoes;
}

export interface IgnoradoJbs {
  pedidoJbs: string;
  operacao: number | null;
  terceiro: string;
  motivo: string;
}

export interface RelatorioJbs {
  total: number;
  grupos: GrupoJbs[];
  instrucoes: InstrucaoRelatorioJbs[];
  ignorados: IgnoradoJbs[];
  salvas: number;
  avisos: string[];
}

export interface InstrucaoMontadaJbs extends PedidoJbs {
  encontrado: true;
  instrucao: string;
  naLista: boolean;
}

/** Pedido montado na Montagem PÇS, para abrir no formulário de Novo pedido. */
export interface PedidoDaMontagem {
  titulo: string;
  /** Próximo nº da série PÇS no acompanhamento de cargas; vazio mantém o do formulário. */
  numero: string | null;
  /** Rota da montagem; quando é uma unidade, vira a unidade do pedido. */
  rota?: string | null;
  /** Datas ISO (AAAA-MM-DD). */
  data_embarque: string | null;
  data_entrega: string | null;
  entregas: CloneEntrega[];
}
