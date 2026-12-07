import { useEffect, useState } from 'react';
import { api, type TransporteNotas } from '../api';

/**
 * Transporte (placas, transportadora, motorista) das notas por Inst. Filial. Os cartões pedem
 * um por um; os pedidos do mesmo instante viram uma só chamada ao servidor, e o resultado fica
 * guardado enquanto a tela estiver aberta.
 */
const cache = new Map<string, TransporteNotas | null>();
const pendentes = new Set<string>();
const ouvintes = new Set<() => void>();
let agendado = false;

const soDigitos = (texto: string | null | undefined) => String(texto ?? '').replace(/\D/g, '');

async function buscarPendentes() {
  agendado = false;
  const codigos = [...pendentes];
  pendentes.clear();
  if (!codigos.length) return;
  try {
    const mapa = await api.transporteNotas(codigos);
    for (const codigo of codigos) cache.set(codigo, mapa[codigo] ?? null);
  } catch {
    // Sem servidor (offline) o cartão segue só com o que já tinha; tenta de novo na próxima tela.
    return;
  }
  for (const avisar of ouvintes) avisar();
}

function pedir(codigo: string) {
  if (cache.has(codigo) || pendentes.has(codigo)) return;
  pendentes.add(codigo);
  if (!agendado) {
    agendado = true;
    queueMicrotask(() => void buscarPendentes());
  }
}

/** Transporte das notas da Inst. Filial do pedido; null enquanto não há (ou não houver) notas. */
export function useTransporteNotas(instFilial: string | null | undefined): TransporteNotas | null {
  const codigo = soDigitos(instFilial);
  const [, setVersao] = useState(0);
  useEffect(() => {
    if (!codigo) return;
    const avisar = () => setVersao((v) => v + 1);
    ouvintes.add(avisar);
    pedir(codigo);
    return () => {
      ouvintes.delete(avisar);
    };
  }, [codigo]);
  return codigo ? (cache.get(codigo) ?? null) : null;
}
