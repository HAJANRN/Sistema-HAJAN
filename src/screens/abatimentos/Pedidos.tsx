import { useState } from 'react';
import { abatimentosApi } from '../../abatimentos/api';
import { dataBr, dinheiro } from '../../abatimentos/regras';
import type { Pedido } from '../../abatimentos/tipos';
import { baixarArquivo } from '../../navegador';

const SITUACOES: Record<Pedido['situacao'], string> = {
  pedido: 'Aguardando a JBS',
  conferir: 'Conferir: o boleto sumiu da lista',
  entrou: 'Desconto feito',
  cancelado: 'Cancelado',
};

export function Pedidos({ pedidos, onMudou, onErro }: { pedidos: Pedido[]; onMudou: () => Promise<void>; onErro: (texto: string) => void }) {
  const [cancelando, setCancelando] = useState<number | null>(null);

  const agir = async (acao: () => Promise<unknown>) => {
    try {
      await acao();
      setCancelando(null);
      await onMudou();
    } catch (causa) {
      onErro(causa instanceof Error && causa.message ? causa.message : 'Não consegui atualizar o pedido.');
    }
  };

  const baixar = (p: Pedido) =>
    agir(async () => {
      const assinatura = localStorage.getItem('abatimento-assinatura') ?? '';
      const { blob, nome } = await abatimentosApi.formulario({ titulo: p.titulo, aps: p.aps.map((a) => a.titulo), solicitante: assinatura.split('\n')[0] });
      baixarArquivo(blob, nome);
    });

  const vivos = pedidos.filter((p) => p.situacao !== 'cancelado');
  if (!vivos.length) return <section className="empty"><h3>Nenhum pedido aguardando</h3></section>;

  return (
    <ul className="abat-lista">
      {vivos.map((p) => (
        <li key={p.id} className="card">
          <div className="abat-topo">
            <span>
              {p.cliente.nome}
              <small>
                Desconto no boleto da nota {p.nf}, que vence em {dataBr(p.vencimento)}
              </small>
              <small>
                Enviado em {new Date(p.criadoEm).toLocaleDateString('pt-BR')} {p.foraDoSistema ? 'fora do sistema' : `por ${p.por}`}
              </small>
            </span>
            <strong>{dinheiro(p.total)}</strong>
          </div>
          <span className={`abat-selo ${p.situacao}`}>{SITUACOES[p.situacao]}</span>
          {cancelando === p.id ? (
            <div className="abat-acoes" role="alert">
              <span>Cancelar este pedido?</span>
              <button type="button" className="btn" onClick={() => void agir(() => abatimentosApi.cancelarPedido(p.id))}>
                Sim, cancelar
              </button>
              <button type="button" className="btn ghost" onClick={() => setCancelando(null)}>
                Não
              </button>
            </div>
          ) : (
            <div className="abat-acoes">
              <button type="button" className="link" onClick={() => void baixar(p)}>
                Baixar formulário
              </button>
              {p.situacao !== 'entrou' && (
                <button type="button" className="link" onClick={() => void agir(() => abatimentosApi.marcarEntrou(p.id))}>
                  O desconto já foi feito
                </button>
              )}
              <button type="button" className="link" onClick={() => setCancelando(p.id)}>
                Cancelar pedido
              </button>
            </div>
          )}
        </li>
      ))}
    </ul>
  );
}
