import { useEffect, useRef, useState } from 'react';

interface Props {
  /** Devolve a mensagem de erro quando não conseguiu cancelar; null quando deu certo. */
  onConfirmar: (motivo: string) => Promise<string | null>;
  onFechar: () => void;
}

/** Pede o motivo do cancelamento da anomalia (mesmo <dialog> do cadastro rápido de vendas). */
export function CancelarDialogo({ onConfirmar, onFechar }: Props) {
  const dialogo = useRef<HTMLDialogElement>(null);
  const campo = useRef<HTMLTextAreaElement>(null);
  const [motivo, setMotivo] = useState('');
  const [erro, setErro] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);

  useEffect(() => {
    const el = dialogo.current;
    if (el && !el.open) el.showModal();
    campo.current?.focus();
    return () => el?.close();
  }, []);

  const confirmar = async () => {
    if (enviando) return;
    if (!motivo.trim()) {
      setErro('Informe o motivo do cancelamento.');
      return;
    }
    setEnviando(true);
    setErro(null);
    const falha = await onConfirmar(motivo.trim());
    if (falha) {
      setErro(falha);
      setEnviando(false);
    }
  };

  return (
    <dialog
      ref={dialogo}
      className="vendas-dialogo"
      aria-labelledby="anomalia-cancelar-titulo"
      onCancel={(event) => {
        event.preventDefault();
        if (!enviando) onFechar();
      }}
    >
      <form
        method="dialog"
        onSubmit={(event) => {
          event.preventDefault();
          void confirmar();
        }}
      >
        <h2 id="anomalia-cancelar-titulo">Cancelar anomalia</h2>
        <p className="hint">O cancelamento não pode ser desfeito. Explique o motivo.</p>
        <label>
          <span>Motivo do cancelamento</span>
          <textarea ref={campo} value={motivo} onChange={(event) => setMotivo(event.target.value)} rows={3} required />
        </label>
        {erro && (
          <p className="alert" role="alert">
            {erro}
          </p>
        )}
        <div className="emissor-acoes">
          <button type="submit" className="btn" disabled={enviando}>
            {enviando ? 'Cancelando…' : 'Cancelar anomalia'}
          </button>
          <button type="button" className="btn ghost" onClick={onFechar} disabled={enviando}>
            Voltar
          </button>
        </div>
      </form>
    </dialog>
  );
}
