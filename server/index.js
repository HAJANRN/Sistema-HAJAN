import { exec, spawn } from 'node:child_process';
import { LIMITE_HISTORICO } from './cargas/historicoPedido.js';
import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import {
  DIST_DIR,
  HOST,
  PORT,
  ROOT,
  lanUrl,
  tunnelUrl,
  ANEXO_MAX_BYTES,
  AUTH_MODO,
  VISITA_TOKEN,
  PROXY_CONFIAVEL,
  USUARIO_AMBIENTE,
  GMAIL_USUARIO,
  GMAIL_SENHA_APP,
  GMAIL_PRECOS_REMETENTE,
  GMAIL_ABATIMENTO_REMETENTES,
  GMAIL_INTERVALO_MS,
  GMAIL_EQUIPE,
  GMAIL_REMETENTES,
} from './config.js';
import { problemaDaSenha } from './usuarios/politicaSenha.js';
import { renovarAposTroca } from './usuarios/sessoes.js';
import { cabecalhosDeSeguranca } from './base/cabecalhos.js';
import { papelDoToken } from './usuarios/firebaseAuth.js';
import {
  bloqueado,
  chaveDeLogin,
  MAX_FALTAS_IP,
  conferirCredenciais,
  conferirSenha,
  decidir,
  configurarProxy,
  ipDoCliente,
  definirResolvedorUsuario,
  definirSenha,
  headerCookieAcesso,
  headerCookieSair,
  headerCookieSessao,
  headerCookieSessaoLocal,
  definirArmazemDeSessoes,
  sessaoDaRequisicao,
  limparFaltas,
  modoFirebase,
  papel,
  registrarFalta,
  ROTAS_COM_TROCA_PENDENTE,
  senhaDefinida,
  tokenOk,
  usuarioDaSessao,
  usarArmazemDeTentativas,
  usuarioOk,
} from './usuarios/acesso.js';
import { router as emissorRouter } from './emissor/emissor.js';
import { router as emissorPedidosRouter } from './emissor/emissorPedidos.js';
import { backupDoBanco, router as emissorImportarRouter } from './emissor/emissorImportar.js';
import { aceitarSolicitacaoGrande, router as emissorJbsRouter } from './emissor/emissorJbs.js';
import { router as notasRouter } from './faturamento/notasRoutes.js';
import { router as cadastrosRouter } from './cadastros/cadastrosRoutes.js';
import { router as montagemPcsRouter } from './montagem/montagemPcsRoutes.js';
import { router as gestaoRouter } from './emissor/gestaoRoutes.js';
import { trazerPedidosGerados } from './cargas/cargaDoPedido.js';
import { gravar as bancoDosPedidos } from './emissor/emissorBanco.js';
import { criarRouterEstoqueScript, criarRouterPrecosScript, router as estoqueRouter } from './vendas/estoqueRoutes.js';
import { criarRouterPedidosScript, router as pedidosMtzRouter } from './montagem/pedidosMtzRoutes.js';
import { router as vendasJbsRouter } from './vendas/vendasJbsRoutes.js';
import { router as piCarteiraRouter } from './vendas/piCarteiraRoutes.js';
import { definirVarredor, router as anomaliasRouter } from './anomalias/anomaliasRoutes.js';
import { router as abatimentosRouter } from './abatimentos/abatimentosRoutes.js';
import { criarRouterAbatimentosScript } from './abatimentos/abatimentosGmailRoutes.js';
import { criarRouterConferencia } from './faturamento/conferenciaFaturamentoRoutes.js';
import { definirAposRelatorio } from './faturamento/conferenciaFaturamento.js';
import { clonesEmAndamento } from './cadastros/cadastroNosPedidos.js';
import { atualizarPedidoComMontado } from './emissor/atualizarPedidoJbs.js';
import { router as usoDoDiscoRouter } from './base/usoDoDisco.js';
import { armazemDeSessoes, bancoUsuarios, contaAtiva, router as usuariosRouter } from './usuarios/usuariosRoutes.js';
import { criarArmazemNoBanco } from './usuarios/tentativasLogin.js';
import { bancoNotificacoes, garantirAvisoTrocaSenha, router as notificacoesRouter } from './notificacoes/notificacoesRoutes.js';
import { criarNotificacao, criarNotificacaoUmaVez } from './notificacoes/notificacoes.js';
import { anomaliaDaEntrega } from './anomalias/anomaliaDaEntrega.js';
import { avisarCriadas, resumoDaAnomaliaNf } from './anomalias/anomaliaDaEntregaApoio.js';
import { atualizarPedidosPelasInstrucoes } from './emissor/pedidoAtualizadoPelaJbs.js';
import { agentesReais } from './emissor/pedidosRegerar.js';
import { avisoDeTroca, confirmarEntregas, refazerCarros } from './cargas/trocasDeCarro.js';
import { montadosGuardados } from './montagem/montadosGuardados.js';
import { criarRouterTrocas } from './cargas/trocasDeCarroRoutes.js';
import { observadosDasNotas, observadosDoRelatorio } from './cargas/trocasObservadores.js';
import { bancoProrrogacoes, definirLeitor, router as prorrogacoesRouter } from './faturamento/prorrogacoesRoutes.js';
import { criarAoReceber } from './notificacoes/avisoAnomalias.js';
import { aplicarRaEApDoBanco, listarAnomalias, registrarAnomaliaDeEmail, registrarOkDaJbs } from './anomalias/anomalias.js';
import { criarLeitorGmail, notificadorDoBanco } from './email/leitorGmail.js';
import { criarBuscadorDeAnexos } from './email/anexosGmail.js';
import { criarBuscadorDeRomaneios } from './cargas/romaneiosGmail.js';
import { criarBuscadorDeInstrucoes } from './cargas/instrucaoFilialDoEmail.js';
import { criarBuscadorDeAbatimentos } from './abatimentos/abatimentosDoEmail.js';
import { prepararAbatimentos } from './abatimentos/abatimentos.js';
import { arquivoDoRelatorio, prepararConferencia } from './faturamento/conferenciaFaturamento.js';
import { aplicarFaturamentoDoEmail } from './faturamento/faturamentoDoEmail.js';
import { router as romaneiosRouter } from './cargas/romaneiosRoutes.js';
import { criarRouterEntradasEmail } from './email/entradasEmailRoutes.js';
import { prepararEntradas } from './email/entradasEmail.js';
import { abrirCaixaImap } from './email/gmailImap.js';
import { router as chatRouter } from './base/chat.js';
import { depsReais as depsPrevisaoMaps, router as previsaoMapsRouter } from './cargas/previsaoMapsRoutes.js';
import { prepararPrevisaoMaps, recalcularPendentes } from './cargas/previsaoMaps.js';
import { preencherOrigemDasUnidades } from './cadastros/origemUnidade.js';
import { quemFez, registrarAtividade, router as registroRouter } from './base/registroRoutes.js';
import { autenticarUsuario, marcarSenhaAtualizada, senhaExpirada, trocarPropriaSenha } from './usuarios/usuarios.js';
import { ehEquipe, podeAcessarApi } from './usuarios/equipes.js';
import { criarRouterSincronia } from './base/sincronia.js';
import { iniciarCadastros } from './cadastros/cadastros.js';
import { alinharUmaVez } from './cadastros/alinharComCadastro.js';
import { conciliarAoLigar } from './cadastros/cadastroParaPedido.js';
import { reativarAgulhaBoiInativada } from './montagem/reparoPontaDeAgulha.js';
import { gravar as gravarEmissor } from './emissor/emissorBanco.js';
import {
  aplicarPesosNasMontagens,
  aplicarPesosPadrao,
  converterPecasSoEmKg,
  paresDePecas,
  pecasSoEmKg,
  unificarPecas,
} from './montagem/pesoPecas.js';
import { iniciarNotasDrive } from './faturamento/driveNotas.js';
import { iniciarInstrucoesDrive } from './email/driveInstrucoes.js';
import { gravar as bancoDoEmissor } from './emissor/emissorBanco.js';
import { pedidosEmitidos } from './emissor/emissorJbs.js';
import { atualizarTransporte, instrucoesGuardadas } from './cargas/transporteInstrucao.js';
import { getScanState, scanAll, startWatch } from './base/importer.js';
import { getBillingState, startBillingWatch, syncBilling } from './faturamento/billing.js';
import {
  FolderUnavailable,
  attachmentRoot,
  flushQueue,
  folderFor,
  removeAttachment,
  removeMissingAttachments,
  safeFileName,
  storeAttachment,
  storedPath,
  writeSummary,
} from './base/attachments.js';
import { withEstimates } from './cargas/estimates.js';
import { fillMissingDistances } from './cargas/routing.js';
import {
  REFUSAL_REASONS,
  STATUSES,
  STATUSES_ACEITOS,
  distanceStats,
  definirInstrucaoDoCard,
  getAttachment,
  getEtaSettings,
  getOrder,
  initStore,
  lastErrors,
  listOrders,
  refreshAutoFields,
  marcarAlterado,
  revisionNow,
  setEtaSettings,
  summary,
  updateDelivery,
  updateOrderFields,
  marcarDadosFaturamento,
} from './base/store.js';

async function alreadyRunning() {
  try {
    const res = await fetch(`http://localhost:${PORT}/api/health`, {
      signal: AbortSignal.timeout(1200),
    });
    if (!res.ok) return false;
    const body = await res.json();
    return body.app === 'expedicao-carnes';
  } catch {
    return false;
  }
}

const reinicio = process.argv.includes('--reinicio');

async function aguardarPortaLivre() {
  for (let tentativa = 0; tentativa < 20; tentativa += 1) {
    if (!(await alreadyRunning())) return;
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
}

if (!reinicio && (await alreadyRunning())) {
  console.log(`O programa já está aberto em http://localhost:${PORT}`);
  if (process.argv.includes('--open')) {
    exec(`start "" http://localhost:${PORT}`);
  }
  process.exit(0);
}

if (reinicio) await aguardarPortaLivre();

/** Pedidos gerados que ainda não estão em Cargas. Nunca impede o servidor de subir. */
function trazerPedidosGeradosAoSubir() {
  try {
    trazerPedidosGerados(bancoDosPedidos());
  } catch (erro) {
    console.error('pedidos gerados não entraram em Cargas:', erro.message);
  }
}

try {
  initStore();
  garantirAvisoTrocaSenha();
  trazerPedidosGeradosAoSubir();
} catch (error) {
  if (String(error?.message).includes('database is locked')) {
    console.error('O programa já está aberto em outra janela. Feche a outra e abra novamente.');
  } else {
    console.error('Não consegui abrir o banco de dados:');
    console.error(error);
  }
  process.exit(1);
}

const app = express();
configurarProxy(app, PROXY_CONFIAVEL);
app.disable('x-powered-by');
app.use(cabecalhosDeSeguranca({ nuvem: PROXY_CONFIAVEL }));
aceitarSolicitacaoGrande(app);
app.use(express.json({ limit: '64kb' }));
app.use('/api', (req, res, next) => {
  // "private": atrás do Firebase Hosting, resposta sem "private" perde o Set-Cookie (o login)
  res.set('Cache-Control', 'private, no-store');
  next();
});

/** Registro de atividade para a TI (alterações, logins e acessos negados). */
app.use('/api', registrarAtividade);

app.get('/api/health', (req, res) => res.json({ ok: true, app: 'expedicao-carnes' }));

/** Script do Gmail (planilha de estoque): antes do login das pessoas, com o token FRIBOI_TOKEN_ESTOQUE. */
app.use('/api/estoque/planilha', criarRouterEstoqueScript());
app.use('/api/estoque/precos', criarRouterPrecosScript());
app.use('/api/pedidos-mtz/pdf', criarRouterPedidosScript());
app.use('/api/abatimentos-gmail', criarRouterAbatimentosScript());

/**
 * Agente do escritório (envio do S: e backup diário): fica antes do login das pessoas e exige o
 * próprio token (FRIBOI_TOKEN_SINCRONIA). Sem a variável, responde 404.
 */
let leituraDaSincronia = null;
app.use(
  '/api/sincronia',
  criarRouterSincronia({
    // a pasta pode ter nascido agora (o vigia só olha pasta que existia na partida): lê logo
    aoReceber: () => {
      clearTimeout(leituraDaSincronia);
      leituraDaSincronia = setTimeout(() => {
        startWatch();
        runScan().catch((error) => console.error('leitura após sincronia falhou:', error.message));
      }, 5000);
    },
  }),
);

/** Quem está fora da rede chega por aqui com o token; recebe um cookie assinado e passa a trabalhar. */
app.get('/api/visita', (req, res) => {
  if (!tokenOk(req.query.token))
    return res.status(403).json({ error: 'link inválido ou expirado' });
  res.set('Set-Cookie', headerCookieAcesso());
  res.redirect('/');
});

definirResolvedorUsuario(contaAtiva);
definirArmazemDeSessoes(armazemDeSessoes);

/** Abre a sessão local e manda o cookie; se o armazém falhar, responde 500 e devolve false. */
function abrirSessaoLocal(res, usuarioId, trocarSenha = false) {
  try {
    const id = armazemDeSessoes().criar({ usuarioId, trocarSenha });
    res.set('Set-Cookie', headerCookieSessaoLocal(id));
    return true;
  } catch (erro) {
    console.error('sessões: falha ao criar a sessão:', erro.message);
    res.status(500).json({ error: 'não consegui iniciar a sessão' });
    return false;
  }
}

/**
 * Depois de trocar ou definir a senha: abre uma sessão nova, sem a marca de troca, e revoga as outras
 * da mesma conta (ou do login mestre), inclusive a que fez o pedido. A senha já mudou: se o armazém
 * falhar, a pessoa precisa saber disso e entrar de novo com a senha nova.
 */
function abrirSessaoAposTroca(res, usuarioId, verbo) {
  try {
    const novoId = renovarAposTroca(armazemDeSessoes(), usuarioId);
    res.set('Set-Cookie', headerCookieSessaoLocal(novoId));
    return true;
  } catch (erro) {
    console.error('sessões: falha ao renovar a sessão depois da troca de senha:', erro.message);
    res.status(500).json({
      error: `A senha foi ${verbo}, mas não consegui abrir a nova sessão. Entre de novo com a nova senha.`,
    });
    return false;
  }
}

const senhaFracaPedeTroca = (senha, usuario) => problemaDaSenha(senha, usuario) !== null;

const nomeDigitado = (valor) => String(valor ?? '').trim().toLowerCase();

function sessaoPedeTrocaDeSenha(sessao) {
  return Boolean(sessao && (sessao.trocarSenha || senhaExpirada(bancoUsuarios(), sessao.usuarioId)));
}

app.use('/api', (req, res, next) => {
  if (req.path === '/visita') return next();
  const decisao = decidir(req);
  if (decisao === 'negar') {
    return res.status(403).json({
      error: 'link de acompanhamento expirado — peça um novo ao escritório',
    });
  }
  const rotasPublicas = new Set(['/health', '/sessao', '/entrada', '/entrada-firebase', '/saida']);
  if (!rotasPublicas.has(req.path)) {
    if (!senhaDefinida() && req.path === '/senha' && req.method === 'POST') return next();
    if (!senhaDefinida() || !ehEquipe(decisao)) {
      return res.status(401).json({ error: 'entre com usuário e senha para acessar o sistema' });
    }
    try {
      if (sessaoPedeTrocaDeSenha(sessaoDaRequisicao(req)) && !ROTAS_COM_TROCA_PENDENTE.has(req.path)) {
        return res.status(403).json({ error: 'troque a senha para continuar', codigo: 'trocar-senha' });
      }
    } catch (erro) {
      console.error('não consegui verificar a validade da senha:', erro);
      return res.status(500).json({ error: 'não consegui verificar a validade da senha' });
    }
    if (!podeAcessarApi(decisao, req.method, req.path)) {
      return res.status(403).json({ error: 'sua equipe não tem acesso a esta parte do sistema' });
    }
  }
  return next();
});

app.get('/api/sessao', (req, res) => {
  try {
    return res.json({
      role: papel(req),
      senhaDefinida: senhaDefinida(),
      acesso: AUTH_MODO,
      revision: revisionNow(),
      trocarSenha: sessaoPedeTrocaDeSenha(sessaoDaRequisicao(req)),
    });
  } catch (erro) {
    console.error('não consegui verificar a validade da senha:', erro);
    return res.status(500).json({ error: 'não consegui verificar a validade da senha' });
  }
});

/**
 * Login do modo Firebase: o app entra no Firebase Authentication e manda o ID token. Conferido o
 * token, o servidor devolve o cookie `__session` com o papel da conta. Entra quem tem uma
 * das equipes (administração, TI, logística ou vendas); o gate da API limita o que cada uma usa.
 */
app.post('/api/entrada-firebase', async (req, res) => {
  if (!modoFirebase()) {
    return res.status(400).json({ error: 'o login pelo Firebase não está ligado neste servidor' });
  }
  const ip = ipDoCliente(req);
  // No modo Firebase a equipe toda chega ao servidor do escritório pelo mesmo IP: vale o teto por IP
  // (como em /api/entrada), não o limite de 5, para que poucos tokens recusados não tranquem todos.
  if (bloqueado(ip, MAX_FALTAS_IP)) {
    return res.status(429).json({ error: 'muitas tentativas — espere 15 minutos' });
  }
  const conta = await papelDoToken(req.body?.idToken);
  if (!conta) {
    registrarFalta(ip);
    return res.status(403).json({ error: 'não foi possível confirmar o login — entre de novo' });
  }
  if (!ehEquipe(conta.papel)) {
    return res.status(403).json({ error: 'esta conta ainda não tem acesso ao sistema — fale com o escritório' });
  }
  limparFaltas(ip);
  res.set('Set-Cookie', headerCookieSessao(conta.papel, conta.uid));
  res.json({ role: conta.papel });
});

/** Sair revoga a sessão guardada; se o armazém falhar o cookie some do mesmo jeito. */
function revogarSessaoDaRequisicao(req) {
  try {
    const sessao = sessaoDaRequisicao(req);
    if (sessao) armazemDeSessoes().revogar(sessao.id);
  } catch (erro) {
    console.error('sessões: falha ao revogar a sessão:', erro.message);
  }
}

/** Login da área administrativa: acerta a senha e recebe um cookie válido por ADMIN_HORAS. */
app.post('/api/entrada', (req, res) => {
  if (modoFirebase()) {
    return res.status(400).json({ error: 'este servidor usa login pelo Firebase' });
  }
  const ip = ipDoCliente(req);
  const chave = chaveDeLogin(ip, req.body?.usuario);
  if (bloqueado(chave) || bloqueado(ip, MAX_FALTAS_IP)) {
    return res.status(429).json({ error: 'muitas tentativas — espere 15 minutos' });
  }
  let banco;
  try {
    banco = bancoUsuarios();
  } catch (erro) {
    console.error('login: não consegui abrir o banco de usuários:', erro);
    return res.status(500).json({ error: 'não consegui verificar a conta' });
  }
  if (conferirCredenciais(req.body?.usuario, req.body?.senha)) {
    limparFaltas(chave);
    const trocarSenha =
      senhaFracaPedeTroca(req.body?.senha, USUARIO_AMBIENTE) || senhaExpirada(banco, null);
    revogarSessaoDaRequisicao(req);
    if (!abrirSessaoLocal(res, null, trocarSenha)) return;
    return res.json({ role: 'administracao', trocarSenha });
  }
  let conta = null;
  try {
    conta = autenticarUsuario(banco, req.body?.usuario, req.body?.senha);
  } catch (erro) {
    console.error('login das equipes falhou:', erro.message);
  }
  if (!conta) {
    registrarFalta(chave);
    registrarFalta(ip);
    return res.status(403).json({ error: 'usuário ou senha incorretos' });
  }
  limparFaltas(chave);
  const trocarSenha =
    senhaFracaPedeTroca(req.body?.senha, nomeDigitado(req.body?.usuario)) || senhaExpirada(banco, conta.id);
  revogarSessaoDaRequisicao(req);
  if (!abrirSessaoLocal(res, conta.id, trocarSenha)) return;
  res.json({ role: conta.papel, trocarSenha });
});

app.post('/api/saida', (req, res) => {
  revogarSessaoDaRequisicao(req);
  res.set('Set-Cookie', headerCookieSair());
  res.json({ role: 'operacao' });
});

/** Encerra as outras sessões da própria conta (ou do login mestre), mantendo a atual. */
app.post('/api/sessoes/encerrar-outras', (req, res) => {
  const sessao = sessaoDaRequisicao(req);
  if (!sessao) return res.status(401).json({ error: 'entre com usuário e senha para continuar' });
  try {
    const armazem = armazemDeSessoes();
    const encerradas =
      sessao.usuarioId === null ? armazem.revogarMestre(sessao.id) : armazem.revogarDaConta(sessao.usuarioId, sessao.id);
    res.json({ encerradas });
  } catch (erro) {
    console.error('sessões: falha ao encerrar as outras sessões:', erro.message);
    res.status(500).json({ error: 'não consegui encerrar as outras sessões' });
  }
});

/** Emissor de pedidos: consulta das tabelas emissor_* do banco unificado. */
app.use('/api/emissor', emissorRouter);

/** Digitação de pedidos: base, carteira, clones, emissão e download do PDF (rotas novas, sem prefixo próprio). */
app.use('/api/emissor', emissorPedidosRouter);

/** Importação das planilhas da base (backup + transação única); passa pelo gate de administração acima. */
app.use('/api/emissor', emissorImportarRouter);

/** Importação de pedidos JBS (relatório e instruções em PDF) para o formulário do Novo pedido. */
app.use('/api/emissor', emissorJbsRouter);
let conferirTrocasAgora = async () => [];
app.use('/api/emissor', criarRouterTrocas({ banco: () => gravarEmissor(), conferir: () => conferirTrocasAgora() }));

/** Notas fiscais (XML e DANFE) da pasta do Google Drive, ligadas aos pedidos. */
app.use('/api/notas', notasRouter);

/** Cadastros Base (clientes e lojas, produtos, unidades, transportadoras, motoristas, rotas, vendedores). */
app.use('/api/cadastros', cadastrosRouter);

/** Montagem de carga PÇS: grupos de clientes e carreta montada por parada. */
app.use('/api/montagem-pcs', montagemPcsRouter);

/** Renumerar/excluir pedidos e editar cadastro pelo pop-up: só Administração e TI. */
app.use('/api/gestao/uso-do-disco', usoDoDiscoRouter);
/** Anexos que o servidor busca no Gmail (preços, abatimentos, faturamento): estado e "Verificar agora". */
const gmailConfigurado = Boolean(GMAIL_USUARIO && GMAIL_SENHA_APP);
const buscadorDeAnexos = criarBuscadorDeAnexos({
  db: prepararEntradas(gravarEmissor()),
  usuario: GMAIL_USUARIO,
  senha: GMAIL_SENHA_APP,
  abrirCaixa: gmailConfigurado ? () => abrirCaixaImap({ usuario: GMAIL_USUARIO, senha: GMAIL_SENHA_APP }) : undefined,
  notificar: notificadorDoBanco(bancoNotificacoes()),
  precosRemetente: GMAIL_PRECOS_REMETENTE,
});
const buscadorDeRomaneios = criarBuscadorDeRomaneios({
  db: gravarEmissor(),
  abrirCaixa: gmailConfigurado ? () => abrirCaixaImap({ usuario: GMAIL_USUARIO, senha: GMAIL_SENHA_APP }) : undefined,
});
const buscadorDeAbatimentos = criarBuscadorDeAbatimentos({
  db: prepararAbatimentos(gravarEmissor()),
  abrirCaixa: gmailConfigurado ? () => abrirCaixaImap({ usuario: GMAIL_USUARIO, senha: GMAIL_SENHA_APP }) : undefined,
  remetentes: [GMAIL_USUARIO, ...GMAIL_ABATIMENTO_REMETENTES],
});
/** Instrução filial dos pedidos de carne com osso, lida da resposta da JBS no Gmail. */
const buscadorDeInstrucoes = criarBuscadorDeInstrucoes({
  db: gravarEmissor(),
  abrirCaixa: gmailConfigurado ? () => abrirCaixaImap({ usuario: GMAIL_USUARIO, senha: GMAIL_SENHA_APP }) : undefined,
  pedidosDe: (numero, unidade) =>
    gravarEmissor()
      .prepare("SELECT id, ship_date AS embarque, branch_instruction AS instrucao FROM orders WHERE type = 'PCS' AND number = ? AND route = ? ORDER BY ship_date")
      .all(numero, unidade),
  definir: definirInstrucaoDoCard,
  notificar: notificadorDoBanco(bancoNotificacoes()),
});
app.use('/api/romaneios', romaneiosRouter);
app.use('/api/gestao/entradas-email', criarRouterEntradasEmail({ banco: () => prepararEntradas(gravarEmissor()), buscador: buscadorDeAnexos }));
app.use('/api/gestao', gestaoRouter);

/** Vendas de grandes contas: o time de vendas registra e baixa a planilha da JBS. */
app.use('/api/vendas-jbs', vendasJbsRouter);
app.use('/api/pi-carteira', piCarteiraRouter);
app.use('/api/estoque', estoqueRouter);
app.use('/api/pedidos-mtz', pedidosMtzRouter);

/** Anomalias de entrega: substitui o quadro do Trello (etapas, prazos e alerta de título). */
app.use('/api/anomalias/abatimentos', abatimentosRouter);
app.use(
  '/api/anomalias/conferencia-faturamento',
  criarRouterConferencia({
    // a placa do faturamento vai para a carga em Cargas e para o pedido gerado, com o autor no histórico
    agir: (req, res) => ({
      atualizarCarga: (ordemId, placas) => updateOrderFields(ordemId, { plates: placas }, quemFez(req, res, papel(req))),
      atualizarPedido: (numero, montado) => atualizarPedidoComMontado(gravarEmissor(), numero, montado, agentesReais(gravarEmissor())),
    }),
  }),
);
app.use('/api/anomalias', anomaliasRouter);

/** Contas das equipes (só Administração e TI passam pelo gate). */
app.use('/api/usuarios', usuariosRouter);

/** Central de notificações de cada pessoa. */
app.use('/api/notificacoes', notificacoesRouter);
app.use('/api/prorrogacoes', prorrogacoesRouter);
app.use('/api/chat', chatRouter);
app.use('/api/previsao-maps', previsaoMapsRouter);

/** Registro de atividade (só Administração e TI). */
app.use('/api/registro', registroRouter);

/** Troca a senha da conta (ou do login mestre quando `id` é null); lança o erro de quem errou a atual. */
function gravarNovaSenha(id, atual, nova) {
  if (id !== null) return trocarPropriaSenha(bancoUsuarios(), id, atual, nova);
  if (!conferirSenha(atual)) throw Object.assign(new Error('senha atual incorreta'), { status: 400 });
  const resultado = definirSenha(nova);
  marcarSenhaAtualizada(bancoUsuarios(), null);
  return resultado;
}

/** Quem está logado troca a própria senha (conta da equipe ou login mestre do escritório). */
app.post('/api/minha-senha', (req, res) => {
  if (modoFirebase()) {
    return res.status(400).json({ error: 'as senhas ficam no Firebase neste servidor' });
  }
  const id = usuarioDaSessao(req);
  const chave = chaveDeLogin(ipDoCliente(req), `troca:${id ?? 'mestre'}`);
  if (bloqueado(chave)) {
    return res.status(429).json({ error: 'muitas tentativas — espere 15 minutos' });
  }
  try {
    gravarNovaSenha(id, req.body?.atual, req.body?.nova);
  } catch (erro) {
    if (erro?.message === 'senha atual incorreta') registrarFalta(chave);
    if (erro?.status === 400 || erro?.status === 404 || /senha precisa/.test(erro?.message ?? '')) {
      return res.status(400).json({ error: erro.message });
    }
    console.error('troca de senha falhou:', erro);
    return res.status(500).json({ error: 'não consegui trocar a senha' });
  }
  limparFaltas(chave);
  if (!abrirSessaoAposTroca(res, id, 'trocada')) return;
  res.json({ ok: true });
});

app.post('/api/senha', (req, res) => {
  if (modoFirebase()) {
    return res.status(400).json({ error: 'as senhas ficam no Firebase neste servidor' });
  }
  if (!senhaDefinida() && !usuarioOk(req.body?.usuario)) {
    return res.status(403).json({ error: 'usuário incorreto' });
  }
  try {
    definirSenha(req.body?.senha);
  } catch (error) {
    return res.status(400).json({ error: error.message });
  }
  try {
    marcarSenhaAtualizada(bancoUsuarios(), null);
  } catch (error) {
    console.error('não consegui registrar a data de alteração da senha mestre:', error);
    return res.status(500).json({ error: 'a senha foi definida, mas não consegui registrar a data da alteração' });
  }
  if (!abrirSessaoAposTroca(res, null, 'definida')) return;
  res.json({ role: 'administracao' });
});

const MARCA_REINICIO = path.join(ROOT, 'data', 'reiniciar');

app.post('/api/servidor/reiniciar', (req, res) => {
  res.json({ reiniciando: true });
  // Aberto pelo servidor.cmd: ele refaz o start na hora e continua de vigilante.
  if (process.env.FRIBOI_SUPERVISOR) {
    try {
      fs.writeFileSync(MARCA_REINICIO, '');
    } catch {}
    return setTimeout(() => process.exit(9), 200);
  }
  const filho = spawn(process.execPath, [process.argv[1], '--reinicio'], {
    cwd: ROOT,
    detached: true,
    stdio: 'ignore',
  });
  filho.unref();
  setTimeout(() => process.exit(0), 200);
});

app.get('/api/status', (req, res) => {
  res.json({
    lan: lanUrl(),
    tunnel: tunnelUrl(),
    role: papel(req),
    attachmentRoot: attachmentRoot(),
    attachmentMaxBytes: ANEXO_MAX_BYTES,
    ...getScanState(),
    billing: getBillingState(),
    ...summary(),
    ...distanceStats(),
    errors: lastErrors(),
  });
});

app.get('/api/settings', (req, res) => res.json(getEtaSettings()));

app.put('/api/settings', (req, res) => {
  const speedKmh = Number(req.body?.speedKmh);
  const stopMinutes = Number(req.body?.stopMinutes);
  if (!Number.isFinite(speedKmh) || speedKmh < 20 || speedKmh > 120) {
    return res.status(400).json({ error: 'velocidade média deve ficar entre 20 e 120 km/h' });
  }
  if (!Number.isFinite(stopMinutes) || stopMinutes < 0 || stopMinutes > 480) {
    return res.status(400).json({ error: 'tempo de descarga deve ficar entre 0 e 480 minutos' });
  }
  res.json(
    setEtaSettings({
      speedKmh: Math.round(speedKmh),
      stopMinutes: Math.round(stopMinutes),
    }),
  );
});

app.get('/api/orders', (req, res) => {
  const from = typeof req.query.from === 'string' ? req.query.from : undefined;
  const to = typeof req.query.to === 'string' ? req.query.to : undefined;
  const iso = /^\d{4}-\d{2}-\d{2}$/;
  if ((from && !iso.test(from)) || (to && !iso.test(to))) {
    return res.status(400).json({ error: 'datas devem usar o formato AAAA-MM-DD' });
  }
  // arquivo apagado na pasta some da lista junto (no máximo uma conferência por minuto)
  removeMissingAttachments();
  // O conteúdo não mudou desde a última sincronização: evita serializar tudo de novo.
  // O app só manda a revisão quando está pedindo a mesma janela de datas que já tem.
  const known = Number(req.query.revision);
  if (Number.isFinite(known) && known === revisionNow()) {
    return res.json({ revision: known, unchanged: true });
  }
  const settings = getEtaSettings();
  res.json({
    revision: revisionNow(),
    orders: listOrders({ from, to }).map((order) => withEstimates(order, settings)),
  });
});

app.get('/api/orders/:id', (req, res) => {
  const order = getOrder(req.params.id);
  if (!order) return res.status(404).json({ error: 'pedido não encontrado' });
  res.json(withEstimates(order));
});

/** Placas, instrução filial e data-base: editáveis no acompanhamento, como o status da entrega. */
app.patch('/api/orders/:id', (req, res) => {
  const { plates, branchInstruction, listNote, history, deliveryDate } = req.body ?? {};
  const optionalText = (value, max) =>
    value === null || (typeof value === 'string' && value.length <= max);
  const isoDate = /^\d{4}-\d{2}-\d{2}$/;
  const optionalDate = (value) => {
    if (value === null) return true;
    if (typeof value !== 'string' || !isoDate.test(value)) return false;
    const date = new Date(`${value}T00:00:00.000Z`);
    return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
  };

  if (plates !== undefined && !optionalText(plates, 80)) {
    return res.status(400).json({ error: 'placas inválidas (até 80 caracteres)' });
  }
  if (branchInstruction !== undefined && !optionalText(branchInstruction, 500)) {
    return res.status(400).json({ error: 'instrução filial inválida (até 500 caracteres)' });
  }
  if (listNote !== undefined && !optionalText(listNote, 300)) {
    return res.status(400).json({ error: 'anotação inválida (até 300 caracteres)' });
  }
  if (history !== undefined && !optionalText(history, LIMITE_HISTORICO)) {
    return res.status(400).json({ error: 'histórico inválido (até 20000 caracteres)' });
  }
  if (deliveryDate !== undefined && !optionalDate(deliveryDate)) {
    return res.status(400).json({ error: 'data-base deve usar uma data válida no formato AAAA-MM-DD' });
  }
  if (
    plates === undefined &&
    branchInstruction === undefined &&
    listNote === undefined &&
    history === undefined &&
    deliveryDate === undefined
  ) {
    return res.status(400).json({ error: 'nenhuma alteração informada' });
  }

  const updated = updateOrderFields(
    req.params.id,
    { plates, branchInstruction, listNote, history, deliveryDate },
    quemFez(req, res, papel(req)),
  );
  if (!updated) return res.status(404).json({ error: 'pedido não encontrado' });
  res.json(updated);
});

app.post('/api/orders/:id/dados-faturamento', (req, res) => {
  const updated = marcarDadosFaturamento(req.params.id, quemFez(req, res, papel(req)));
  if (!updated) return res.status(404).json({ error: 'pedido não encontrado' });
  res.json(updated);
});

app.patch('/api/orders/:id/deliveries/:seq', async (req, res) => {
  const seq = Number(req.params.seq);
  if (!Number.isInteger(seq)) return res.status(400).json({ error: 'seq inválido' });

  const { status, note, observation, scheduledAt, reason, resale, resaleDate, lombador } =
    req.body ?? {};
  const iso = /^\d{4}-\d{2}-\d{2}$/;
  const optionalDate = (value) => value === null || (typeof value === 'string' && iso.test(value));

  if (status !== undefined && !STATUSES_ACEITOS.includes(status)) {
    return res.status(400).json({ error: `status deve ser um de: ${STATUSES.join(', ')}` });
  }
  if (note != null && (typeof note !== 'string' || note.length > 500)) {
    return res.status(400).json({ error: 'observação inválida' });
  }
  if (observation != null && (typeof observation !== 'string' || observation.length > 500)) {
    return res.status(400).json({ error: 'observação da entrega inválida' });
  }
  if (scheduledAt !== undefined && !optionalDate(scheduledAt)) {
    return res.status(400).json({ error: 'data do agendamento deve usar AAAA-MM-DD' });
  }
  if (reason !== undefined && reason !== null && !REFUSAL_REASONS.includes(reason)) {
    return res.status(400).json({ error: `motivo deve ser um de: ${REFUSAL_REASONS.join(', ')}` });
  }
  if (resale !== undefined && resale !== null && typeof resale !== 'boolean') {
    return res.status(400).json({ error: 'revenda deve ser sim ou não' });
  }
  if (resaleDate !== undefined && !optionalDate(resaleDate)) {
    return res.status(400).json({ error: 'data da revenda deve usar AAAA-MM-DD' });
  }
  if (lombador !== undefined && lombador !== null && typeof lombador !== 'boolean') {
    return res.status(400).json({ error: 'lombador deve ser sim ou não' });
  }
  if (
    [status, note, observation, scheduledAt, reason, resale, resaleDate, lombador].every(
      (value) => value === undefined,
    )
  ) {
    return res.status(400).json({ error: 'nenhuma alteração informada' });
  }

  const updated = updateDelivery(req.params.id, seq, {
    status,
    note,
    observation,
    scheduledAt,
    reason,
    resale,
    resaleDate,
    lombador,
  }, quemFez(req, res, papel(req)));
  if (!updated) return res.status(404).json({ error: 'entrega não encontrada' });

  if (updated.status === 'recusado' || updated.reason) {
    const order = getOrder(req.params.id);
    const delivery = order.deliveries.find((row) => row.seq === seq);
    const summary = await writeSummary(order, delivery, delivery.attachments);
    return res.json({ ...updated, summary });
  }

  res.json(updated);
});

app.post(
  '/api/orders/:id/deliveries/:seq/attachments',
  express.raw({ type: () => true, limit: ANEXO_MAX_BYTES }),
  async (req, res) => {
    const seq = Number(req.params.seq);
    if (!Number.isInteger(seq)) return res.status(400).json({ error: 'seq inválido' });

    const order = getOrder(req.params.id);
    if (!order) return res.status(404).json({ error: 'pedido não encontrado' });
    const delivery = order.deliveries.find((row) => row.seq === seq);
    if (!delivery) return res.status(404).json({ error: 'entrega não encontrada' });

    const name = safeFileName(req.query.name ?? req.get('x-file-name'));
    if (!name) return res.status(400).json({ error: 'nome de arquivo inválido' });

    const buffer = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
    if (!buffer.length) return res.status(400).json({ error: 'arquivo vazio' });

    const mime = String(req.get('content-type') ?? 'application/octet-stream').split(';')[0];
    const attachment = storeAttachment({
      order,
      seq,
      delivery,
      name,
      mime,
      buffer,
    });
    // relê para o resumo já sair com o arquivo recém-recebido na lista
    const fresh = getOrder(req.params.id);
    const updated = fresh.deliveries.find((row) => row.seq === seq);
    const summary = await writeSummary(fresh, updated, updated.attachments);
    res.status(201).json({ attachment, summary });
  },
);

app.get('/api/attachments/:id/raw', (req, res, next) => {
  const item = getAttachment(req.params.id);
  if (!item) return res.status(404).json({ error: 'anexo não encontrado' });
  const file = storedPath(item);
  if (!file)
    return res.status(409).json({ error: 'o arquivo ainda não chegou na pasta de relatórios' });
  res.set('Content-Type', item.mime ?? 'application/octet-stream');
  res.set('Content-Disposition', `inline; filename*=UTF-8''${encodeURIComponent(item.name)}`);
  // sem o ouvinte de erro, um arquivo ilegível (S: fora do ar) derruba o servidor inteiro
  const leitura = fs.createReadStream(file).on('error', next);
  res.on('close', () => leitura.destroy());
  leitura.pipe(res);
});

app.delete('/api/attachments/:id', async (req, res) => {
  const item = getAttachment(req.params.id);
  if (!item) return res.status(404).json({ error: 'anexo não encontrado' });
  if (item.kind === 'resumo')
    return res.status(400).json({ error: 'o resumo da anomalia é gerado automaticamente' });

  const removed = removeAttachment(item.id);
  if (!removed) return res.status(404).json({ error: 'anexo não encontrado' });

  const order = getOrder(item.orderId);
  const delivery = order?.deliveries.find((row) => row.seq === item.seq);
  if (order && delivery?.reason) {
    const summary = await writeSummary(order, delivery, delivery.attachments);
    return res.json({ removed: true, summary });
  }
  res.json({ removed: true });
});

app.post('/api/orders/:id/deliveries/:seq/anomalia/salvar', async (req, res) => {
  const seq = Number(req.params.seq);
  if (!Number.isInteger(seq)) return res.status(400).json({ error: 'seq inválido' });

  const order = getOrder(req.params.id);
  if (!order) return res.status(404).json({ error: 'pedido não encontrado' });
  const delivery = order.deliveries.find((row) => row.seq === seq);
  if (!delivery) return res.status(404).json({ error: 'entrega não encontrada' });
  if (!delivery.reason)
    return res.status(400).json({ error: 'marque o motivo da anomalia antes de salvar' });

  try {
    flushQueue();
  } catch (error) {
    if (!(error instanceof FolderUnavailable)) throw error;
  }

  const fresh = getOrder(req.params.id);
  const atual = fresh.deliveries.find((row) => row.seq === seq);
  const summary = await writeSummary(fresh, atual, atual.attachments);
  const arquivos = atual.attachments.filter((item) => item.kind === 'arquivo');
  // a anomalia de NF é consequência: se falhar, a anomalia da entrega já está salva
  let anomaliasNf;
  try {
    const feitas = anomaliaDaEntrega(fresh, atual);
    avisarCriadas(feitas.criadas, (aviso) => criarNotificacao(bancoNotificacoes(), aviso));
    anomaliasNf = resumoDaAnomaliaNf(feitas);
  } catch (erroNf) {
    console.error('anomalia de NF da entrega:', erroNf);
    anomaliasNf = { criadas: [], reaproveitadas: [], motivos: ['não consegui criar a anomalia de NF'] };
  }
  res.json({
    anomaliasNf,
    id: summary.id,
    folder:
      summary.status === 'no_s' && summary.path
        ? path.dirname(summary.path)
        : folderFor(fresh, atual),
    saved: arquivos.filter((item) => item.status === 'no_s').length,
    pending: arquivos.filter((item) => item.status !== 'no_s').length,
    summary,
  });
});

app.post('/api/attachments/flush', (req, res) => {
  try {
    res.json(flushQueue());
  } catch (error) {
    if (error instanceof FolderUnavailable)
      return res.json({ moved: 0, pending: 0, error: error.message });
    throw error;
  }
});

app.post('/api/rescan', (req, res) => {
  res.json({ started: true });
  setTimeout(() => {
    runScan(req.query.force === '1').catch((error) =>
      console.error('rescan falhou:', error.message),
    );
  }, 10);
});

async function runScan(force = false) {
  const result = await scanAll({ force });
  try {
    const queue = flushQueue();
    if (queue.moved || queue.pending)
      console.log(`Anexos: ${queue.moved} enviados para a pasta, ${queue.pending} na fila`);
  } catch (error) {
    console.error('fila de anexos:', error.message);
  }
  try {
    // arquivo apagado direto na pasta da rede também sai da lista do pedido
    const reconcil = removeMissingAttachments();
    if (reconcil.removed) console.log(`Anexos: ${reconcil.removed} apagados da pasta saíram do sistema`);
  } catch (error) {
    console.error('conferência de anexos:', error.message);
  }
  try {
    // pedido novo pode completar o faturamento que já estava na pasta
    const billing = await syncBilling({ force: force || result.lastScan.imported > 0 });
    if (billing.lastSync.orders)
      console.log(
        `Faturamento: ${billing.lastSync.orders} pedidos com dados do ERP (${billing.lastSync.unmatchedRows} linhas sem pedido)`,
      );
    // recalcula placas/instrução filial também quando o código muda, sem reimportar o ERP
    refreshAutoFields();
  } catch (error) {
    console.error('faturamento:', error.message);
  }
  startBillingWatch();
  fillMissingDistances().catch((error) => console.error('rotas falharam:', error.message));
  return result;
}

app.use((error, req, res, next) => {
  if (res.headersSent) return next(error);
  if (error?.type === 'entity.too.large') {
    return res.status(413).json({
      error: `arquivo maior que ${Math.round(ANEXO_MAX_BYTES / 1_048_576)} MB`,
    });
  }
  const status = Number(error?.status);
  if (Number.isInteger(status) && status >= 400 && status < 500) {
    return res.status(status).json({ error: 'requisição inválida' });
  }
  console.error(error);
  res.status(500).json({ error: 'erro interno' });
});

if (fs.existsSync(DIST_DIR)) {
  app.use(
    express.static(DIST_DIR, {
      index: false,
      maxAge: '1h',
      setHeaders(res, filePath) {
        // o app novo só chega se o service worker e o HTML forem reconferidos a cada abertura
        const name = path.basename(filePath);
        if (name === 'sw.js' || name === 'index.html' || name === 'manifest.webmanifest') {
          res.set('Cache-Control', 'no-cache');
        }
      },
    }),
  );
  app.get(/^(?!\/api\/).*/, (req, res) => res.sendFile(path.join(DIST_DIR, 'index.html')));
} else {
  app.get('/', (req, res) =>
    res.type('text').send('Interface não compilada. Rode "npm run build".'),
  );
}

// o bloqueio de login sobrevive a reinício; sem banco, segue contando só em memória
try {
  usarArmazemDeTentativas(criarArmazemNoBanco(bancoUsuarios()));
} catch (erro) {
  console.error(`bloqueio de login só em memória (banco indisponível): ${erro?.message}`);
}
try {
  armazemDeSessoes().limparVencidas();
} catch (erro) {
  console.error(`sessões: não consegui limpar as vencidas: ${erro?.message}`);
}

/** Avisa quando respondem a prorrogação (Gmail) e lembra das sem resposta; sem credenciais só os lembretes. */
function iniciarLeitorGmail() {
  const configurado = Boolean(GMAIL_USUARIO && GMAIL_SENHA_APP);
  if (!configurado) console.log('Aviso de resposta da prorrogação por Gmail desligado (sem usuário e senha de app)');
  const leitor = criarLeitorGmail({
    db: bancoProrrogacoes(),
    usuario: GMAIL_USUARIO,
    senha: GMAIL_SENHA_APP,
    abrirCaixa: configurado ? () => abrirCaixaImap({ usuario: GMAIL_USUARIO, senha: GMAIL_SENHA_APP }) : undefined,
    notificar: notificadorDoBanco(bancoNotificacoes()),
    intervaloMs: GMAIL_INTERVALO_MS,
    remetentes: GMAIL_REMETENTES,
    aoReceber: criarAoReceber({ propriaConta: GMAIL_USUARIO, equipe: GMAIL_EQUIPE, listarAnomalias: () => listarAnomalias({}), registrar: registrarAnomaliaDeEmail, registrarOk: registrarOkDaJbs }),
  });
  definirLeitor(leitor);
  definirVarredor(async (dias) => {
    const { lidas } = await leitor.varrerAnomalias({ dias });
    return { lidas, avancadas: aplicarRaEApDoBanco().avancadas };
  });
  leitor.iniciar();
}

const server = app.listen(PORT, HOST, () => {
  console.log(`Acompanhamento de entregas HAJAN em http://localhost:${PORT}`);
  const lan = lanUrl();
  if (lan) console.log(`Na rede da empresa: ${lan}`);
  const tunel = tunnelUrl();
  const origem = tunel ?? `http://<ip 100.x do escritório>:${PORT}`;
  console.log(`Link para trabalhar de fora: ${origem}/api/visita?token=${VISITA_TOKEN}`);
  if (!tunel) console.log('  (instale o Tailscale neste computador para o link funcionar)');
  startWatch();
  startBillingWatch();
  try {
    iniciarLeitorGmail();
  } catch (erro) {
    console.error('leitor do Gmail não iniciou:', erro.message);
  }
  try {
    buscadorDeAnexos.iniciar();
    buscadorDeRomaneios.iniciar();
    buscadorDeAbatimentos.iniciar();
    buscadorDeInstrucoes.iniciar();
    // o relatório que já tinha chegado por e-mail entra nos pedidos (aplicar de novo não muda nada)
    const relatorio = arquivoDoRelatorio(prepararConferencia(gravarEmissor()));
    if (relatorio) aplicarFaturamentoDoEmail(relatorio.xlsx, relatorio.nome);
  } catch (erro) {
    console.error('busca de anexos do Gmail não iniciou:', erro.message);
  }
  // notas novas podem trazer a instrução filial e as placas de pedidos ainda sem faturamento
  try {
    prepararPrevisaoMaps(gravarEmissor());
    preencherOrigemDasUnidades(gravarEmissor());
  } catch (erro) {
    console.error('previsão Google Maps:', erro.message);
  }
  /** Carros refeitos pela instrução atual de cada Inst. Filial; o que o faturamento confirmou fica travado. */
  const refazerCarrosAgora = async (confirmacoes = []) => {
    try {
      const db = gravarEmissor();
      if (confirmacoes.length) confirmarEntregas(db, confirmacoes);
      const filiais = new Set(
        clonesEmAndamento(db).flatMap((c) => (c.entregas ?? []).map((e) => String(e.inst_filial ?? '').replace(/\D/g, ''))).filter(Boolean),
      );
      const feitos = await refazerCarros(db, montadosGuardados(db, filiais), agentesReais(db), {
        avisar: (r) => {
          const aviso = avisoDeTroca(r);
          criarNotificacaoUmaVez(bancoNotificacoes(), `troca-carro-${r.situacao}-${r.pedidoJbs || aviso.mensagem}-${r.instFilial}-${r.para?.numero ?? ''}`, {
            ...aviso,
            equipes: ['administracao', 'ti', 'logistica'],
            rota: 'pedidos-emitidos',
          });
        },
      });
      if (feitos.some((r) => ['movida', 'incluida', 'erro'].includes(r.situacao))) marcarAlterado();
      return feitos;
    } catch (erro) {
      console.error('carros não refeitos pela instrução:', erro.message);
      return [];
    }
  };
  conferirTrocasAgora = () => refazerCarrosAgora();
  definirAposRelatorio((pedidos) => refazerCarrosAgora(observadosDoRelatorio(pedidos)));
  iniciarNotasDrive({
    aposSincronizar: (resumo) => {
      if (resumo?.xml) void refazerCarrosAgora(observadosDasNotas(gravarEmissor(), clonesEmAndamento(gravarEmissor())));
      refreshAutoFields();
      // nota nova pode trazer sugestão para pedido sem instrução: a tela precisa baixar de novo
      if (resumo?.xml || resumo?.pdf) marcarAlterado();
      void recalcularPendentes(depsPrevisaoMaps());
    },
  });
  iniciarInstrucoesDrive({
    // pedidos de caixaria puxam o transporte das instruções recebidas
    aoSincronizar: async () => {
      if (atualizarTransporte(bancoDoEmissor(), await pedidosEmitidos())) marcarAlterado();
      // pedido em andamento acompanha o carro e a data de embarque da instrução nova
      try {
        const feitos = await atualizarPedidosPelasInstrucoes(
          gravarEmissor(),
          instrucoesGuardadas(gravarEmissor()),
          agentesReais(gravarEmissor()),
          ({ numero, categoria, descricao }) => {
            criarNotificacaoUmaVez(bancoNotificacoes(), `pedido-acompanhou-jbs-${categoria}-${numero}-${Date.now()}`, {
              titulo: `Pedido ${categoria} nº ${numero} atualizado pela JBS`,
              mensagem: `${descricao}. O pedido, a carga e o PDF já foram atualizados.`,
              equipes: ['administracao', 'ti', 'logistica'],
              rota: 'pedidos-emitidos',
            });
          },
        );
        if (feitos.length) marcarAlterado();
      } catch (erro) {
        console.error('pedidos não acompanharam a instrução da JBS:', erro.message);
      }
      await refazerCarrosAgora();
      refreshAutoFields();
    },
  });
  // antes dos cadastros, para eles não receberem de volta os códigos com "-"
  try {
    if (paresDePecas(gravarEmissor()).length || pecasSoEmKg(gravarEmissor()).length) {
      backupDoBanco(gravarEmissor());
      console.log(`Peças duplicadas unificadas: ${unificarPecas(gravarEmissor())} produto(s)`);
      console.log(`Peças que estavam só em kg passadas para pç: ${converterPecasSoEmKg(gravarEmissor())}`);
    }
  } catch (erro) {
    console.warn('Peças duplicadas não unificadas:', erro.message);
  }
  iniciarCadastros();
  try {
    if (reativarAgulhaBoiInativada(gravarEmissor())) console.log('P. Agulha Boi (371842) reativado no Cadastros');
    conciliarAoLigar(gravarEmissor());
  } catch (erro) {
    console.warn('Cadastros não conciliados com o pedido ao ligar:', erro.message);
  }
  try {
    const feito = alinharUmaVez(gravarEmissor(), undefined, undefined, () => backupDoBanco(gravarEmissor()));
    if (feito) console.log(`Pedido alinhado ao Cadastros base: ${feito.trocas.length} troca(s)`, feito.erros);
  } catch (erro) {
    console.warn('Pedido não alinhado ao Cadastros base:', erro.message);
  }
  try {
    const pesos = aplicarPesosPadrao(gravarEmissor());
    if (pesos) console.log(`Peso padrão por peça aplicado em ${pesos} produto(s) do cadastro`);
    const montagens = aplicarPesosNasMontagens(gravarEmissor());
    if (montagens) console.log(`Peso padrão por peça aplicado em ${montagens} montagem(ns) PÇS salva(s)`);
  } catch (erro) {
    console.warn('Peso padrão por peça não aplicado:', erro.message);
  }
  runScan()
    .then((result) => {
      console.log(
        `Leitura inicial: ${result.lastScan.imported} importados, ${result.lastScan.skipped} inalterados, ${result.lastScan.errors} com erro (${result.lastScanMs} ms)`,
      );
    })
    .catch((error) => console.error('leitura inicial falhou:', error.message));
  setInterval(() => runScan().catch(() => {}), 10 * 60 * 1000);
  if (process.argv.includes('--open')) {
    exec(`start "" http://localhost:${PORT}`);
  }
});

server.on('error', (error) => {
  if (error.code === 'EADDRINUSE') {
    console.error(`A porta ${PORT} já está em uso por outro programa. Feche-o e tente de novo.`);
    process.exit(1);
  }
  throw error;
});
