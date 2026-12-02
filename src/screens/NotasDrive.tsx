import { useEffect, useState } from 'react';
import { api } from '../api';

/** Mesmo casamento do servidor: número sem zeros à esquerda + série ("107096-1"). */
export function casamentoDaNota(numero: string, serie: string | null | undefined): string | null {
  const n = Number(String(numero ?? '').replace(/\D/g, ''));
  if (!n) return null;
  const s = serie == null || String(serie).trim() === '' ? null : Number(String(serie).replace(/\D/g, ''));
  return s == null || Number.isNaN(s) ? `${n}` : `${n}-${s}`;
}

// Um único pedido ao servidor para a tela toda; renova a cada 5 minutos.
const VALIDADE_MS = 5 * 60 * 1000;
let cache: { quando: number; pdfs: Record<string, string> } | null = null;
let pendente: Promise<Record<string, string>> | null = null;
const ouvintes = new Set<(pdfs: Record<string, string>) => void>();

function carregarPdfs() {
  if (pendente) return pendente;
  pendente = api
    .pdfsDrive()
    .then((resposta) => resposta.pdfs ?? {})
    .catch(() => cache?.pdfs ?? {})
    .then((pdfs) => {
      cache = { quando: Date.now(), pdfs };
      pendente = null;
      ouvintes.forEach((ouvir) => ouvir(pdfs));
      return pdfs;
    });
  return pendente;
}

/** Casamento ("107096-1") → chave das notas que têm DANFE na pasta do Drive. */
export function usePdfsDrive(): Record<string, string> {
  const [pdfs, setPdfs] = useState<Record<string, string>>(cache?.pdfs ?? {});
  useEffect(() => {
    ouvintes.add(setPdfs);
    if (!cache || Date.now() - cache.quando > VALIDADE_MS) void carregarPdfs();
    return () => {
      ouvintes.delete(setPdfs);
    };
  }, []);
  return pdfs;
}

/** Endereço do DANFE da nota, ou null quando ela não está no Drive. */
export function linkDanfe(
  pdfs: Record<string, string>,
  numero: string,
  serie: string | null | undefined,
): string | null {
  const casamento = casamentoDaNota(numero, serie);
  const chave = casamento ? (pdfs[casamento] ?? pdfs[casamento.split('-')[0]]) : undefined;
  return chave ? `/api/notas/${chave}/pdf` : null;
}
