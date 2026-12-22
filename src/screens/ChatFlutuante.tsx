import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { MessagesSquare, X } from 'lucide-react';
import type { ConversaChat } from '../api';
import { avisarForaDaAba } from '../notificacoes/foraDaAba';
import { ChatScreen } from './ChatScreen';

/** Chat minimizado no canto inferior. O painel fica montado para não perder rascunho nem conversa aberta. */
export function ChatFlutuante() {
  const [aberto, setAberto] = useState(false);
  const [naoLidas, setNaoLidas] = useState(0);
  const lancador = useRef<HTMLButtonElement>(null);
  const painel = useRef<HTMLDivElement>(null);
  const jaAbriu = useRef(false);
  const minimizar = useCallback(() => setAberto(false), []);
  const [alvo, setAlvo] = useState<number | null>(null);
  const alvoAberto = useCallback(() => setAlvo(null), []);
  const [avisos, setAvisos] = useState<ConversaChat[]>([]);
  const abertoRef = useRef(aberto);
  abertoRef.current = aberto;

  const abrirConversa = useCallback((id: number) => {
    setAlvo(id);
    setAberto(true);
  }, []);
  const dispensar = (id: number) => setAvisos((atuais) => atuais.filter((aviso) => aviso.id !== id));

  const avisar = useCallback(
    (novas: ConversaChat[]) => {
      for (const conversa of novas) {
        avisarForaDaAba({
          id: Date.parse(conversa.ultimaMensagem?.criadaEm ?? ''),
          titulo: conversa.pessoa.nome,
          corpo: conversa.ultimaMensagem?.texto ?? '',
          abrir: () => abrirConversa(conversa.id),
        });
      }
      if (abertoRef.current) return;
      // um aviso por conversa, os três mais recentes
      setAvisos((atuais) => [...atuais.filter((a) => !novas.some((n) => n.id === a.id)), ...novas].slice(-3));
    },
    [abrirConversa],
  );

  // o foco acompanha: entra no painel ao abrir e volta ao botão ao minimizar
  useEffect(() => {
    if (aberto) {
      setAvisos([]);
      jaAbriu.current = true;
      painel.current?.focus();
    } else if (jaAbriu.current) {
      lancador.current?.focus();
    }
  }, [aberto]);

  const rotulo = naoLidas > 0 ? `Abrir chat, ${naoLidas} ${naoLidas === 1 ? 'mensagem não lida' : 'mensagens não lidas'}` : 'Abrir chat';

  return (
    <>
      <button
        ref={lancador}
        type="button"
        className="chat-lancador"
        hidden={aberto}
        aria-label={rotulo}
        aria-expanded={aberto}
        aria-controls="chat-painel"
        title="Chat"
        onClick={() => setAberto(true)}
      >
        <MessagesSquare size={24} aria-hidden="true" />
        {naoLidas > 0 && (
          <span key={naoLidas} className="chat-lancador-selo" aria-hidden="true">
            {naoLidas > 99 ? '99+' : naoLidas}
          </span>
        )}
      </button>
      <div
        ref={painel}
        id="chat-painel"
        className="chat-painel"
        role="dialog"
        aria-label="Chat"
        tabIndex={-1}
        hidden={!aberto}
        onKeyDown={(evento) => {
          if (evento.key === 'Escape') minimizar();
        }}
      >
        <ChatScreen
          aberto={aberto}
          onMinimizar={minimizar}
          onNaoLidas={setNaoLidas}
          onNovas={avisar}
          alvo={alvo}
          onAlvoAberto={alvoAberto}
        />
      </div>
      {createPortal(
        <div className="chat-avisos" role="status" aria-live="polite">
          {avisos.map((aviso) => (
            // a chave muda a cada mensagem para o tempo recomeçar
            <div key={`${aviso.id}-${aviso.ultimaMensagem?.criadaEm}`} className="notif-popup">
              <button type="button" className="notif-popup-corpo" onClick={() => abrirConversa(aviso.id)}>
                <span className="notif-icone">
                  <MessagesSquare size={18} aria-hidden="true" />
                </span>
                <span className="notif-corpo">
                  <span className="notif-popup-titulo">{aviso.pessoa.nome}</span>
                  <span className="notif-popup-texto">{aviso.ultimaMensagem?.texto}</span>
                </span>
              </button>
              <button type="button" className="notif-popup-fechar" aria-label={`Fechar aviso de ${aviso.pessoa.nome}`} onClick={() => dispensar(aviso.id)}>
                <X size={15} aria-hidden="true" />
              </button>
              <span className="notif-popup-tempo" onAnimationEnd={() => dispensar(aviso.id)} />
            </div>
          ))}
        </div>,
        document.body,
      )}
    </>
  );
}
