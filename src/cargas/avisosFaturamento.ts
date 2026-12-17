import { useEffect, useState } from 'react';
import { request } from '../api';

const BASE = '/api/anomalias/conferencia-faturamento';

export interface AvisoFaturamento {
  id: number;
  tipo: string;
  rotulo: string;
  pedido: string;
  detalhe: string;
  categorias: string[];
  usaPlaca: boolean;
}

type PorNumero = Record<string, AvisoFaturamento[]>;

/** Os cartões pedem juntos: uma só chamada por tela, repetida só depois de dispensar um aviso. */
let cache: PorNumero | null = null;
let carregando: Promise<void> | null = null;
const ouvintes = new Set<() => void>();

function carregar(): Promise<void> {
  carregando ??= request<PorNumero>(`${BASE}/por-pedido`)
    .then((dados) => {
      cache = dados;
    })
    .catch(() => {
      // sem servidor ou sem permissão, o cartão fica como estava
      cache = cache ?? {};
    })
    .finally(() => {
      carregando = null;
      ouvintes.forEach((avisar) => avisar());
    });
  return carregando;
}

const categoria = (tipo: string) => tipo.toUpperCase().replace('Ç', 'C');

/** Divergências abertas do relatório de faturamento para este pedido (número + tipo do pedido). */
export function useAvisosFaturamento(numero: string, tipo: string): AvisoFaturamento[] {
  const [, setVersao] = useState(0);
  useEffect(() => {
    const avisar = () => setVersao((v) => v + 1);
    ouvintes.add(avisar);
    if (cache === null) void carregar();
    return () => {
      ouvintes.delete(avisar);
    };
  }, []);
  const doNumero = cache?.[numero] ?? [];
  // pedido misto guarda "CXS-PCS": vale se o tipo do cartão é uma das categorias
  return doNumero.filter((a) => a.categorias.length === 0 || a.categorias.includes('') || a.categorias.includes(categoria(tipo)));
}

/** Leva a placa do faturamento para a carga e o pedido gerado; devolve o que não deu certo, se algo falhou. */
export async function usarPlacaDoFaturamento(id: number): Promise<string[]> {
  const resposta = await request<{ falhas: string[] }>(`${BASE}/${id}/usar-placa`, { method: 'POST' });
  cache = null;
  await carregar();
  return resposta.falhas;
}

export async function dispensarAvisoFaturamento(id: number): Promise<void> {
  await request(`${BASE}/${id}/resolver`, { method: 'POST' });
  cache = null;
  await carregar();
}
