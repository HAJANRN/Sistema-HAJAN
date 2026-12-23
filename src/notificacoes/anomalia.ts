/** De que anomalia o aviso fala, para o clique abrir direto nela (pelas NFs ou pela CE escritas nele). */
export interface AnomaliaDoAviso {
  nfs: string[];
  ce: string | null;
}

/** "233.724" e "000233724" são a mesma nota. */
const numero = (valor: string) => valor.replace(/\D/g, '').replace(/^0+/, '');

export function anomaliaDoAviso({ titulo, mensagem }: { titulo: string; mensagem: string }): AnomaliaDoAviso | null {
  const texto = `${titulo}\n${mensagem}`;
  const grupos = texto.matchAll(/\bNFs?\b[ \t]*(?:JBS[ \t]*)?(?:n[º°.o]*[ \t]*)?(\d[\d.]*(?:[ \t]*(?:,|\/|\be\b)[ \t]*\d[\d.]*)*)/gi);
  const nfs = [...new Set([...grupos].flatMap((g) => g[1].split(/,|\/|\be\b/).map(numero).filter(Boolean)))];
  const ce = /\bCE\s*(?:n[º°.o]*\s*)?(\d+\/\d+)/i.exec(texto)?.[1] ?? null;
  return nfs.length || ce ? { nfs, ce } : null;
}

export function acharAnomalia<T extends { nf: string | number | null; ce?: string | null }>(
  lista: T[],
  alvo: AnomaliaDoAviso | null,
): T | undefined {
  if (!alvo) return undefined;
  const porNf = alvo.nfs.map((nf) => lista.find((a) => numero(String(a.nf ?? '')) === nf)).find(Boolean);
  return porNf ?? (alvo.ce ? lista.find((a) => a.ce?.replace(/\s/g, '') === alvo.ce) : undefined);
}
