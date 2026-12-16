/**
 * O chamado de prorrogação vai dentro da conversa antiga (a que tem a autorização), não num e-mail
 * novo: aqui ficam a busca no Gmail, o texto formatado para colar e quem respondeu.
 */
import type { Prorrogacao } from '../types';

export interface Autorizacao {
  nome: string;
  /** AAAA-MM-DD */
  data: string;
}

type Registro = Pick<Prorrogacao, 'etapa' | 'situacao' | 'notas' | 'remetente' | 'respondidaEm'>;

/** "Nome <e@x>" vira "Nome"; só o endereço "ana.souza@x" vira "Ana Souza". */
function nomeDoRemetente(remetente: string): string {
  const nome = remetente.replace(/<[^>]*>/g, '').replace(/"/g, '').trim();
  if (nome && !nome.includes('@')) return nome;
  return (nome || remetente.replace(/[<>]/g, ''))
    .split('@')[0]
    .split(/[._-]+/)
    .filter(Boolean)
    .map((parte) => parte[0].toUpperCase() + parte.slice(1))
    .join(' ');
}

const diaLocal = (iso: string) => {
  const d = new Date(iso);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

/**
 * A resposta mais nova ao pedido de prorrogação de alguma das notas. Resposta não é autorização
 * (pode ser uma recusa): quem usa confirma antes de citar.
 */
export function respostaRegistrada(registros: Registro[], notas: string[]): Autorizacao | null {
  const ultima = registros
    .filter((r) => r.etapa === 'pedido' && r.situacao === 'respondida' && r.remetente && r.respondidaEm)
    .filter((r) => r.notas.some((nota) => notas.includes(nota)))
    .sort((a, b) => b.respondidaEm!.localeCompare(a.respondidaEm!))[0];
  return ultima ? { nome: nomeDoRemetente(ultima.remetente!), data: diaLocal(ultima.respondidaEm!) } : null;
}

export function buscaNoGmail(notas: string[]): string {
  const termos = notas.map((nota) => `subject:${nota}`).join(' ');
  return `https://mail.google.com/mail/u/0/#search/${encodeURIComponent(notas.length > 1 ? `{${termos}}` : termos)}`;
}

const escapar = (texto: string) => texto.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

const CELULA = 'border:1px solid #000;padding:4px 10px';
const RECUO = 'margin-left:48px';
const COLUNA_DOS_DIAS = 2;

/** Cabeçalho em negrito; a coluna dos dias fica centralizada, como no modelo da equipe. */
function linhaDaTabela(celulas: string[], cabecalho: boolean): string {
  const marca = cabecalho ? 'th' : 'td';
  const conteudo = celulas.map((celula, i) => {
    const alinhamento = !cabecalho && i === COLUNA_DOS_DIAS ? 'center' : 'left';
    return `<${marca} style="${CELULA};text-align:${alinhamento}">${escapar(celula)}</${marca}>`;
  });
  return `<tr>${conteudo.join('')}</tr>`;
}

/** "•" é o cliente, "◦" é a nota; as linhas com " | " viram a tabela das parcelas daquela nota. */
export function htmlDaMensagem(corpo: string): string {
  const partes: string[] = [];
  let tabela: string[] = [];
  const fechar = () => {
    if (tabela.length) partes.push(`<table style="border-collapse:collapse;${RECUO}">${tabela.join('')}</table>`);
    tabela = [];
  };
  for (const linha of corpo.split('\n')) {
    if (linha.includes(' | ')) {
      tabela.push(linhaDaTabela(linha.split(' | '), tabela.length === 0));
      continue;
    }
    fechar();
    if (linha.startsWith('• ')) partes.push(`<ul><li><strong>${escapar(linha.slice(2))}</strong></li></ul>`);
    else if (linha.startsWith('◦ ')) partes.push(`<ul style="list-style-type:circle;${RECUO}"><li><strong>${escapar(linha.slice(2))}</strong></li></ul>`);
    else partes.push(linha ? `<div>${escapar(linha)}</div>` : '<div><br></div>');
  }
  fechar();
  return partes.join('');
}
