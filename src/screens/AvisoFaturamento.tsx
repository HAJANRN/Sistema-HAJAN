import { useState } from 'react';
import { ChevronDown, CircleCheck, Receipt, Truck } from 'lucide-react';
import { dispensarAvisoFaturamento, usarPlacaDoFaturamento, useAvisosFaturamento } from '../cargas/avisosFaturamento';

/** Aviso do cartão da carga quando o relatório de faturamento da JBS não bate com o pedido. */
export function AvisoFaturamento({ numero, tipo }: { numero: string; tipo: string }) {
  const avisos = useAvisosFaturamento(numero, tipo);
  const [aberto, setAberto] = useState(false);
  const [ocupado, setOcupado] = useState<number | null>(null);
  const [falha, setFalha] = useState('');
  if (!avisos.length) return null;

  const dispensar = async (id: number) => {
    setOcupado(id);
    try {
      await dispensarAvisoFaturamento(id);
    } finally {
      setOcupado(null);
    }
  };

  const usarPlaca = async (id: number) => {
    setOcupado(id);
    setFalha('');
    try {
      const falhas = await usarPlacaDoFaturamento(id);
      if (falhas.length) setFalha(`Não consegui atualizar tudo: ${falhas.join('; ')}`);
    } catch (causa) {
      setFalha(causa instanceof Error ? causa.message : 'Não consegui atualizar a placa.');
    } finally {
      setOcupado(null);
    }
  };

  return (
    <aside className="aviso-fat" role="status">
      <button type="button" className="aviso-fat-topo" aria-expanded={aberto} onClick={() => setAberto((v) => !v)}>
        <span className="aviso-fat-icone" aria-hidden="true">
          <Receipt size={16} />
        </span>
        <span className="aviso-fat-titulo">
          <strong>Faturamento da JBS não bate</strong>
          <small>{avisos.map((a) => a.rotulo).join(' · ')}</small>
        </span>
        <ChevronDown size={16} className={aberto ? 'aviso-fat-seta aberta' : 'aviso-fat-seta'} aria-hidden="true" />
      </button>
      {aberto && (
        <ul className="aviso-fat-lista">
          {avisos.map((a) => (
            <li key={a.id}>
              <div>
                <span className="aviso-fat-tipo">{a.rotulo}</span>
                <span>{a.detalhe}</span>
              </div>
              <div className="aviso-fat-botoes">
                {a.usaPlaca && (
                  <button type="button" className="btn small" disabled={ocupado === a.id} onClick={() => void usarPlaca(a.id)}>
                    <Truck size={14} aria-hidden="true" /> Usar a placa do faturamento
                  </button>
                )}
                <button type="button" className="btn small ghost" disabled={ocupado === a.id} onClick={() => void dispensar(a.id)}>
                  <CircleCheck size={14} aria-hidden="true" /> Resolvido
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}
      {aberto && falha && <p className="aviso-fat-falha" role="alert">{falha}</p>}
    </aside>
  );
}
