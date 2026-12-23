import { useState } from 'react';
import { Hash, Trash2 } from 'lucide-react';
import { usePodeGerir } from './EditarCadastro';

interface Props {
  numero: string;
  categoria?: string;
  /** Devolvem os avisos do servidor (o que não deu para fazer com arquivos). */
  onRenumerar: (novo: string) => Promise<string[]>;
  onExcluir: () => Promise<string[]>;
}

/** "Alterar número" e "Excluir" de um pedido. Só Administração e TI veem. */
export function AcoesDoPedido({ numero, categoria = '', onRenumerar, onExcluir }: Props) {
  const pode = usePodeGerir();
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  if (!pode) return null;

  const executar = async (acao: () => Promise<string[]>) => {
    setOcupado(true);
    setErro(null);
    try {
      const avisos = await acao();
      if (avisos.length) window.alert(avisos.join('\n'));
    } catch (causa) {
      setErro(causa instanceof Error ? causa.message : 'Não consegui concluir.');
    } finally {
      setOcupado(false);
    }
  };

  const renumerar = () => {
    const novo = window.prompt(`Novo número para o pedido ${numero} (${categoria}):`, numero)?.trim();
    if (novo && novo !== numero) void executar(() => onRenumerar(novo));
  };

  const excluir = () => {
    if (window.confirm(`Excluir o pedido ${numero} (${categoria})? Ele sai do sistema.`)) void executar(onExcluir);
  };

  return (
    <div className="pedido-acoes pedido-admin">
      <button type="button" className="btn ghost small" disabled={ocupado} onClick={renumerar}>
        <Hash size={13} aria-hidden="true" /> Alterar número
      </button>
      <button type="button" className="btn ghost small perigo" disabled={ocupado} onClick={excluir}>
        <Trash2 size={13} aria-hidden="true" /> Excluir pedido
      </button>
      {erro && <p className="alert">{erro}</p>}
    </div>
  );
}
