/**
 * Abatimentos pedidos fora do sistema: lê os e-mails "Abatimento NF JBS …" da equipe, registra cada um
 * na aba Abatimentos (para o crédito não ser sugerido de novo) e marca "entrou" quando a JBS responde
 * "Abatimento acatado". Só lê o Gmail.
 */
import XLSX from 'xlsx';
import { registrarPedidoDeFora, marcarEntrou, pedidosSemResposta } from './abatimentos.js';
import { remetenteAutenticado } from '../anomalias/emailsAnomalia.js';

const MS_POR_DIA = 24 * 60 * 60 * 1000;
const DIAS_AO_LIGAR = 90;
const DIAS_DEPOIS = 7;
const TAMANHO_MAXIMO = 5 * 1024 * 1024;
const ASSUNTO = /Abatimento\s+NF\s+JBS\s+(\d+)\s+Vcto\s+([\d/]+)\s*\((.+?)\s+[–—-]\s+Solicita/i;
const RESPOSTA = /^\s*(re|res|enc|fwd?)\s*:/i;

const semAcento = (t) => String(t ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase().trim();
const enderecoDe = (de) => String(de ?? '').toLowerCase().replace(/^.*</, '').replace(/>.*$/, '').trim();
const dia = (v) =>
  typeof v === 'number' ? new Date(Date.UTC(1899, 11, 30) + Math.round(v) * 86400000).toISOString().slice(0, 10) : '';

/** Linhas com AP do formulário da JBS ("Planilha para controle devoluções parciais"). */
export function lerFormulario(buffer) {
  const livro = XLSX.read(buffer, { type: 'buffer' });
  const linhas = XLSX.utils.sheet_to_json(livro.Sheets[livro.SheetNames[0]] ?? {}, { header: 1, raw: true, defval: '' });
  const cabecalho = linhas.findIndex((l) => l.some((c) => semAcento(c) === 'AP') && l.some((c) => semAcento(c).startsWith('VALOR')));
  if (cabecalho < 0) return null;
  const nomes = linhas[cabecalho].map(semAcento);
  const coluna = (comeco) => nomes.findIndex((n) => n.startsWith(comeco));
  const col = {
    cliente: coluna('RAZAO'), codigo: coluna('CODIGO'), vencimento: coluna('VENCIMENTO'), titulo: nomes.indexOf('AR'),
    nfd: coluna('NO REF'), ap: nomes.indexOf('AP'), valor: coluna('VALOR'),
  };
  if (col.nfd < 0) col.nfd = nomes.findIndex((n) => n.includes('DEVOLUCAO'));
  const v = (l, c) => (col[c] < 0 ? '' : l[col[c]]);
  const dados = linhas.slice(cabecalho + 1).filter((l) => /^\d{6,}(-\d+)?$/.test(String(v(l, 'ap')).trim()));
  if (!dados.length) return null;
  const [primeira] = dados;
  return {
    cliente: { nome: String(v(primeira, 'cliente')).trim(), codigo: String(v(primeira, 'codigo')).trim() },
    titulo: String(v(primeira, 'titulo')).trim(),
    vencimento: dia(v(primeira, 'vencimento')),
    aps: dados.map((l) => ({
      titulo: String(v(l, 'ap')).trim(),
      valor: Math.round((Number(v(l, 'valor')) || 0) * 100),
      nfd: String(v(l, 'nfd')).trim(),
    })),
  };
}

/** A JBS disse que acatou? Só vale o texto novo da resposta, não o e-mail citado embaixo. */
export function acatou(html) {
  const texto = String(html ?? '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .split(/\bDe:\s|\bFrom:\s|escreveu:/)[0];
  return /abatimento\s+acatado/i.test(texto) && !/n[ãa]o\s+(\S+\s+)?abatimento\s+acatado|abatimento\s+n[ãa]o/i.test(texto);
}

export function criarBuscadorDeAbatimentos({ db, abrirCaixa, remetentes, agora = () => new Date(), intervaloMs = 600_000 }) {
  const daEquipe = new Set(remetentes.map((r) => r.toLowerCase()));
  let jaVarreu = false;
  let emAndamento = false;
  let timer = null;

  async function buscar() {
    db.exec('CREATE TABLE IF NOT EXISTS abat_emails (chave TEXT PRIMARY KEY)');
    const visto = db.prepare('SELECT 1 FROM abat_emails WHERE chave = ?');
    const marcar = db.prepare('INSERT OR IGNORE INTO abat_emails (chave) VALUES (?)');
    const caixa = await abrirCaixa();
    try {
      const dias = jaVarreu ? DIAS_DEPOIS : DIAS_AO_LIGAR;
      const mensagens = (await caixa.buscarDesde(new Date(agora().getTime() - dias * MS_POR_DIA)))
        .filter((m) => ASSUNTO.test(m.assunto ?? '') && remetenteAutenticado(m))
        .sort((a, b) => a.recebidaEm - b.recebidaEm);
      let falhou = false;
      for (const m of mensagens) {
        if (visto.get(m.chave)) continue;
        const [, nf, , cliente] = ASSUNTO.exec(m.assunto);
        const anexo = (m.anexos ?? []).find((a) => /^FORMULARIO.*ABATIMENTO.*\.XLSX$/.test(semAcento(a.nome)) && a.tamanho <= TAMANHO_MAXIMO);
        if (!anexo || !daEquipe.has(enderecoDe(m.de)) || RESPOSTA.test(m.assunto)) continue;
        try {
          const lido = lerFormulario(await caixa.baixarAnexo(m, anexo.parte, TAMANHO_MAXIMO));
          if (lido) {
            registrarPedidoDeFora(db, { ...lido, nf, cliente: { ...lido.cliente, nome: lido.cliente.nome || cliente } }, m.recebidaEm);
          } else console.error(`abatimento da NF ${nf}: não achei as AP no formulário`);
          marcar.run(m.chave);
        } catch (erro) {
          falhou = true;
          console.error(`abatimento da NF ${nf}: ${erro.message}`);
        }
      }
      // respostas da JBS, depois de todos os pedidos registrados
      for (const m of mensagens) {
        if (!/@jbs\.com\.br$/.test(enderecoDe(m.de)) || visto.get(m.chave)) continue;
        const [, nf, vcto] = ASSUNTO.exec(m.assunto);
        const abertos = pedidosSemResposta(db, nf, vcto.split('/').reverse().join('-'), m.recebidaEm.toISOString());
        if (!abertos.length) continue;
        if (acatou(await caixa.lerCorpo(m))) for (const p of abertos) marcarEntrou(db, p.id, { aceitoEm: m.recebidaEm.toISOString() });
        marcar.run(m.chave);
      }
      if (!falhou) jaVarreu = true;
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
      console.error(`abatimentos do Gmail: ${erro.message}`);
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
