import { useEffect, useRef, useState } from 'react';
import { patchDelivery } from '../../sync';
import type { Delivery, Order } from '../../types';

export const LIMITE_ANOTACAO = 300;

/** Anotação da equipe sobre uma entrega. Salva ao sair do campo; só existe na visão Lista. */
export function AnotacaoEntrega({ carro, entrega }: { carro: Order; entrega: Delivery }) {
  const salvo = entrega.listNote ?? '';
  const [rascunho, setRascunho] = useState(salvo);
  const focado = useRef(false);

  useEffect(() => {
    if (!focado.current) setRascunho(salvo);
  }, [salvo]);

  const salvar = () => {
    focado.current = false;
    const texto = rascunho.trim().slice(0, LIMITE_ANOTACAO);
    setRascunho(texto);
    if (texto !== salvo) void patchDelivery(carro, entrega.seq, { listNote: texto || null });
  };

  return (
    <label className={`cargas-anotacao ${salvo ? 'preenchida' : ''}`}>
      <span className="cargas-anotacao-titulo">
        {entrega.name}
        {entrega.city ? <small> · {entrega.city}</small> : null}
      </span>
      <textarea
        rows={2}
        value={rascunho}
        maxLength={LIMITE_ANOTACAO}
        placeholder="Anotar sobre esta entrega"
        aria-label={`Anotação da entrega ${entrega.seq} (${entrega.name})`}
        onFocus={() => {
          focado.current = true;
        }}
        onChange={(evento) => setRascunho(evento.target.value)}
        onBlur={salvar}
        onClick={(evento) => evento.stopPropagation()}
      />
    </label>
  );
}
