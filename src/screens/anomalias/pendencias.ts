const EVENTO = 'hajan-anomalias-mudou';

/** As telas avisam quando algo mudou, para o número da aba acompanhar. */
export const avisarPendencias = () => window.dispatchEvent(new Event(EVENTO));

export function aoMudarPendencias(ouvir: () => void) {
  window.addEventListener(EVENTO, ouvir);
  return () => window.removeEventListener(EVENTO, ouvir);
}
