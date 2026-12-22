interface Conversa {
  id: number;
  naoLidas: number;
  ultimaMensagem: { criadaEm: string } | null;
}

/** Conversas com mensagem nova desde a última olhada. `vistas` guarda a hora mais recente de cada uma. */
export function mensagensNovas<T extends Conversa>(vistas: ReadonlyMap<number, string> | null, conversas: T[]) {
  const proximas = new Map(vistas ?? []);
  const novas: T[] = [];
  for (const conversa of conversas) {
    const hora = conversa.ultimaMensagem?.criadaEm ?? '';
    if (hora <= (proximas.get(conversa.id) ?? '')) continue;
    proximas.set(conversa.id, hora);
    if (vistas && conversa.naoLidas > 0) novas.push(conversa);
  }
  return { vistas: proximas, novas };
}
