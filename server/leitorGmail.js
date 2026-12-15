/**
 * Leitor da caixa de entrada do Gmail: quando alguém responde o e-mail de uma prorrogação (o assunto
 * traz o número de uma das notas), marca a prorrogação como respondida e avisa logística e vendas.
 * Também lembra, depois de 2 dias, das prorrogações que ficaram sem resposta.
 */
import { abertas, anotarLembrete, devendoLembrete, marcarRespondida } from './prorrogacoes.js';
import { criarNotificacaoUmaVez } from './notificacoes.js';

const MS_POR_DIA = 24 * 60 * 60 * 1000;
const NOMES_DO_TIPO = { CHQ: 'charque', SPG: 'SPG' };
const EQUIPES_DO_AVISO = ['logistica', 'vendas'];

const enderecoDe = (de) => (/<([^>]+)>/.exec(String(de))?.[1] ?? String(de)).trim().toLowerCase();
const contemNota = (assunto, nota) => new RegExp(`(?<!\\d)${nota}(?!\\d)`).test(assunto);

/** Prorrogações abertas que esta mensagem responde: outra pessoa, depois do registro, nota inteira no assunto. */
export function casarResposta(mensagem, abertasAgora, propriaConta) {
  if (enderecoDe(mensagem.de) === String(propriaConta).trim().toLowerCase()) return [];
  const assunto = String(mensagem.assunto ?? '');
  return abertasAgora.filter(
    (p) => mensagem.recebidaEm > new Date(p.criadaEm) && p.notas.some((nota) => contemNota(assunto, nota)),
  );
}

const tituloDe = (p, acao) => `Pedido ${p.numero} (${NOMES_DO_TIPO[p.tipo] ?? p.tipo}): prorrogação ${acao}`;

/** Liga o aviso ao banco de notificações (uma vez por chave). */
export function notificadorDoBanco(db) {
  return ({ titulo, mensagem, chave }) =>
    criarNotificacaoUmaVez(db, chave, { titulo, mensagem, equipes: EQUIPES_DO_AVISO, rota: 'cargas' });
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
  for (const p of casadas) {
    marcarRespondida(db, p.id, { origem: 'email', remetente: mensagem.de, assuntoResposta: mensagem.assunto });
  }
  notificar({
    titulo: tituloDe(casadas[0], 'respondida'),
    mensagem: `${mensagem.de}\n${mensagem.assunto}`,
    chave: `prorrogacao-resposta-${mensagem.chave}`,
  });
}

async function lerCaixa({ db, usuario, abrirCaixa, notificar }) {
  const pendentes = abertas(db);
  if (pendentes.length === 0) return;
  const caixa = await abrirCaixa();
  try {
    const desde = new Date(Math.min(...pendentes.map((p) => new Date(p.criadaEm).getTime())));
    const mensagens = await caixa.buscarDesde(desde);
    for (const mensagem of mensagens) {
      const casadas = casarResposta(mensagem, abertas(db), usuario);
      if (casadas.length) registrarResposta(db, notificar, mensagem, casadas);
    }
  } finally {
    await caixa.fechar().catch(() => {});
  }
}

const semSenha = (texto, senha) => (senha ? texto.split(senha).join('***') : texto);

export function criarLeitorGmail({ db, usuario, abrirCaixa, notificar, agora = () => new Date(), intervaloMs, senha = '' }) {
  const ligado = Boolean(usuario && abrirCaixa);
  let ultimaVerificacao = null;
  let ultimoErro = null;
  let timer = null;

  async function rodarUmaVez() {
    try {
      avisarLembretes(db, notificar, agora());
      if (ligado) await lerCaixa({ db, usuario, abrirCaixa, notificar });
      ultimoErro = null;
    } catch (erro) {
      ultimoErro = semSenha(String(erro?.message ?? erro), senha);
      console.error(`leitor do Gmail: ${ultimoErro}`);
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

  return { rodarUmaVez, iniciar, parar, estado: () => ({ ligado, ultimaVerificacao, ultimoErro }) };
}
