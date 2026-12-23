/**
 * Leitor da caixa de entrada do Gmail: quando alguém responde o e-mail de uma prorrogação (o assunto
 * traz o número de uma das notas), marca a prorrogação como respondida e avisa logística e vendas.
 * Também lembra, depois de 2 dias, das prorrogações que ficaram sem resposta.
 */
import { abertas, anotarLembrete, devendoLembrete, marcarRespondida } from '../faturamento/prorrogacoes.js';
import { criarNotificacaoUmaVez } from '../notificacoes/notificacoes.js';

const MS_POR_DIA = 24 * 60 * 60 * 1000;
const NOMES_DO_TIPO = { CHQ: 'charque', SPG: 'SPG', CXS: 'caixaria' };
const JANELA_MAXIMA_DIAS = 30;
const JANELA_ANOMALIAS_DIAS = 7;
const LIMITE_DA_RODADA_MS = 120_000;
const EQUIPES_DO_AVISO = ['logistica', 'vendas'];

const enderecoDe = (de) => (/<([^>]+)>/.exec(String(de))?.[1] ?? String(de)).trim().toLowerCase();
const contemNota = (assunto, nota) => new RegExp(`(?<!\\d)${nota}(?!\\d)`).test(assunto);

/** Prorrogações abertas que esta mensagem responde: outra pessoa, depois do registro, nota inteira no assunto. */
export function casarResposta(mensagem, abertasAgora, propriaConta, remetentes = []) {
  const endereco = enderecoDe(mensagem.de);
  if (endereco === String(propriaConta).trim().toLowerCase()) return [];
  if (remetentes.length > 0 && !remetentes.some((r) => endereco === r || endereco.endsWith(`@${r}`))) return [];
  const assunto = String(mensagem.assunto ?? '');
  return abertasAgora.filter(
    (p) => mensagem.recebidaEm > new Date(p.criadaEm) && p.notas.some((nota) => contemNota(assunto, nota)),
  );
}

const tituloDe = (p, acao) => `Pedido ${p.numero} (${NOMES_DO_TIPO[p.tipo] ?? p.tipo}): prorrogação ${acao}`;

/** Liga o aviso ao banco de notificações (uma vez por chave). */
export function notificadorDoBanco(db) {
  return ({ titulo, mensagem, chave, equipes = EQUIPES_DO_AVISO, rota = 'cargas' }) =>
    criarNotificacaoUmaVez(db, chave, { titulo, mensagem, equipes, rota });
}

function avisarLembretes(db, notificar, agora) {
  for (const p of devendoLembrete(db, agora)) {
    const dias = Math.floor((agora.getTime() - new Date(p.criadaEm).getTime()) / MS_POR_DIA);
    notificar({
      titulo: tituloDe(p, 'sem resposta'),
      mensagem: `${p.cliente}\n${dias} dias desde o envio`,
      chave: `prorrogacao-atraso-${p.id}`,
    });
    anotarLembrete(db, p.id, agora);
  }
}

function registrarResposta(db, notificar, mensagem, casadas) {
  // avisa primeiro (idempotente pela chave da mensagem): se falhar, nada fica encerrado e a próxima rodada repete
  notificar({
    titulo: tituloDe(casadas[0], 'respondida'),
    mensagem: `${mensagem.de}\n${mensagem.assunto}${casadas.length > 1 ? `\nPedidos: ${casadas.map((p) => p.numero).join(', ')}` : ''}`,
    chave: `prorrogacao-resposta-${mensagem.chave}`,
  });
  for (const p of casadas) {
    marcarRespondida(db, p.id, { origem: 'email', remetente: mensagem.de, assuntoResposta: mensagem.assunto, em: mensagem.recebidaEm });
  }
}

/** Início da busca: o registro mais antigo dentro da janela máxima; datas inválidas e registros mais velhos que a janela são ignorados. */
export function inicioDaBusca(pendentes, agora) {
  const piso = agora.getTime() - JANELA_MAXIMA_DIAS * MS_POR_DIA;
  const datas = pendentes.map((p) => new Date(p.criadaEm).getTime()).filter((t) => Number.isFinite(t) && t >= piso);
  if (datas.length === 0) return null;
  return new Date(Math.max(Math.min(...datas), piso));
}

const fecharSemFalhar = (caixa) => Promise.resolve().then(() => caixa?.fechar()).catch(() => {});

/** `controle.caixa` guarda a caixa aberta; `controle.encerrada` avisa que a rodada estourou o tempo. */
async function lerCaixa({ db, usuario, abrirCaixa, notificar, agora, remetentes, aoReceber }, controle) {
  const desdeProrrogacoes = inicioDaBusca(abertas(db), agora);
  const desdeAnomalias = aoReceber ? new Date(agora.getTime() - JANELA_ANOMALIAS_DIAS * MS_POR_DIA) : null;
  const desde = [desdeProrrogacoes, desdeAnomalias].filter(Boolean).sort((a, b) => a - b)[0];
  if (!desde) return;
  const caixa = await abrirCaixa();
  controle.caixa = caixa;
  if (controle.encerrada) return fecharSemFalhar(caixa);
  try {
    const mensagens = await caixa.buscarDesde(new Date(desde.getTime() - MS_POR_DIA));
    for (const mensagem of mensagens) {
      if (controle.encerrada) return;
      const casadas = casarResposta(mensagem, abertas(db), usuario, remetentes);
      if (casadas.length) registrarResposta(db, notificar, mensagem, casadas);
      if (caixa.lerCorpo && aoReceber?.querCorpo?.(mensagem)) {
        // o corpo só enriquece o cadastro: se não vier, o aviso sai do mesmo jeito e a próxima rodada tenta de novo
        mensagem.corpoHtml = await caixa.lerCorpo(mensagem).catch(() => null);
      }
      for (const aviso of [].concat(aoReceber?.(mensagem) ?? [])) notificar(aviso);
    }
  } finally {
    await fecharSemFalhar(caixa);
  }
}

/** Corpo da rodada contra um cronômetro: se a conexão travar, a rodada falha em vez de ficar presa para sempre. */
async function comLimiteDeTempo(corpo, controle, limiteMs) {
  let cronometro;
  const estouro = new Promise((_, rejeitar) => {
    cronometro = setTimeout(() => {
      controle.encerrada = true;
      void fecharSemFalhar(controle.caixa);
      rejeitar(new Error('leitor do Gmail excedeu o tempo'));
    }, limiteMs);
    cronometro.unref?.();
  });
  const rodada = corpo();
  rodada.catch(() => {});
  try {
    await Promise.race([rodada, estouro]);
  } finally {
    clearTimeout(cronometro);
  }
}

const LIMITE_ERRO = 300;
const RECUSA_DE_LOGIN = 'Gmail recusou o usuário ou a senha de app';

/** Texto do erro para mostrar: sem a senha (nem a versão sem espaços), curto e sem o que o servidor devolveu no login. */
export function textoDoErro(erro, senha) {
  if (erro?.authenticationFailed) return RECUSA_DE_LOGIN;
  let texto = String(erro?.message ?? erro);
  for (const segredo of new Set([senha, String(senha).replace(/\s+/g, '')])) {
    if (segredo) texto = texto.split(segredo).join('***');
  }
  return texto.slice(0, LIMITE_ERRO);
}

export function criarLeitorGmail({ db, usuario, abrirCaixa, notificar, agora = () => new Date(), intervaloMs, senha = '', limiteDaRodadaMs = LIMITE_DA_RODADA_MS, remetentes = [], aoReceber, limiteDaVarreduraMs = 10 * 60 * 1000 }) {
  const ligado = Boolean(usuario && abrirCaixa);
  let ultimaVerificacao = null;
  let ultimoErro = null;
  let timer = null;
  let emAndamento = false;

  async function rodarUmaVez() {
    if (emAndamento) return;
    emAndamento = true;
    try {
      const controle = { caixa: null, encerrada: false };
      const corpo = async () => {
        avisarLembretes(db, notificar, agora());
        if (ligado) await lerCaixa({ db, usuario, abrirCaixa, notificar, agora: agora(), remetentes, aoReceber }, controle);
      };
      await comLimiteDeTempo(corpo, controle, limiteDaRodadaMs);
      if (ultimoErro) console.log('leitor do Gmail: recuperado');
      ultimoErro = null;
    } catch (erro) {
      const texto = textoDoErro(erro, senha);
      if (texto !== ultimoErro) console.error(`leitor do Gmail: ${texto}`);
      ultimoErro = texto;
    } finally {
      emAndamento = false;
    }
    ultimaVerificacao = agora().toISOString();
  }

  function iniciar() {
    if (timer) return;
    void rodarUmaVez();
    timer = setInterval(() => void rodarUmaVez(), intervaloMs);
    timer.unref?.();
  }

  function parar() {
    if (timer) clearInterval(timer);
    timer = null;
  }

  /**
   * Varredura única: relê as mensagens dos últimos `dias` dias, da mais antiga para a mais nova, só para cadastrar
   * anomalias (CEs, avisos da JBS). Não notifica ninguém: os avisos que o leitor devolveria são descartados.
   * @returns {Promise<{ lidas: number }>}
   */
  async function varrerAnomalias({ dias }) {
    if (!ligado || !aoReceber) throw new Error('leitor do Gmail desligado');
    const desde = new Date(agora().getTime() - Math.max(1, Math.min(Number(dias) || 60, 120)) * MS_POR_DIA);
    const controle = { caixa: null, encerrada: false };
    let lidas = 0;
    const corpo = async () => {
      const caixa = await abrirCaixa();
      controle.caixa = caixa;
      try {
        const mensagens = [...(await caixa.buscarDesde(desde))].sort((a, b) => new Date(a.recebidaEm) - new Date(b.recebidaEm));
        for (const mensagem of mensagens) {
          if (controle.encerrada) return;
          if (caixa.lerCorpo && aoReceber.querCorpo?.(mensagem)) mensagem.corpoHtml = await caixa.lerCorpo(mensagem).catch(() => null);
          aoReceber(mensagem);
          lidas += 1;
        }
      } finally {
        await fecharSemFalhar(caixa);
      }
    };
    // conexão que trava não pode deixar a varredura "rodando" para sempre
    await comLimiteDeTempo(corpo, controle, limiteDaVarreduraMs);
    return { lidas };
  }

  return { rodarUmaVez, iniciar, parar, varrerAnomalias, estado: () => ({ ligado, ultimaVerificacao, ultimoErro }) };
}
