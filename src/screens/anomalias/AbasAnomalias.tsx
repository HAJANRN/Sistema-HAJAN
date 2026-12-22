import { useEffect, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { abatimentosApi } from '../../abatimentos/api';
import { organizar } from '../../abatimentos/situacao';
import { emAndamento } from '../../anomalias/rotulos';
import { api, request } from '../../api';
import { db } from '../../db';
import { limites } from '../../periodo';
import { aoMudarPendencias } from './pendencias';
import '../../vendas.css';
import '../../anomalias.css';

export type VisaoAnomalia = 'nf' | 'entregas' | 'abatimentos' | 'faturamento';

const ABAS: { id: VisaoAnomalia; rotulo: string; conta: string }[] = [
  { id: 'nf', rotulo: 'Notas fiscais', conta: 'em andamento' },
  { id: 'entregas', rotulo: 'Entregas', conta: 'ocorrências em 30 dias' },
  { id: 'abatimentos', rotulo: 'Abatimentos', conta: 'para pedir' },
  { id: 'faturamento', rotulo: 'Conferência do faturamento', conta: 'divergências' },
];

type Contagens = Partial<Record<VisaoAnomalia, number>>;

/** Cada número vem da própria tela; se uma consulta falhar, a aba fica sem número. */
function useContagens(): Contagens {
  const [contagens, setContagens] = useState<Contagens>({});
  const [vez, setVez] = useState(0);
  useEffect(() => aoMudarPendencias(() => setVez((v) => v + 1)), []);

  useEffect(() => {
    let ativo = true;
    const guardar = (id: VisaoAnomalia, total: number) => ativo && setContagens((c) => ({ ...c, [id]: total }));
    const semNumero = (causa: unknown) => console.warn('não consegui contar as pendências:', causa);
    api.anomalias({ etapa: '', tipo: '', q: '' }).then((l) => guardar('nf', l.filter(emAndamento).length)).catch(semNumero);
    abatimentosApi.painel().then((p) => guardar('abatimentos', organizar(p.grupos).paraPedir.length)).catch(semNumero);
    request<{ divergencias: unknown[] }>('/api/anomalias/conferencia-faturamento').then((p) => guardar('faturamento', p.divergencias.length)).catch(semNumero);
    return () => {
      ativo = false;
    };
  }, [vez]);

  const entregas = useLiveQuery(async () => {
    const { de, ate } = limites('30d');
    const pedidos = await db.orders.where('deliveryDate').between(de, ate, true, true).toArray();
    return pedidos.reduce((total, p) => total + p.deliveries.filter((e) => e.reason).length, 0);
  }, []);

  return { ...contagens, entregas };
}

export function AbasAnomalias({ visao, onMudar }: { visao: VisaoAnomalia; onMudar: (nova: VisaoAnomalia) => void }) {
  const contagens = useContagens();
  return (
    <div className="anom-abas" role="group" aria-label="Tipo de anomalia">
      {ABAS.map(({ id, rotulo, conta }) => {
        const total = contagens[id] ?? 0;
        return (
          <button key={id} type="button" aria-pressed={visao === id} onClick={() => onMudar(id)}>
            {rotulo}
            {total > 0 && (
              <span className="anom-conta" title={`${total} ${conta}`}>
                {total > 99 ? '99+' : total}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}
