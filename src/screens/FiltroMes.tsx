import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { rotuloMes, rotuloMesCurto } from '../filtros';

interface Props {
  /** Meses com pedidos (AAAA-MM), do mais recente para o mais antigo, com a contagem. */
  meses: { mes: string; pedidos: number }[];
  valor: string | null;
  onChange: (mes: string | null) => void;
}

/**
 * Filtro de mês num botão expansível: fechado mostra o mês escolhido ("Mês · Nov/2026"); aberto
 * lista os meses que têm pedidos, agrupados por ano, com a quantidade de pedidos de cada um.
 */
export function FiltroMes({ meses, valor, onChange }: Props) {
  const id = useId();
  const painelId = `${id}-painel`;
  const raiz = useRef<HTMLDivElement | null>(null);
  const [aberto, setAberto] = useState(false);

  const porAno = useMemo(() => {
    const grupos = new Map<string, { mes: string; pedidos: number }[]>();
    for (const item of meses) {
      const ano = item.mes.slice(0, 4);
      grupos.set(ano, [...(grupos.get(ano) ?? []), item]);
    }
    return [...grupos.entries()];
  }, [meses]);

  useEffect(() => {
    if (!aberto) return;
    const fora = (evento: MouseEvent) => {
      if (raiz.current && !raiz.current.contains(evento.target as Node)) setAberto(false);
    };
    const esc = (evento: KeyboardEvent) => {
      if (evento.key === 'Escape') setAberto(false);
    };
    document.addEventListener('mousedown', fora);
    document.addEventListener('keydown', esc);
    return () => {
      document.removeEventListener('mousedown', fora);
      document.removeEventListener('keydown', esc);
    };
  }, [aberto]);

  const escolher = (mes: string | null) => {
    onChange(mes);
    setAberto(false);
  };

  return (
    <div className="filtro-mes" ref={raiz}>
      <button
        type="button"
        className={`filtro-mes-botao ${valor ? 'ativo' : ''}`}
        aria-expanded={aberto}
        aria-controls={painelId}
        title={valor ? `Pedidos de ${rotuloMes(valor)}` : 'Filtrar pedidos por mês'}
        onClick={() => setAberto((atual) => !atual)}
      >
        <span className="filtro-mes-rotulo">Mês</span>
        <span className="filtro-mes-valor">{valor ? rotuloMesCurto(valor) : 'Todos'}</span>
        <span className="filtro-mes-seta" aria-hidden="true">
          {aberto ? '▴' : '▾'}
        </span>
      </button>
      {aberto && (
        <div className="filtro-mes-painel" id={painelId} role="group" aria-label="Escolher mês">
          <button
            type="button"
            className={`filtro-mes-opcao todos ${valor === null ? 'ativo' : ''}`}
            aria-pressed={valor === null}
            onClick={() => escolher(null)}
          >
            Todos os meses
          </button>
          {porAno.length === 0 && <p className="filtro-mes-vazio">Nenhum pedido com data de entrega.</p>}
          {porAno.map(([ano, lista]) => (
            <div key={ano} className="filtro-mes-ano">
              <span className="filtro-mes-ano-titulo">{ano}</span>
              <div className="filtro-mes-grade">
                {lista.map((item) => (
                  <button
                    key={item.mes}
                    type="button"
                    className={`filtro-mes-opcao ${valor === item.mes ? 'ativo' : ''}`}
                    aria-pressed={valor === item.mes}
                    title={`${rotuloMes(item.mes)}: ${item.pedidos} pedido${item.pedidos === 1 ? '' : 's'}`}
                    onClick={() => escolher(item.mes)}
                  >
                    <span>{rotuloMesCurto(item.mes).split('/')[0]}</span>
                    <small>{item.pedidos}</small>
                  </button>
                ))}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
