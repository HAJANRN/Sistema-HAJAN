/**
 * Notificação do Windows para quando a pessoa está em outra aba ou em outro programa. Vale só com
 * o sistema aberto em alguma aba, e depois que ela clicou em "Permitir" no navegador.
 */
export type CorNotificacao = typeof Notification;

interface Aviso {
  id: number;
  titulo: string;
  corpo: string;
  abrir: () => void;
}

export const notificacaoDoNavegador = (): CorNotificacao | undefined =>
  typeof Notification === 'undefined' ? undefined : Notification;

export function avisarForaDaAba(
  { id, titulo, corpo, abrir }: Aviso,
  {
    fora = document.hidden || !document.hasFocus(),
    Notificacao = notificacaoDoNavegador(),
  }: { fora?: boolean; Notificacao?: CorNotificacao } = {},
) {
  if (!fora || Notificacao?.permission !== 'granted') return;
  try {
    // a mesma tag em duas abas abertas mostra um aviso só
    const nota = new Notificacao(titulo, { body: corpo, tag: `hajan-${id}`, icon: '/icon-192.png' });
    nota.onclick = () => {
      globalThis.window?.focus();
      nota.close();
      abrir();
    };
  } catch (erro) {
    // no celular o navegador não deixa a página criar a notificação: fica o aviso dentro do sistema
    console.warn('não consegui avisar fora da aba:', erro);
  }
}
