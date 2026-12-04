export type Coordenada = { lat: number; lon: number };
export type LinhaMunicipio = readonly [nome: string, uf: string, lat: number, lon: number];

const normalizar = (texto: string) =>
  texto
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toUpperCase()
    .replace(/\s+/g, ' ')
    .trim();

/** "MACAIBA|RN": cidade sem acento e sem maiúscula, sempre com a UF; null se faltar uma das duas. */
export function chaveCidade(cidade: string | null | undefined, uf: string | null | undefined): string | null {
  const c = normalizar(String(cidade ?? ''));
  const u = normalizar(String(uf ?? ''));
  return c && u ? `${c}|${u}` : null;
}

/** Busca de coordenada por cidade/UF numa tabela de municípios. */
export function criarBuscaCoordenada(tabela: readonly LinhaMunicipio[]) {
  const mapa = new Map<string, Coordenada>();
  for (const [nome, uf, lat, lon] of tabela) {
    const chave = chaveCidade(nome, uf);
    if (chave) mapa.set(chave, { lat, lon });
  }
  return (cidade: string | null | undefined, uf: string | null | undefined): Coordenada | null => {
    const chave = chaveCidade(cidade, uf);
    return (chave && mapa.get(chave)) || null;
  };
}

/** Distância em linha reta, em km (haversine). */
export function distanciaKm(a: Coordenada, b: Coordenada): number {
  const rad = (g: number) => (g * Math.PI) / 180;
  const dLat = rad(b.lat - a.lat);
  const dLon = rad(b.lon - a.lon);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLon / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.min(1, Math.sqrt(h)));
}
