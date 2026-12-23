/**
 * Instrução filial dos pedidos de carne com osso: a JBS responde o e-mail "Pedido Hajan PÇS nº …" com
 * "Segue instrução fechada: 203702". A instrução do e-mail vale: preenche o cartão ou substitui a que estiver lá.
 * Só lê o Gmail.
 */
import { remetenteAutenticado } from '../anomalias/emailsAnomalia.js';

const MS_POR_DIA = 24 * 60 * 60 * 1000;
const DIAS_AO_LIGAR = 30;
const DIAS_DEPOIS = 7;
const ASSUNTO = /Pedido\s+Hajan\s+P[ÇC]S\s+n[º°o.]*\s*(\d+)\s*\(?\s*Embarque\s+([A-Z]{3})\s+(\d{2})\/(\d{2})(?:\/(\d{2,4}))?/i;
// a citação é cortada em duas etapas: o bloco, no HTML; o cabeçalho "De:" (o Outlook põe "<b>De:</b>"), no texto
const BLOCO_CITADO = /<blockquote|class="?gmail_quote/i;
const CABECALHO_CITADO = /\b(?:De|From)\s*:\s|escreveu\s*:/i;
const INSTRUCAO = /instru[çc][ãa]o(?:\s+fechada)?\s*[:-]?\s*(?:INSTR\s*[:.]?\s*)?(\d{6})(?!\d)/i;

const enderecoDe = (de) => String(de ?? '').toLowerCase().replace(/^.*</, '').replace(/>.*$/, '').trim();
const daJbs = (m) => /@(friboi|jbs)\.com\.br$/.test(enderecoDe(m.de)) && remetenteAutenticado(m);

export function pedidoDoAssunto(assunto) {
  const achado = ASSUNTO.exec(String(assunto ?? ''));
  if (!achado) return null;
  const [, numero, unidade, dia, mes, ano] = achado;
  const embarque = ano ? `${ano.length === 2 ? `20${ano}` : ano}-${mes}-${dia}` : '';
  return { numero: Number(numero), unidade: unidade.toUpperCase(), embarque };
}

/** A instrução escrita no texto novo da resposta ('' se não houver). */
export function instrucaoDoTexto(html) {
  const texto = String(html ?? '')
    .split(BLOCO_CITADO)[0]
    .replace(/<(style|script)[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<[^>]*>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&ccedil;/g, 'ç')
    .replace(/&atilde;/g, 'ã')
    .split(CABECALHO_CITADO)[0];
  return INSTRUCAO.exec(texto)?.[1] ?? '';
}

export function criarBuscadorDeInstrucoes({ db, abrirCaixa, pedidosDe, definir, agora = () => new Date(), intervaloMs = 600_000 }) {
  let jaVarreu = false;
  let emAndamento = false;
  let timer = null;

  /** O pedido do assunto; com o número repetido, o do mesmo embarque. */
  const pedidoNoSistema = ({ numero, unidade, embarque }) => {
    const todos = pedidosDe(numero, unidade);
    return todos.find((p) => p.embarque === embarque) ?? todos.at(-1) ?? null;
  };

  async function buscar() {
    db.exec('CREATE TABLE IF NOT EXISTS instr_emails_atualizados (chave TEXT PRIMARY KEY)');
    const visto = db.prepare('SELECT 1 FROM instr_emails_atualizados WHERE chave = ?');
    const marcar = db.prepare('INSERT OR IGNORE INTO instr_emails_atualizados (chave) VALUES (?)');
    const caixa = await abrirCaixa();
    try {
      const dias = jaVarreu ? DIAS_DEPOIS : DIAS_AO_LIGAR;
      // da mais nova para a mais antiga: de cada pedido só a última instrução vale
      const mensagens = (await caixa.buscarDesde(new Date(agora().getTime() - dias * MS_POR_DIA)))
        .filter((m) => ASSUNTO.test(m.assunto ?? '') && daJbs(m))
        .sort((a, b) => b.recebidaEm - a.recebidaEm);
      const resolvidos = new Set();
      for (const m of mensagens) {
        const alvo = pedidoDoAssunto(m.assunto);
        const doPedido = `${alvo.numero}-${alvo.unidade}`;
        if (resolvidos.has(doPedido)) continue;
        if (visto.get(m.chave)) {
          resolvidos.add(doPedido);
          continue;
        }
        const instrucao = instrucaoDoTexto(await caixa.lerCorpo(m));
        if (!instrucao) continue;
        resolvidos.add(doPedido);
        const pedido = pedidoNoSistema(alvo);
        if (!pedido) continue;
        if (!String(pedido.instrucao ?? '').split(/\D+/).includes(instrucao)) definir(pedido.id, instrucao);
        marcar.run(m.chave);
      }
      jaVarreu = true;
    } finally {
      await Promise.resolve(caixa.fechar()).catch(() => {});
    }
  }

  async function rodarUmaVez() {
    if (!abrirCaixa || emAndamento) return;
    emAndamento = true;
    try {
      await buscar();
    } catch (erro) {
      console.error(`instrução filial do Gmail: ${erro.message}`);
    } finally {
      emAndamento = false;
    }
  }

  function iniciar() {
    if (timer || !abrirCaixa) return;
    void rodarUmaVez();
    timer = setInterval(() => void rodarUmaVez(), intervaloMs);
    timer.unref?.();
  }

  return { rodarUmaVez, iniciar };
}
