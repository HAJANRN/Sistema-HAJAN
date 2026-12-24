/** Separa dos avisos as instruções que só foram deixadas de fora (nada a fazer com elas na caixaria). */
export interface InstrucaoIgnorada {
  instrucao: string;
  instFilial: string;
  categoria: string;
}

const IGNORADA = /^Instrução (\S+) \((\S*)\) ignorada: categoria (\S+) fora da automação de caixaria\.$/;

export function separarAvisos(avisos: string[]): { ignoradas: InstrucaoIgnorada[]; outros: string[] } {
  const ignoradas: InstrucaoIgnorada[] = [];
  const outros: string[] = [];
  for (const aviso of avisos) {
    const achado = IGNORADA.exec(aviso);
    if (achado) ignoradas.push({ instrucao: achado[1], instFilial: achado[2], categoria: achado[3] });
    else outros.push(aviso);
  }
  return { ignoradas, outros };
}
