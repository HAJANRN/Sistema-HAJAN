import type { ItemCe } from './anomalias/ce';
import type { Marca } from './cargas/etapasProrrogacao';
import type { ItemSelo } from './cargas/selosProrrogacao';
import type { RegraCliente } from './montagem/regrasClientes';
import type { Sugestoes } from './cargas/textoSugestao';
import type { ProdutosDisponiveis, RespostaEstoque } from './vendas/estoque';
import type { VendaForm } from './vendas/venda';
import { avisarSessao, caminhoDaResposta, deveAvisarSessao } from './sessaoEvento.ts';
import type { Anomalia, Etapa } from './anomalias/regras';
import type {
  AnomalySaveResult,
  Attachment,
  AttachmentJob,
  DeliveryPatch,
  DeliveryStatus,
  EtaSettings,
  ImportStatus,
  Order,
  OrderPatch,
  Papel,
  DadosFormulario,
  LinhaProrrogacao,
  NovaProrrogacao,
  Prorrogacao,
  ArquivoPi,
  CarteiraPi,
} from './types';
import type {
  BaseEmissor,
  ClonePayload,
  EntregaForm,
  InstrucaoMontadaJbs,
  ResultadoAtualizacaoPedido,
  InstrucaoRelatorioJbs,
  ListaInstrucoesJbs,
  PedidoForm,
  SituacaoDriveInstrucoes,
  ProdutoForm,
  RelatorioJbs,
} from './emissor/tipos';

/** Cadastros Base: definição de campo vinda do servidor (GET /api/cadastros/campos). */
export interface CadastroCampo {
  nome: string;
  rotulo: string;
  tipo: 'texto' | 'codigo' | 'enum' | 'numero' | 'inteiro' | 'booleano' | 'data' | 'uf' | 'cnpj' | 'cpf' | 'placa' | 'ncm' | 'email' | 'emails' | 'ref';
  obrigatorio: boolean;
  opcoes?: { valor: string; rotulo: string }[];
  ref?: string;
  max?: number;
  min?: number;
}
export interface CadastroDefinicao {
  rotulo: string;
  campos: CadastroCampo[];
}
export type CadastroRegistro = {
  id: number;
  ativo: number;
  origem: 'manual' | 'importado';
  criado_em: string;
  atualizado_em: string;
  lojas?: CadastroRegistro[];
} & Record<string, unknown>;
export interface CadastroLista {
  total: number;
  pagina: number;
  limite: number;
  itens: CadastroRegistro[];
}

/** O servidor pode demorar ao gravar a anomalia no S:; 20 s evita marcar como offline sem motivo. */
const TIMEOUT_MS = 20_000;
const UPLOAD_TIMEOUT_MS = 120_000;

export type TipoCadastroPedido = 'cliente' | 'produto';
/** Cliente ou produto como as telas de pedido usam (pop-up "Cadastro"). */
export type CadastroDoPedido = { codigo: string; nome: string } & Record<string, string | number>;

export const attachmentUrl = (id: string) => `/api/attachments/${encodeURIComponent(id)}/raw`;

/** Pedido emitido pelo Emissor e registrado no banco unificado (tabela emissor_pedidos_semana). */
export interface EmissorPedido {
  numero: string;
  tipo: string;
  unidade: string;
  embarque: string | null;
  entrega: string | null;
  criadoEm: string | null;
  destinos: number;
  clientes: string[];
  /** Uma por destino do pedido; servidores antigos não mandam. */
  paradas?: { destino: string; cliente: string; cidade: string | null }[];
}

export interface EmissorLista {
  de: string;
  ate: string;
  total: number;
  pedidos: EmissorPedido[];
}


export interface CarteiraRegistro {
  nome: string;
  limite: number;
  saldoFinanceiro: number;
  saldoCarteira: number;
  saldoCredito: number;
  status: string;
}

export interface CarteiraMedia {
  mediaMensal6m: number;
  mediaSemana: number;
  statusCompra: string;
}

export type Carteira =
  | { disponivel: false }
  | {
      disponivel: true;
      data: string;
      registros: Record<string, CarteiraRegistro>;
      media: Record<string, CarteiraMedia>;
    };

export type Equipe = Exclude<Papel, 'operacao'>;

export interface UsuarioEquipe {
  id: number;
  usuario: string;
  nome: string;
  papel: Equipe;
  ativo: boolean;
  criadoEm: string;
  atualizadoEm: string;
}

export interface Notificacao {
  id: number;
  titulo: string;
  mensagem: string;
  rota: string | null;
  criadaEm: string;
  lida: boolean;
}

export interface ListaNotificacoes {
  itens: Notificacao[];
  naoLidas: number;
}

export interface PessoaChat {
  id: string;
  nome: string;
  papel: string;
}

export interface ConversaChat {
  id: number;
  pessoaId: string;
  pessoa: PessoaChat;
  atualizadaEm: string;
  ultimaMensagem: { texto: string; remetenteId: string; criadaEm: string } | null;
  naoLidas: number;
}

export interface MensagemChat {
  id: number;
  conversaId: number;
  remetenteId: string;
  remetenteNome: string;
  texto: string;
  criadaEm: string;
  lidaEm: string | null;
  anexo: { nome: string; tipo: string; bytes: number; url: string } | null;
}

export interface ListaConversasChat {
  conversas: ConversaChat[];
}

export interface RegistroAtividade {
  id: number;
  quando: string;
  quem: string;
  papel: string;
  metodo: string;
  caminho: string;
  status: number;
  ip: string | null;
  ms: number | null;
}

export interface DestinatariosEmail {
  para: string[];
  cc: string[];
}

export interface EmissaoResultado {
  ok: boolean;
  pedido: {
    categorias: string;
    pesoTotal: number;
    valor: number;
    veiculo: string;
    entregas: number;
    nfsRemessa: number;
    registradoNoHistorico: boolean;
    /** Só em pedido de carne com osso: data prevista por parada, para o e-mail. */
    previsao?: { cliente: string; cidade: string; data: string; kg: number | null }[];
  };
  arquivo: string;
  salvoEm: string[];
  download: string;
  avisos: string[];
  /** Preenchido quando o pedido substituiu um anterior. */
  correcao?: Pick<CorrecaoPedido, 'mudancas' | 'cartao'> | null;
}

export interface CorrecaoPedido {
  numero: string;
  categoria: string;
  corrigidoEm: string;
  mudancas: string[];
  cartao: boolean;
}

/** Nota fiscal guardada a partir da pasta do Google Drive (GET /api/notas). */
export interface NotaDrive {
  chave: string;
  numero: string;
  serie: string;
  casamento: string | null;
  instFilial: string | null;
  emissao: string | null;
  natureza: string | null;
  destinatario: string | null;
  documento: string | null;
  cidade: string | null;
  uf: string | null;
  valor: number | null;
  pesoLiquido: number | null;
  pesoBruto: number | null;
  placa: string | null;
  situacao: string | null;
  temXml: boolean;
  temPdf: boolean;
}

export interface NotaDuplicata {
  numero: string | null;
  vencimento: string | null;
  valor: number | null;
}

export interface TitulosDaNota {
  chave: string;
  numero: string;
  valor: number | null;
  duplicatas: NotaDuplicata[];
}

/**
 * Corpo de `POST /api/emissor/pedidos`: o `PedidoForm` sem os ids locais da tela,
 * que é exatamente o que `paraPayloadApi` devolve (o envelope não muda). Aceita
 * também um `PedidoForm` inteiro, porque ali só há campos a mais. `categoria` é
 * opcional: ausente significa "herdada do catálogo", resolvida pelo servidor.
 */
export type PedidoEnvio = Omit<PedidoForm, 'entregas'> & {
  /** Confirmado pelo operador: regravar o pedido que já tem esse número. */
  substituir?: boolean;
  /** Lote: recusar se a instrução já tiver pedido. */
  semDuplicar?: boolean;
  /** Confirmado pelo operador: emitir mesmo com a instrução já tendo pedido. */
  emitirMesmoAssim?: boolean;
  entregas: Array<
    Omit<EntregaForm, 'id' | 'produtos'> & {
      produtos: Array<Omit<ProdutoForm, 'id' | 'categoria'> & { categoria?: string }>;
    }
  >;
};

/**
 * Mensagem quando o endereço responde, mas não é o servidor do sistema: por exemplo a página
 * publicada no Firebase Hosting sem a API ligada, que devolve o próprio HTML no lugar dos dados.
 */
export const SEM_SERVIDOR =
  'O servidor do sistema não está disponível por este endereço. Use o endereço do escritório.';

const ehJson = (response: Response) =>
  (response.headers.get('content-type') ?? '').toLowerCase().includes('application/json');

/** Lê a resposta da API; HTML ou outro conteúdo no lugar do JSON vira a mensagem acima. */
async function lerResposta<T>(response: Response): Promise<T> {
  if (!ehJson(response)) throw new Error(SEM_SERVIDOR);
  if (!response.ok) {
    const body = await response.json().catch(() => null);
    if (deveAvisarSessao(response.status, body?.codigo, caminhoDaResposta(response))) avisarSessao();
    throw new Error(body?.error ?? `falha na comunicação (${response.status})`);
  }
  return (await response.json()) as T;
}

/** PDF no corpo da requisição (sem multipart): o servidor lê o arquivo inteiro. */
async function requestPdf<T>(path: string, arquivo: File, extras: Record<string, string> = {}): Promise<T> {
  const response = await fetch(path, {
    method: 'POST',
    body: arquivo,
    headers: { 'Content-Type': 'application/pdf', ...extras },
    signal: AbortSignal.timeout(UPLOAD_TIMEOUT_MS),
  });
  return lerResposta<T>(response);
}

/** Manda um PDF e recebe outro de volta; o erro vem em JSON, como nas demais rotas. */
async function pdfPorPdf(path: string, arquivo: File): Promise<Blob> {
  const response = await fetch(path, {
    method: 'POST',
    body: arquivo,
    headers: { 'Content-Type': 'application/pdf' },
    signal: AbortSignal.timeout(UPLOAD_TIMEOUT_MS),
  });
  if (!response.ok) return lerResposta<Blob>(response);
  return response.blob();
}

/** Vários arquivos num formulário; o navegador define o Content-Type com o separador. */
async function requestArquivos<T>(path: string, arquivos: File[]): Promise<T> {
  const corpo = new FormData();
  for (const arquivo of arquivos) corpo.append('arquivos', arquivo);
  const response = await fetch(path, { method: 'POST', body: corpo, signal: AbortSignal.timeout(UPLOAD_TIMEOUT_MS) });
  return lerResposta<T>(response);
}

/** Planilha do Excel no corpo da requisição (sem multipart), como o PDF acima. */
export async function requestPlanilha<T>(path: string, arquivo: File, metodo: 'POST' | 'PUT' = 'POST'): Promise<T> {
  const response = await fetch(path, {
    method: metodo,
    body: arquivo,
    headers: { 'Content-Type': 'application/octet-stream' },
    signal: AbortSignal.timeout(UPLOAD_TIMEOUT_MS),
  });
  return lerResposta<T>(response);
}

/** Nome do anexo no Content-Disposition (`filename*=UTF-8''...`), com reserva para um nome fixo. */
function nomeDoAnexo(response: Response): string {
  const cabecalho = response.headers.get('content-disposition') ?? '';
  const utf8 = /filename\*=UTF-8''([^;]+)/i.exec(cabecalho)?.[1];
  try {
    return utf8 ? decodeURIComponent(utf8) : 'formulario-prorrogacao.xlsx';
  } catch {
    return 'formulario-prorrogacao.xlsx';
  }
}

/** Formulário preenchido: o servidor devolve a planilha pronta (não JSON). */
export async function baixarPlanilhaPronta(caminho: string, dados: unknown): Promise<{ blob: Blob; nome: string }> {
  const response = await fetch(caminho, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(dados),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!response.ok) return lerResposta<never>(response);
  if (!(response.headers.get('content-type') ?? '').includes('spreadsheetml')) throw new Error(SEM_SERVIDOR);
  return { blob: await response.blob(), nome: nomeDoAnexo(response) };
}

export async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const limite = AbortSignal.timeout(TIMEOUT_MS);
  const response = await fetch(path, {
    ...init,
    // Quem chama pode cancelar (StrictMode, troca de tela); o timeout vale junto.
    signal: init?.signal ? AbortSignal.any([init.signal, limite]) : limite,
    headers: { 'Content-Type': 'application/json', ...(init?.headers ?? {}) },
  });
  return lerResposta<T>(response);
}

export interface ResumoHistorico {
  novos: string[];
  jaExistem: string[];
  /** Já estavam no sistema, mas faltava o resumo ou os dados de clonagem. */
  completados: string[];
  conflitos: string[];
  invalidos: string[];
  instrucoes: number;
  importado: boolean;
}

export interface LojaPcs {
  chave: string;
  nome: string;
  cidade: string | null;
  uf: string | null;
  codigo: string | null;
  vezes: number;
  ultimo_embarque: string | null;
  rotas: Record<string, number>;
  escritorio: boolean;
  posicao_media: number | null;
  peso_medio_kg: number | null;
  notas_com_peso: number;
}

export interface FaturadoComoPcs {
  id: string;
  codigo: string | null;
  nome: string;
  cargas: number;
  peso_medio_kg: number | null;
  ultimo_embarque: string | null;
  lojas: string[];
}

export interface GrupoPcs {
  id: number;
  nome: string;
  cor: string | null;
  lojas: LojaPcs[];
}

export interface SugestaoGrupoPcs {
  marca: string;
  tipo: 'marca' | 'faturamento';
  nome: string;
  motivo: string;
  lojas: LojaPcs[];
  vezes: number;
}

export interface PanoramaPcs {
  limite_bitruck_kg: number;
  lojas: LojaPcs[];
  faturados: FaturadoComoPcs[];
  grupos: GrupoPcs[];
  sugestoes: SugestaoGrupoPcs[];
  /** Restrições de clientes (ponta de agulha sem fralda e quantidade fixa). */
  regras: RegraCliente[];
  rotas: { rota: string; pedidos: number; ultimo: string | null }[];
  pedidos: { id: string; numero: number; rota: string; embarque: string | null; entrega: string | null; placa: string | null }[];
  /** Próximo nº da série PÇS (acompanhamento de cargas). */
  proximo_numero_pcs: string | null;
  /** Cliente já escolhido para cada loja nas montagens salvas. */
  cliente_por_loja?: Record<string, string>;
  /** Último cliente de faturamento (operação 3) de cada cliente de remessa, pelos pedidos emitidos. */
  faturamento_anterior: Record<string, { cliente: string; numero: string; data: string }>;
  /** Último preço dos pedidos emitidos: por cliente (código ou nome) e produto, e só por produto. */
  precos: {
    porCliente: Record<string, Record<string, PrecoAnteriorPcs>>;
    porProduto: Record<string, PrecoAnteriorPcs>;
  };
  /** Produtos PÇS da última entrega de cada loja (chave do cliente), pelos pedidos emitidos. */
  costume: Record<string, { codigos: string[]; numero: string; data: string }>;
  /** Unidades ativas do cadastro, com cidade/UF: saída da carga para ordenar a entrega. */
  unidades?: { sigla: string; nome: string; cidade: string | null; uf: string | null }[];
}

export interface ParadaPcs {
  chave: string;
  nome: string;
  cidade: string | null;
  uf: string | null;
  kg: number | null;
  origem_kg?: 'nota' | 'media' | 'rateio' | 'manual' | 'produtos' | null;
  rateio_de?: string;
  grupo_id: number | null;
  /** Cliente do cadastro do Emissor que vai no pedido (nome com o código). */
  cliente?: string | null;
  /** Operação 3: cliente faturado; a loja vira o cliente da remessa. Vazio = operação 9. */
  faturamento?: string | null;
  produtos?: ProdutoParadaPcs[];
}

export interface ProdutoParadaPcs {
  codigo: string;
  descricao: string;
  qtd: number;
  unidade: string;
  /** Peso por unidade (kg); 1 para produto vendido em kg. */
  peso: number;
  /** Preço por kg, como no pedido. */
  preco: number;
}

export interface PrecoAnteriorPcs {
  preco: number;
  numero: string;
  data: string;
}

export interface MontagemPcs {
  id: number | null;
  titulo: string;
  rota: string | null;
  data_embarque: string | null;
  data_entrega: string | null;
  capacidade_kg: number | null;
  paradas: ParadaPcs[];
  pedido_id: string | null;
  placa?: string | null;
  kg_faturado?: number | null;
  faturado_sem_loja?: { nome: string; codigo: string | null; kg: number }[];
  atualizado_em?: string;
}

export interface VendaJbsResumo {
  id: number;
  embarque: string;
  empresa: string;
  pedido_mae: string;
  vendedor: string;
  clientes: number;
  produtos: number;
  total_qtd: number;
  criado_em: string;
  atualizado_em: string;
}

export type VendaJbs = Omit<VendaJbsResumo, 'clientes' | 'produtos'> & Pick<VendaForm, 'clientes' | 'itens'>;

/** Campos que a ficha de anomalia envia (criar usa também `chave_nf` da NF escolhida). */
export type AnomaliaEnvio = Partial<
  Omit<Anomalia, 'id' | 'etapa' | 'datas' | 'motivo_cancelamento' | 'criado_em'>
> & { chave_nf?: string };

/** Prazos em horas por etapa (null = sem prazo) e dias de alerta do título. */
export type AnomaliaPrazos = Partial<Record<Etapa, number | null>> & { alerta_titulo_dias: number };

/** Placas, transportadoras e motoristas das notas de uma Inst. Filial (GET /api/notas/transporte). */
export interface TransporteNotas {
  placas: string[];
  transportadoras: string[];
  motoristas: string[];
}

/** Carga do histórico, montada das notas da mesma Inst. Filial (GET /api/notas/cargas). */
export interface NotaSemPedido {
  chave: string;
  numero: string;
  casamento: string | null;
  natureza: string | null;
  inst_filial: string | null;
  emissao: string | null;
  destinatario: string | null;
  cidade: string | null;
  uf: string | null;
  valor: number | null;
  peso_liquido: number | null;
}

export interface VinculoManual {
  casamento: string;
  numero: number;
  destinatario: string | null;
  valor: number | null;
  natureza: string | null;
}

/** Cargas de caixaria sem pedido, juntas por instrução. */
type ItemImportado = { ce: string; nf: string; cliente: string; motivo?: string };
export type ResumoImportacao = { criar: ItemImportado[]; completar: ItemImportado[]; ignorar: ItemImportado[] };

/** Estado da varredura única das CEs dos últimos dias (Administração e TI). */
export interface VarreduraCes {
  rodando: boolean;
  iniciadaEm: string | null;
  terminouEm: string | null;
  dias: number | null;
  lidas: number | null;
  avancadas: number | null;
  erro: string | null;
}

export interface CargaCaixariaSemPedido {
  instrucao: string;
  filiais: { instFilial: string; unidade: string }[];
  data: string | null;
  notas: NotaSemPedido[];
  kg: number;
  valor: number;
  clientes: string[];
  /** Veio só do relatório de faturamento: a instrução fechada ainda não chegou. */
  semInstrucaoFechada?: boolean;
}

export interface CargaSemPedido {
  instFilial: string | null;
  data: string | null;
  notas: NotaSemPedido[];
  kg: number;
  valor: number;
  clientes: string[];
}

export interface CargaHistorico {
  instFilial: string;
  instrucao: string | null;
  data: string;
  placas: string[];
  transportadoras: string[];
  motoristas: string[];
  notas: number;
  clientes: number;
  kg: number;
  valor: number;
}

export interface AnomaliaArquivo {
  id: string;
  name: string;
  mime: string;
  bytes: number;
}

/** Nota sugerida na busca de NF da anomalia (GET /api/anomalias/notas). */
export interface AnomaliaNotaBusca {
  itens?: ItemCe[];
  valores?: Record<string, number>;
  chave: string;
  numero: string;
  destinatario: string | null;
  inst_filial: string | null;
  valor: number | null;
  peso_liquido: number | null;
  placa: string | null;
  emissao: string | null;
}

export interface AnomaliaFiltros {
  etapa?: string;
  tipo?: string;
  q?: string;
}

export const api = {
  orders: (from: string, to: string, revision?: number) =>
    request<{ orders?: Order[]; revision: number; unchanged?: boolean }>(
      `/api/orders?from=${from}&to=${to}${revision ? `&revision=${revision}` : ''}`,
    ),
  order: (id: string) => request<Order>(`/api/orders/${id}`),
  marcarDadosFaturamento: (id: string) =>
    request<Order>(`/api/orders/${encodeURIComponent(id)}/dados-faturamento`, { method: 'POST' }),
  patchOrder: (id: string, patch: OrderPatch) =>
    request<{
      id: string;
      plates: string | null;
      branchInstruction: string | null;
      listNote?: string | null;
      history?: string | null;
      deliveryDate: string | null;
    }>(
      `/api/orders/${id}`,
      { method: 'PATCH', body: JSON.stringify(patch) },
    ),
  status: () => request<ImportStatus>('/api/status'),
  session: () =>
    request<{ role: Papel; senhaDefinida: boolean; acesso?: 'senha' | 'firebase'; revision: number; trocarSenha?: boolean }>(
      '/api/sessao',
    ),
  entrarFirebase: (idToken: string) =>
    request<{ role: Papel }>('/api/entrada-firebase', {
      method: 'POST',
      body: JSON.stringify({ idToken }),
    }),
  entrar: (usuario: string, senha: string) =>
    request<{ role: Papel; trocarSenha?: boolean }>('/api/entrada', {
      method: 'POST',
      body: JSON.stringify({ usuario, senha }),
    }),
  sair: () => request<{ role: Papel }>('/api/saida', { method: 'POST' }),
  salvarSenha: (senha: string, usuario = 'admin') =>
    request<{ role: Papel }>('/api/senha', {
      method: 'POST',
      body: JSON.stringify({ usuario, senha }),
    }),
  reiniciarServidor: () =>
    request<{ reiniciando: boolean }>('/api/servidor/reiniciar', { method: 'POST' }),
  uploadAttachment: (job: AttachmentJob, onProgress?: (percent: number) => void) =>
    new Promise<{ attachment: Attachment; summary: Attachment }>((resolve, reject) => {
      const route = `/api/orders/${encodeURIComponent(job.orderId)}/deliveries/${job.seq}/attachments?name=${encodeURIComponent(job.name)}`;
      const xhr = new XMLHttpRequest();
      xhr.open('POST', route);
      xhr.setRequestHeader('Content-Type', job.mime || 'application/octet-stream');
      xhr.timeout = UPLOAD_TIMEOUT_MS;
      xhr.upload.onprogress = (event) => {
        if (event.lengthComputable) onProgress?.(Math.round((event.loaded / event.total) * 100));
      };
      xhr.onload = () => {
        let body: { error?: string } & Record<string, unknown> = {};
        try {
          body = JSON.parse(xhr.responseText);
        } catch {
          // resposta sem JSON: usa a mensagem padrão abaixo
        }
        if (xhr.status >= 200 && xhr.status < 300) {
          resolve(body as unknown as { attachment: Attachment; summary: Attachment });
        } else {
          reject(new Error(body.error ?? `falha no envio (${xhr.status})`));
        }
      };
      xhr.onerror = () => reject(new TypeError('sem conexão com o servidor'));
      xhr.ontimeout = () => reject(new Error('o envio demorou demais'));
      xhr.send(job.blob);
    }),
  deleteAttachment: (id: string) =>
    request<{ removed: boolean; summary?: Attachment }>(
      `/api/attachments/${encodeURIComponent(id)}`,
      { method: 'DELETE' },
    ),
  saveAnomaly: (orderId: string, seq: number) =>
    request<AnomalySaveResult>(
      `/api/orders/${encodeURIComponent(orderId)}/deliveries/${seq}/anomalia/salvar`,
      { method: 'POST' },
    ),
  settings: () => request<EtaSettings>('/api/settings'),
  saveSettings: (settings: EtaSettings) =>
    request<EtaSettings>('/api/settings', {
      method: 'PUT',
      body: JSON.stringify(settings),
    }),
  rescan: (force = false) =>
    request<{ started: boolean }>(`/api/rescan${force ? '?force=1' : ''}`, {
      method: 'POST',
    }),
  setDeliveryStatus: (orderId: string, seq: number, patch: DeliveryPatch) =>
    request<{
      orderId: string;
      seq: number;
      status: DeliveryStatus;
      advanced: number | null;
    }>(`/api/orders/${orderId}/deliveries/${seq}`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    }),
  baixarPdfDoPedido: async (numero: string, categoria: string, sigla: string, embarque: string): Promise<void> => {
    const linha = new URLSearchParams({ categoria, sigla, embarque });
    const resposta = await fetch(`/api/emissor/pedidos/${encodeURIComponent(numero)}/pdf?${linha}`, {
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!resposta.ok) await lerResposta(resposta);
    const nome = /filename\*=UTF-8''([^;]+)/i.exec(resposta.headers.get('content-disposition') ?? '')?.[1];
    const url = URL.createObjectURL(await resposta.blob());
    const link = document.createElement('a');
    link.href = url;
    link.download = nome ? decodeURIComponent(nome) : `Pedido ${numero}.pdf`;
    link.click();
    URL.revokeObjectURL(url);
  },
  emissorPedidos: (de: string, ate: string) =>
    request<EmissorLista>(
      `/api/emissor/pedidos?de=${encodeURIComponent(de)}&ate=${encodeURIComponent(ate)}`,
    ),
  emissorBase: (signal?: AbortSignal) => request<BaseEmissor>('/api/emissor/base', { signal }),
  emissorBaseVersao: () => request<{ versao: string }>('/api/emissor/base/versao'),
  emissorCarteira: () => request<Carteira>('/api/emissor/carteira'),
  correcoesDePedidos: () => request<{ correcoes: CorrecaoPedido[] }>('/api/emissor/correcoes'),
  emissorClone: (numero: string, tipo: string) =>
    request<{
      encontrado: boolean;
      fonte?: 'banco' | 'rede';
      payload?: ClonePayload;
      outroTipo?: string;
    }>(`/api/emissor/clones/${encodeURIComponent(numero)}?tipo=${encodeURIComponent(tipo)}`),
  usuarios: () => request<UsuarioEquipe[]>('/api/usuarios'),
  usuarioCriar: (dados: { usuario: string; nome: string; senha: string; papel: Equipe }) =>
    request<UsuarioEquipe>('/api/usuarios', { method: 'POST', body: JSON.stringify(dados) }),
  notificacoes: () => request<ListaNotificacoes>('/api/notificacoes'),
  marcarNotificacoesLidas: (ids: number[] | null) =>
    request<ListaNotificacoes>('/api/notificacoes/lidas', { method: 'POST', body: JSON.stringify({ ids }) }),
  chatPessoas: () => request<{ atual: PessoaChat; pessoas: PessoaChat[] }>('/api/chat/pessoas'),
  chatConversas: () => request<ListaConversasChat>('/api/chat/conversas'),
  chatAbrirConversa: (pessoaId: string) =>
    request<{ id: number; pessoa: PessoaChat; mensagens: MensagemChat[] }>('/api/chat/conversas', {
      method: 'POST',
      body: JSON.stringify({ pessoaId }),
    }),
  chatMensagens: (conversaId: number, busca = '') => {
    const query = busca ? `?busca=${encodeURIComponent(busca)}` : '';
    return request<{ mensagens: MensagemChat[] }>(`/api/chat/conversas/${conversaId}/mensagens${query}`);
  },
  chatEnviarMensagem: (conversaId: number, texto: string) =>
    request<{ mensagem: MensagemChat }>(`/api/chat/conversas/${conversaId}/mensagens`, {
      method: 'POST',
      body: JSON.stringify({ texto }),
    }),
  chatEnviarAnexo: async (conversaId: number, arquivo: File, texto = '') => {
    const query = new URLSearchParams({ nome: arquivo.name });
    if (texto) query.set('texto', texto);
    const response = await fetch(`/api/chat/conversas/${conversaId}/anexos?${query}`, {
      method: 'POST',
      body: arquivo,
      headers: {
        'Content-Type': 'application/octet-stream',
        'X-File-Type': arquivo.type || 'application/octet-stream',
      },
      signal: AbortSignal.timeout(UPLOAD_TIMEOUT_MS),
    });
    return lerResposta<{ mensagem: MensagemChat }>(response);
  },
  chatDigitando: (conversaId: number, digitando: boolean) =>
    request<{ ok: boolean }>(`/api/chat/conversas/${conversaId}/digitando`, {
      method: 'POST',
      body: JSON.stringify({ digitando }),
    }),
  chatQuemDigita: (conversaId: number) =>
    request<{ pessoas: string[] }>(`/api/chat/conversas/${conversaId}/digitando`),
  registro: (filtro: { depois?: number; antes?: number; equipe?: string; texto?: string }) => {
    const busca = new URLSearchParams();
    for (const [chave, valor] of Object.entries(filtro)) if (valor) busca.set(chave, String(valor));
    return request<{ itens: RegistroAtividade[] }>(`/api/registro?${busca}`);
  },
  trocarMinhaSenha: (atual: string, nova: string) =>
    request<{ ok: boolean }>('/api/minha-senha', { method: 'POST', body: JSON.stringify({ atual, nova }) }),
  encerrarOutrasSessoes: () => request<{ encerradas: number }>('/api/sessoes/encerrar-outras', { method: 'POST' }),
  encerrarSessoesDe: (id: number) =>
    request<{ encerradas: number }>(`/api/usuarios/${id}/encerrar-sessoes`, { method: 'POST' }),
  usuarioAtualizar: (id: number, dados: Partial<{ nome: string; senha: string; papel: Equipe; ativo: boolean }>) =>
    request<UsuarioEquipe>(`/api/usuarios/${id}`, { method: 'PATCH', body: JSON.stringify(dados) }),
  emailCarro: () => request<DestinatariosEmail>('/api/emissor/email-carro'),
  salvarEmailCarro: (dados: { para: string; cc: string }) =>
    request<DestinatariosEmail>('/api/emissor/email-carro', { method: 'PUT', body: JSON.stringify(dados) }),
  cadastroDoPedido: (tipo: TipoCadastroPedido, codigo: string) =>
    request<CadastroDoPedido>(`/api/gestao/cadastro/${tipo}/${encodeURIComponent(codigo)}`),
  salvarCadastroDoPedido: (tipo: TipoCadastroPedido, codigo: string, dados: Record<string, string>) =>
    request<CadastroDoPedido>(`/api/gestao/cadastro/${tipo}/${encodeURIComponent(codigo)}`, {
      method: 'PATCH',
      body: JSON.stringify(dados),
    }),
  renumerarEmitido: (numero: string, categoria: string, novo: string) =>
    request<{ numero: string; avisos: string[] }>(`/api/gestao/emitidos/${encodeURIComponent(numero)}/${encodeURIComponent(categoria)}`, {
      method: 'PATCH',
      body: JSON.stringify({ numero: novo }),
    }),
  excluirEmitido: (numero: string, categoria: string) =>
    request<{ numero: string; avisos: string[] }>(`/api/gestao/emitidos/${encodeURIComponent(numero)}/${encodeURIComponent(categoria)}`, { method: 'DELETE' }),
  renumerarCarga: (id: string, numero: string) =>
    request<{ id: string; numero: number }>(`/api/gestao/cargas/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify({ numero }),
    }),
  excluirCarga: (id: string) => request<{ numero: number }>(`/api/gestao/cargas/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  emitirPedido: (corpo: PedidoEnvio) =>
    request<EmissaoResultado>('/api/emissor/pedidos', {
      method: 'POST',
      body: JSON.stringify(corpo),
    }),
  emissorJbsRelatorio: (arquivo: File) => requestPdf<RelatorioJbs>('/api/emissor/jbs/relatorio', arquivo),
  emissorJbsInstrucao: async (arquivo: File) => {
    // primeiro move o cliente que mudou de carro; se falhar, a prévia segue (a próxima leitura tenta de novo)
    const trocas = await requestPdf<{ avisos: string[] }>('/api/emissor/jbs/instrucao/trocas', arquivo).catch(() => ({ avisos: [] as string[] }));
    const previa = await requestPdf<{ encontrado: boolean; montadas: InstrucaoMontadaJbs[]; avisos: string[] }>('/api/emissor/jbs/instrucao', arquivo);
    return { ...previa, avisos: [...trocas.avisos, ...previa.avisos] };
  },
  emissorJbsInstrucoes: () => request<ListaInstrucoesJbs>('/api/emissor/jbs/instrucoes'),
  emissorJbsSolicitacaoPdf: async (data: string, grupos: InstrucaoRelatorioJbs[]): Promise<void> => {
    const resposta = await fetch('/api/emissor/jbs/solicitacao', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      // só o que o PDF desenha: a situação e os demais campos da lista ficam de fora
      body: JSON.stringify({
        data,
        grupos: grupos.map(({ instFilial, instrucao, unidade, embarque, entrega, linhas }) => ({
          instFilial, instrucao, unidade, embarque, entrega, linhas,
        })),
      }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!resposta.ok) await lerResposta(resposta);
    const url = URL.createObjectURL(await resposta.blob());
    const link = document.createElement('a');
    link.href = url;
    link.download = `Cargas solicitadas ${data.split('-').reverse().join('.')}.pdf`;
    link.click();
    URL.revokeObjectURL(url);
  },
  emissorJbsInstrucaoRecebida: (driveId: string, instrucao: string, instFilial: string) =>
    request<InstrucaoMontadaJbs>(
      `/api/emissor/jbs/instrucao-recebida/${encodeURIComponent(driveId)}?${new URLSearchParams({ instrucao, instFilial })}`,
    ),
  /** Leva ao pedido já feito o que a instrução da JBS trouxe de novo (carro, Inst. Filial, datas, produtos, entregas). */
  /** O mesmo botão, a partir de uma carga do relatório "Pedido Comercial". */
  emissorJbsAtualizarPelaCarga: (numero: string, relatorio: File, grupo: string, pedidoTodo = false) =>
    requestPdf<ResultadoAtualizacaoPedido>(`/api/emissor/jbs/atualizar-pedido?${new URLSearchParams({ numero, grupo, ...(pedidoTodo ? { datas: 'pedido' } : {}) })}`, relatorio),
  emissorJbsAtualizarPedido: async (
    numero: string,
    instrucao: string,
    instFilial: string,
    origem: { arquivo: File } | { driveId: string },
    pedidoTodo = false,
  ) => {
    const consulta = new URLSearchParams({ numero, instrucao, instFilial, ...('driveId' in origem ? { driveId: origem.driveId } : {}), ...(pedidoTodo ? { datas: 'pedido' } : {}) });
    const caminho = `/api/emissor/jbs/atualizar-pedido?${consulta}`;
    if ('arquivo' in origem) return requestPdf<ResultadoAtualizacaoPedido>(caminho, origem.arquivo);
    return request<ResultadoAtualizacaoPedido>(caminho, { method: 'POST' });
  },
  emissorJbsSincronizarInstrucoes: () =>
    request<{ ok: boolean; emAndamento: boolean; drive: SituacaoDriveInstrucoes }>(
      '/api/emissor/jbs/sincronizar-instrucoes',
      { method: 'POST' },
    ),
  notasDoPedido: (casamentos: string[], instFiliais: string[], signal?: AbortSignal) =>
    request<{ configurado: boolean; notas: NotaDrive[] }>(
      `/api/notas?nf=${encodeURIComponent(casamentos.join(","))}&inst=${encodeURIComponent(instFiliais.join(","))}`,
      { signal },
    ),
  titulosDaNota: (chave: string, signal?: AbortSignal) =>
    request<TitulosDaNota>(`/api/notas/${encodeURIComponent(chave)}/titulos`, { signal }),
  cadastrosCampos: () => request<Record<string, CadastroDefinicao>>('/api/cadastros/campos'),
  cadastrosResumo: () => request<Record<string, number>>('/api/cadastros/resumo'),
  emissorImportarHistorico: (arquivos: File[], confirmar: boolean) =>
    requestArquivos<ResumoHistorico>(`/api/emissor/importar/historico${confirmar ? '?confirmar=1' : ''}`, arquivos),
  cadastrosImportar: () =>
    request<{ acrescentados: Record<string, number>; atualizados: number; resumo: Record<string, number> }>('/api/cadastros/importar', {
      method: 'POST',
    }),
  prorrogacoesDoPedido: (tipo: string, numero: string | number, rota: string) =>
    request<{ itens: Prorrogacao[]; marca: Marca | null; linhas: LinhaProrrogacao[] }>(`/api/prorrogacoes?${new URLSearchParams({ tipo, numero: String(numero), rota })}`),
  marcarEtapaProrrogacao: (dados: { tipo: string; numero: string; rota: string; linha: number; feitas: number }) =>
    request<{ ok: boolean }>('/api/prorrogacoes/etapa', { method: 'POST', body: JSON.stringify(dados) }),
  registrarProrrogacao: (dados: NovaProrrogacao) =>
    request<Prorrogacao>('/api/prorrogacoes', { method: 'POST', body: JSON.stringify(dados) }),
  marcarProrrogacaoRespondida: (id: number) => request<Prorrogacao>(`/api/prorrogacoes/${id}/respondida`, { method: 'POST' }),
  cancelarProrrogacao: (id: number) => request<Prorrogacao>(`/api/prorrogacoes/${id}/cancelar`, { method: 'POST' }),
  selosProrrogacao: () =>
    request<{ itens: ItemSelo[]; importadaEm: string | null; podeImportar: boolean }>('/api/prorrogacoes/selos'),
  concluirProrrogacao: (pedido: { tipo: string; numero: string; rota: string; linha?: number }) =>
    request<{ ok: boolean }>('/api/prorrogacoes/concluir', { method: 'POST', body: JSON.stringify(pedido) }),
  importarDevolucoes: (arquivo: File) =>
    requestPlanilha<{ total: number; semLigacao: number }>('/api/prorrogacoes/planilha', arquivo, 'PUT'),
  estadoModeloFormulario: () => request<{ existe: boolean; podeEnviar: boolean }>('/api/prorrogacoes/formulario/modelo'),
  enviarModeloFormulario: (arquivo: File) =>
    requestPlanilha<{ existe: boolean }>('/api/prorrogacoes/formulario/modelo', arquivo, 'PUT'),
  baixarFormulario: (dados: DadosFormulario) => baixarPlanilhaPronta('/api/prorrogacoes/formulario', dados),
  estadoLeitorGmail: () =>
    request<{ ligado: boolean; ultimaVerificacao: string | null; ultimoErro: string | null }>('/api/prorrogacoes/leitor'),
  cadastrosListar: (
    entidade: string,
    params: { q?: string; ativos?: 'sim' | 'nao' | 'todos'; pagina?: number; limite?: number; [filtro: string]: string | number | undefined },
    signal?: AbortSignal,
  ) => {
    const busca = new URLSearchParams();
    for (const [chave, valor] of Object.entries(params)) if (valor !== undefined && valor !== '') busca.set(chave, String(valor));
    return request<CadastroLista>(`/api/cadastros/${entidade}?${busca}`, { signal });
  },
  cadastroObter: (entidade: string, id: number) => request<CadastroRegistro>(`/api/cadastros/${entidade}/${id}`),
  cadastroCriar: (entidade: string, dados: Record<string, unknown>) =>
    request<CadastroRegistro>(`/api/cadastros/${entidade}`, { method: 'POST', body: JSON.stringify(dados) }),
  cadastroAtualizar: (entidade: string, id: number, dados: Record<string, unknown>) =>
    request<CadastroRegistro>(`/api/cadastros/${entidade}/${id}`, { method: 'PATCH', body: JSON.stringify(dados) }),
  cadastroInativar: (entidade: string, id: number) =>
    request<CadastroRegistro>(`/api/cadastros/${entidade}/${id}`, { method: 'DELETE' }),
  montagemPcs: () => request<PanoramaPcs>('/api/montagem-pcs'),
  montagemPcsProximoNumero: () => request<{ numero: string | null }>('/api/montagem-pcs/proximo-numero'),
  montagemPcsGrupoSalvar: (dados: { nome: string; cor?: string | null; lojas: { chave: string; nome: string }[] }, id?: number) =>
    request<{ id: number }>(id ? `/api/montagem-pcs/grupos/${id}` : '/api/montagem-pcs/grupos', {
      method: id ? 'PUT' : 'POST',
      body: JSON.stringify(dados),
    }),
  montagemPcsGrupoRemover: (id: number) => request<{ ok: boolean }>(`/api/montagem-pcs/grupos/${id}`, { method: 'DELETE' }),
  montagemPcsRegraSalvar: (dados: Omit<RegraCliente, 'id' | 'atualizadoPor' | 'atualizadoEm'>, id?: number) =>
    request<RegraCliente>(id ? `/api/montagem-pcs/regras/${id}` : '/api/montagem-pcs/regras', {
      method: id ? 'PUT' : 'POST',
      body: JSON.stringify(dados),
    }),
  montagemPcsRegraApagar: (id: number) => request<{ ok: boolean }>(`/api/montagem-pcs/regras/${id}`, { method: 'DELETE' }),
  montagemPcsDescartar: (marca: string) =>
    request<{ ok: boolean }>('/api/montagem-pcs/sugestoes/descartar', { method: 'POST', body: JSON.stringify({ marca }) }),
  montagemPcsPedido: (id: string) => request<MontagemPcs>(`/api/montagem-pcs/pedido/${encodeURIComponent(id)}`),
  montagemPcsListar: () => request<MontagemPcs[]>('/api/montagem-pcs/montagens'),
  montagemPcsSalvar: (dados: MontagemPcs) =>
    request<MontagemPcs>(dados.id ? `/api/montagem-pcs/montagens/${dados.id}` : '/api/montagem-pcs/montagens', {
      method: dados.id ? 'PUT' : 'POST',
      body: JSON.stringify(dados),
    }),
  montagemPcsApagar: (id: number) => request<{ ok: boolean }>(`/api/montagem-pcs/montagens/${id}`, { method: 'DELETE' }),
  estoque: (filtro: Partial<{ data: string; unidade: string; temperatura: string }> = {}) =>
    request<RespostaEstoque>(`/api/estoque?${new URLSearchParams(Object.entries(filtro).filter(([, v]) => v) as [string, string][])}`),
  estoqueDisponivel: (filtro: Partial<{ data: string; temperatura: string }> = {}) =>
    request<ProdutosDisponiveis | { vazio: true }>(
      `/api/estoque/disponivel?${new URLSearchParams(Object.entries(filtro).filter(([, v]) => v) as [string, string][])}`,
    ),
  piCarteira: (arquivo: File) =>
    requestPdf<CarteiraPi>('/api/pi-carteira', arquivo, { 'X-Nome-Arquivo': encodeURIComponent(arquivo.name) }),
  piCarteiraArquivos: () => request<ArquivoPi[]>('/api/pi-carteira/arquivos'),
  piCarteiraArquivo: (id: number) => request<CarteiraPi>(`/api/pi-carteira/arquivos/${id}`),
  piCarteiraArquivoPdf: async (id: number, numeros: string[] = []): Promise<Blob> => {
    const response = await fetch(`/api/pi-carteira/arquivos/${id}/pdf?${new URLSearchParams(numeros.map((n) => ['pedido', n]))}`, {
      signal: AbortSignal.timeout(UPLOAD_TIMEOUT_MS),
    });
    if (!response.ok) return lerResposta<Blob>(response);
    return response.blob();
  },
  piCarteiraPdf: (arquivo: File, numeros: string[] = []) =>
    pdfPorPdf(`/api/pi-carteira/pdf?${new URLSearchParams(numeros.map((n) => ['pedido', n]))}`, arquivo),
  cargasSugeridas: () => request<Sugestoes>('/api/pedidos-mtz/sugestoes'),
  pedidosPdfEnviar: (arquivo: File) =>
    requestPdf<{ ok: boolean; impressoEm: string; mtz: number; salvo: boolean }>('/api/pedidos-mtz/manual', arquivo),
  estoquePrecosEnviar: (arquivo: File) =>
    requestPlanilha<{ ok: boolean; itens: number; vigencia: string }>('/api/estoque/manual-precos', arquivo),
  estoqueEnviar: (arquivo: File) =>
    requestPlanilha<{ ok: boolean; data: string; itens: number; salvo: boolean }>('/api/estoque/manual', arquivo),
  vendasJbs: () => request<VendaJbsResumo[]>('/api/vendas-jbs'),
  vendaJbs: (id: number) => request<VendaJbs>(`/api/vendas-jbs/${id}`),
  vendaJbsSalvar: (dados: VendaForm, id?: number | null) =>
    request<VendaJbs>(id ? `/api/vendas-jbs/${id}` : '/api/vendas-jbs', {
      method: id ? 'PUT' : 'POST',
      body: JSON.stringify(dados),
    }),
  vendaJbsApagar: (id: number) => request<{ ok: boolean }>(`/api/vendas-jbs/${id}`, { method: 'DELETE' }),
  vendaJbsPlanilhaUrl: (id: number) => `/api/vendas-jbs/${id}/planilha`,
  vendaJbsPiUrl: (id: number) => `/api/vendas-jbs/${id}/pi`,
  anomalias: (filtros: AnomaliaFiltros = {}) => {
    const busca = new URLSearchParams();
    for (const [chave, valor] of Object.entries(filtros)) if (valor) busca.set(chave, valor);
    return request<Anomalia[]>(`/api/anomalias?${busca}`);
  },
  anomalia: (id: number) => request<Anomalia>(`/api/anomalias/${id}`),
  anomaliaCriar: (dados: AnomaliaEnvio) =>
    request<Anomalia>('/api/anomalias', { method: 'POST', body: JSON.stringify(dados) }),
  anomaliaSalvar: (id: number, dados: AnomaliaEnvio) =>
    request<Anomalia & { ceRepetida?: string[] }>(`/api/anomalias/${id}`, { method: 'PUT', body: JSON.stringify(dados) }),
  anomaliaArquivos: (id: number) =>
    request<{ pedidoId: string; entregaSeq: number | null; arquivos: Attachment[]; proprios: AnomaliaArquivo[] }>(`/api/anomalias/${id}/arquivos`),
  // prazo de envio de arquivo: o padrão de 20 s cortaria uma foto grande no meio
  anomaliaAnexar: async (id: number, file: File) =>
    lerResposta<AnomaliaArquivo>(
      await fetch(`/api/anomalias/${id}/arquivos?name=${encodeURIComponent(file.name)}`, {
        method: 'POST',
        headers: { 'content-type': file.type || 'application/octet-stream' },
        body: file,
        signal: AbortSignal.timeout(UPLOAD_TIMEOUT_MS),
      }),
    ),
  anomaliaExcluirArquivo: (id: number, arquivo: string) =>
    request<{ removido: boolean }>(`/api/anomalias/${id}/arquivos/${arquivo}`, { method: 'DELETE' }),
  anomaliaAvancar: (id: number) => request<Anomalia>(`/api/anomalias/${id}/avancar`, { method: 'POST' }),
  anomaliaCancelar: (id: number, motivo: string) =>
    request<Anomalia>(`/api/anomalias/${id}/cancelar`, { method: 'POST', body: JSON.stringify({ motivo }) }),
  anomaliaCesLidas: () =>
    request<{ ce: string; assunto: string; vistoEm: string; motivo: string; anomalias: { id: number; nf: string; cliente: string }[] }[]>(
      '/api/anomalias/ces-lidas',
    ),
  anomaliaImportarAppSheet: (arquivo: File, gravar: boolean) =>
    requestPlanilha<ResumoImportacao>(`/api/anomalias/importar-appsheet?gravar=${gravar ? 1 : 0}`, arquivo),
  anomaliaVarreduraCes: () => request<VarreduraCes>('/api/anomalias/varredura-ces'),
  anomaliaIniciarVarreduraCes: () => request<VarreduraCes>('/api/anomalias/varredura-ces', { method: 'POST' }),
  anomaliaProximaCe: () => request<{ ce: string; destinatario: string }>('/api/anomalias/proxima-ce'),
  anomaliasDaEntrega: (pedidoId: string, seq: number) =>
    request<Anomalia[]>(`/api/anomalias/da-entrega?pedido=${encodeURIComponent(pedidoId)}&seq=${seq}`),
  anomaliaPrazos: () => request<AnomaliaPrazos>('/api/anomalias/prazos'),
  anomaliaPrazosSalvar: (prazos: Partial<AnomaliaPrazos>) =>
    request<AnomaliaPrazos>('/api/anomalias/prazos', { method: 'PUT', body: JSON.stringify(prazos) }),
  anomaliaNotas: (q: string, signal?: AbortSignal) =>
    request<AnomaliaNotaBusca[]>(`/api/anomalias/notas?q=${encodeURIComponent(q)}`, { signal }),
  vincularNotas: (casamentos: string[], numero: number) =>
    request<{ ok: true }>('/api/notas/vinculo', { method: 'PUT', body: JSON.stringify({ casamentos, numero }) }),
  vinculosManuais: () => request<VinculoManual[]>('/api/notas/vinculos'),
  desvincularNota: (casamento: string) =>
    request<{ ok: true }>(`/api/notas/vinculo/${encodeURIComponent(casamento)}`, { method: 'DELETE' }),
  notasSemPedido: (dias: number, signal?: AbortSignal) =>
    request<CargaSemPedido[]>(`/api/notas/sem-pedido?dias=${dias}`, { signal }),
  notasCaixariaSemPedido: (signal?: AbortSignal) =>
    request<CargaCaixariaSemPedido[]>('/api/notas/sem-pedido/caixaria', { signal }),
  clientesIgnorados: (signal?: AbortSignal) =>
    request<string[]>('/api/notas/sem-pedido/clientes-ignorados', { signal }),
  criarCardDasNotas: (instrucao: string) =>
    request<{ ids: string[]; numero: string }>('/api/notas/sem-pedido/card', { method: 'POST', body: JSON.stringify({ instrucao }) }),
  ignorarCliente: (nome: string) =>
    request<string[]>('/api/notas/sem-pedido/clientes-ignorados', { method: 'POST', body: JSON.stringify({ nome }) }),
  reativarCliente: (nome: string) =>
    request<string[]>(`/api/notas/sem-pedido/clientes-ignorados?nome=${encodeURIComponent(nome)}`, { method: 'DELETE' }),
  historicoCargas: (filtros: { de?: string; ate?: string; q?: string }, signal?: AbortSignal) => {
    const busca = new URLSearchParams();
    for (const [chave, valor] of Object.entries(filtros)) if (valor) busca.set(chave, valor);
    return request<CargaHistorico[]>(`/api/notas/cargas?${busca}`, { signal });
  },
  transporteNotas: (instFiliais: string[]) =>
    request<Record<string, TransporteNotas>>(`/api/notas/transporte?inst=${encodeURIComponent(instFiliais.join(','))}`),
  pdfsDrive: () => request<{ configurado: boolean; pdfs: Record<string, string> }>('/api/notas/pdfs'),
};

