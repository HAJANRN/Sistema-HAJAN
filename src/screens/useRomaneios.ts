import { useEffect, useState } from 'react';

export type Romaneios = Record<string, number[]>;

let guardado: { em: number; pedido: Promise<Romaneios> } | null = null;

/** Quais entregas têm romaneio. Uma consulta serve todos os cartões, renovada a cada 5 minutos. */
export function useRomaneios(): Romaneios {
  const [dados, setDados] = useState<Romaneios>({});
  useEffect(() => {
    if (!guardado || Date.now() - guardado.em > 300_000) {
      guardado = {
        em: Date.now(),
        pedido: fetch('/api/romaneios', { credentials: 'same-origin' })
          .then((r) => (r.ok ? (r.json() as Promise<Romaneios>) : {}))
          .catch(() => ({})),
      };
    }
    let ativo = true;
    void guardado.pedido.then((r) => ativo && setDados(r));
    return () => {
      ativo = false;
    };
  }, []);
  return dados;
}
