import { useEffect, useRef, useState } from 'react';
import { Check, Plus } from 'lucide-react';
import { patchOrderFields } from '../../sync';
import type { Order } from '../../types';

export const LIMITE_ANOTACAO = 300;
const AVISO_PERTO_DO_LIMITE = 240;
const MS_DO_SALVO = 1600;

/**
 * Anotação da equipe sobre o pedido, sempre visível na linha da Lista: vazia mostra "Anotar",
 * preenchida mostra o texto. Clicar abre a edição no próprio lugar; Enter ou sair do campo salva
 * (Shift+Enter quebra a linha) e Esc descarta.
 */
export function NotaDoPedido({ carro }: { carro: Order }) {
  const salva = carro.listNote ?? '';
  const [editando, setEditando] = useState(false);
  const [rascunho, setRascunho] = useState(salva);
  const [salvo, setSalvo] = useState(false);
  const campo = useRef<HTMLTextAreaElement>(null);
  const descartar = useRef(false);

  useEffect(() => {
    if (!editando) setRascunho(salva);
  }, [salva, editando]);

  useEffect(() => {
    if (!editando || !campo.current) return;
    campo.current.focus();
    campo.current.setSelectionRange(campo.current.value.length, campo.current.value.length);
  }, [editando]);

  useEffect(() => {
    if (!salvo) return undefined;
    const tempo = window.setTimeout(() => setSalvo(false), MS_DO_SALVO);
    return () => window.clearTimeout(tempo);
  }, [salvo]);

  const ajustarAltura = (elemento: HTMLTextAreaElement) => {
    elemento.style.height = 'auto';
    elemento.style.height = `${elemento.scrollHeight}px`;
  };

  const encerrar = () => {
    setEditando(false);
    if (descartar.current) {
      descartar.current = false;
      setRascunho(salva);
      return;
    }
    const texto = rascunho.trim().slice(0, LIMITE_ANOTACAO);
    setRascunho(texto);
    if (texto === salva) return;
    void patchOrderFields(carro, { listNote: texto || null });
    setSalvo(true);
  };

  if (editando) {
    return (
      <div className="nota-pedido editando" onClick={(evento) => evento.stopPropagation()}>
        <textarea
          ref={campo}
          rows={2}
          value={rascunho}
          maxLength={LIMITE_ANOTACAO}
          placeholder="Escreva uma anotação sobre este pedido"
          aria-label={`Anotação do pedido ${carro.number}`}
          onChange={(evento) => {
            setRascunho(evento.target.value);
            ajustarAltura(evento.target);
          }}
          onFocus={(evento) => ajustarAltura(evento.target)}
          onBlur={encerrar}
          onKeyDown={(evento) => {
            if (evento.key === 'Enter' && !evento.shiftKey) {
              evento.preventDefault();
              evento.currentTarget.blur();
            } else if (evento.key === 'Escape') {
              descartar.current = true;
              evento.currentTarget.blur();
            }
          }}
        />
        <span className="nota-pedido-rodape">
          {rascunho.length >= AVISO_PERTO_DO_LIMITE && (
            <span className="nota-pedido-contador">
              {rascunho.length}/{LIMITE_ANOTACAO}
            </span>
          )}
          <span>Enter salva · Esc cancela</span>
        </span>
      </div>
    );
  }

  return (
    <button
      type="button"
      className={`nota-pedido ${salva ? 'preenchida' : 'vazia'}`}
      title={salva || undefined}
      aria-label={salva ? `Editar anotação do pedido ${carro.number}: ${salva}` : `Anotar no pedido ${carro.number}`}
      onClick={(evento) => {
        evento.stopPropagation();
        setEditando(true);
      }}
    >
      {salva ? (
        <span className="nota-pedido-texto">{salva}</span>
      ) : (
        <span className="nota-pedido-vazia">
          <Plus size={13} aria-hidden="true" /> Anotar
        </span>
      )}
      {salvo && <Check size={13} className="nota-pedido-ok" aria-label="Salvo" />}
    </button>
  );
}
