import { useState } from 'react';
import { abatimentosApi } from '../../abatimentos/api';
import type { Pedido } from '../../abatimentos/tipos';
import { baixarArquivo } from '../../navegador';

interface Props {
  pedido: Pedido;
  onMudou: () => Promise<void>;
  onErro: (texto: string) => void;
  /** Na aba "Feitos" não há o que marcar. */
  semMarcar?: boolean;
}

export function AcoesDoPedido({ pedido: p, onMudou, onErro, semMarcar }: Props) {
  const [cancelando, setCancelando] = useState(false);

  const agir = async (acao: () => Promise<unknown>) => {
    try {
      await acao();
      setCancelando(false);
      await onMudou();
    } catch (causa) {
      onErro(causa instanceof Error && causa.message ? causa.message : 'Não consegui atualizar o pedido.');
    }
  };

  const baixar = () =>
    agir(async () => {
      const assinatura = localStorage.getItem('abatimento-assinatura') ?? '';
      const { blob, nome } = await abatimentosApi.formulario({ titulo: p.titulo, aps: p.aps.map((a) => a.titulo), solicitante: assinatura.split('\n')[0] });
      baixarArquivo(blob, nome);
    });

  return cancelando ? (
    <div className="abat-acoes" role="alert">
      <span>Cancelar este pedido?</span>
      <button type="button" className="btn" onClick={() => void agir(() => abatimentosApi.cancelarPedido(p.id))}>
        Sim, cancelar
      </button>
      <button type="button" className="btn ghost" onClick={() => setCancelando(false)}>
        Não
      </button>
    </div>
  ) : (
    <div className="abat-acoes">
      <button type="button" className="link" onClick={() => void baixar()}>
        Baixar formulário
      </button>
      {!semMarcar && p.situacao !== 'entrou' && (
        <button type="button" className="link" onClick={() => void agir(() => abatimentosApi.marcarEntrou(p.id))}>
          O desconto já foi feito
        </button>
      )}
      {!p.prova && (
        <button type="button" className="link" onClick={() => setCancelando(true)}>
          Cancelar pedido
        </button>
      )}
    </div>
  );
}
