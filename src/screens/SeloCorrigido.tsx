import { useEffect, useState } from 'react';
import { api, type CorrecaoPedido } from '../api';

const VALIDADE_MS = 15_000;
let guardado: { em: number; lista: Promise<CorrecaoPedido[]> } | null = null;

/** Uma consulta serve a tela inteira: são muitos cartões olhando a mesma lista. */
function buscar() {
  if (!guardado || Date.now() - guardado.em > VALIDADE_MS) {
    const lista = api.correcoesDePedidos().then((r) => r.correcoes);
    guardado = { em: Date.now(), lista };
    lista.catch((causa) => {
      guardado = null;
      console.warn('não consegui ler as correções de pedido:', causa);
    });
  }
  return guardado.lista;
}

/** Depois de corrigir, o selo tem de aparecer na hora. */
export function esquecerCorrecoes() {
  guardado = null;
}

/** Correções de um pedido, da mais nova para a mais antiga. */
export function useCorrecoes(numero: string, categoria: string) {
  const [lista, setLista] = useState<CorrecaoPedido[]>([]);
  useEffect(() => {
    let vivo = true;
    buscar().then(
      (todas) => {
        const alvo = categoria === 'PCS' ? 'PÇS' : categoria;
        if (vivo) setLista(todas.filter((c) => c.numero === numero && c.categoria.split('-').includes(alvo)));
      },
      () => undefined, // já registrado em buscar(); sem a lista, só não aparece o selo
    );
    return () => {
      vivo = false;
    };
  }, [numero, categoria]);
  return lista;
}

const quando = (iso: string) =>
  new Date(iso).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }).replace(',', '');

export function ListaDoQueMudou({ correcao }: { correcao: Pick<CorrecaoPedido, 'mudancas' | 'cartao'> }) {
  return (
    <div className="correcao-lista">
      {correcao.mudancas.length ? (
        <ul>
          {correcao.mudancas.map((linha, i) => (
            <li key={i}>{linha}</li>
          ))}
        </ul>
      ) : (
        <p>Nada mudou em relação à versão anterior.</p>
      )}
      {!correcao.cartao && <p className="alert">O cartão em Cargas não foi atualizado.</p>}
    </div>
  );
}

/** Selo "Corrigido dd/mm hh:mm"; ao abrir, o que mudou em cada correção. */
export function SeloCorrigido({ numero, categoria }: { numero: string; categoria: string }) {
  const lista = useCorrecoes(numero, categoria);
  if (!lista.length) return null;
  return (
    <details className="selo-corrigido" onClick={(evento) => evento.stopPropagation()}>
      <summary>Corrigido {quando(lista[0].corrigidoEm)}</summary>
      {lista.map((c) => (
        <div key={c.corrigidoEm}>
          {lista.length > 1 && <strong>{quando(c.corrigidoEm)}</strong>}
          <ListaDoQueMudou correcao={c} />
        </div>
      ))}
    </details>
  );
}
