import type { ReactNode } from 'react';

/** O mesmo topo nas quatro abas de Anomalias: título, resumo e ações. */
export function CabecalhoAba({ titulo, resumo, children }: { titulo: ReactNode; resumo?: ReactNode; children?: ReactNode }) {
  return (
    <header className="anom-topo">
      <div>
        <h2>{titulo}</h2>
        {resumo && <p>{resumo}</p>}
      </div>
      {children && <div className="anom-topo-acoes">{children}</div>}
    </header>
  );
}
