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

const CELULA = 'border:1px solid #000;padding:4px 10px;text-align:left';

/** O texto do chamado em HTML: as linhas separadas por " | " viram a tabela das parcelas. */
export function htmlDaMensagem(corpo: string): string {
  const partes: string[] = [];
  let tabela: string[] = [];
  const fechar = () => {
    if (tabela.length) partes.push(`<table style="border-collapse:collapse">${tabela.join('')}</table>`);
    tabela = [];
  };
  for (const linha of corpo.split('\n')) {
    if (linha.includes(' | ')) {
      tabela.push(`<tr>${linha.split(' | ').map((c) => `<td style="${CELULA}">${escapar(c)}</td>`).join('')}</tr>`);
    } else {
      fechar();
      partes.push(linha ? `<div>${escapar(linha)}</div>` : '<div><br></div>');
    }
  }
  fechar();
  return partes.join('');
}
