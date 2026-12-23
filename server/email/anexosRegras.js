/**
 * Quais anexos do Gmail o servidor importa sozinho. As regras (remetente, assunto e nome do arquivo)
 * são as mesmas dos scripts do Google (scripts/apps-script/precos-gmail.gs e abatimentos-gmail.gs).
 * Só vale o anexo mais recente de cada tipo, de remetente que o Gmail confirmou ser quem diz ser.
 */
import { remetenteAutenticado } from '../anomalias/emailsAnomalia.js';

export const TAMANHO_MAXIMO = 20 * 1024 * 1024;
const DOMINIO_DA_JBS = 'friboi.com.br';

/** `dias`: até onde olhar para trás. `prazoDias`: sem anexo novo além disso, a tela e o sino avisam. */
export const REGRAS = [
  { tipo: 'precos', assunto: '', nome: /^TABELA.*\.XLSX$/, dominio: DOMINIO_DA_JBS, dias: 10, prazoDias: 8 },
  { tipo: 'ap', assunto: 'POSIÇÃO TÍTULO', nome: /^APS DISPONIVEIS.*\.XLSX$/, dominio: DOMINIO_DA_JBS, dias: 7, prazoDias: 3 },
  { tipo: 'titulos', assunto: 'POSIÇÃO TÍTULO', nome: /^POSICAO DE TITULO - HAJAN.*\.XLSX$/, dominio: DOMINIO_DA_JBS, dias: 7, prazoDias: 3 },
  { tipo: 'ra', assunto: 'RAs Assinatura', nome: /^RA AGUARDANDO ASSINATURA.*\.XLSX$/, dominio: DOMINIO_DA_JBS, dias: 7, prazoDias: 3 },
  { tipo: 'faturamento', assunto: '', nome: /^FATURAMENTO HAJAN.*\.XLSX$/, dominio: DOMINIO_DA_JBS, dias: 7, prazoDias: 3 },
];

/** Sem acento, sem apóstrofo, em maiúsculas: o nome do arquivo e o assunto chegam escritos de muitas formas. */
export function normalizarNome(nome) {
  return String(nome ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ´’'`]/g, '')
    .toUpperCase()
    .trim();
}

const enderecoDe = (de) => (/<([^>]*)>\s*$/.exec(String(de).toLowerCase())?.[1] ?? String(de).toLowerCase()).trim();

function remetenteVale(regra, mensagem, precosRemetente) {
  const endereco = enderecoDe(mensagem.de);
  if (regra.tipo === 'precos' && precosRemetente) return endereco === String(precosRemetente).trim().toLowerCase();
  return endereco.endsWith(`@${regra.dominio}`);
}

/** Todas as palavras da regra aparecem no assunto (como a busca por assunto do Gmail). */
function assuntoVale(regra, mensagem) {
  if (!regra.assunto) return true;
  const assunto = normalizarNome(mensagem.assunto);
  return normalizarNome(regra.assunto).split(/\s+/).every((palavra) => assunto.includes(palavra));
}

/** Um candidato por tipo: o anexo da mensagem mais recente que passa nas regras. */
export function escolherAnexos(mensagens, regras = REGRAS, { precosRemetente = '' } = {}) {
  const escolhidos = [];
  for (const regra of regras) {
    let melhor = null;
    for (const mensagem of mensagens) {
      if (!remetenteVale(regra, mensagem, precosRemetente) || !assuntoVale(regra, mensagem)) continue;
      if (!remetenteAutenticado({ de: mensagem.de, autenticacao: mensagem.autenticacao })) continue;
      const anexo = (mensagem.anexos ?? []).find(
        (a) => regra.nome.test(normalizarNome(a.nome)) && a.tamanho > 0 && a.tamanho <= TAMANHO_MAXIMO,
      );
      if (!anexo) continue;
      if (melhor && melhor.dataEmail >= mensagem.recebidaEm) continue;
      melhor = {
        tipo: regra.tipo,
        uid: mensagem.uid,
        parte: anexo.parte,
        nome: anexo.nome,
        tamanho: anexo.tamanho,
        chave: `${mensagem.chave}|${normalizarNome(anexo.nome)}|${anexo.tamanho}`,
        dataEmail: mensagem.recebidaEm,
      };
    }
    if (melhor) escolhidos.push(melhor);
  }
  return escolhidos;
}
