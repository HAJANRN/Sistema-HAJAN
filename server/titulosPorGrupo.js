/** Títulos da HAJAN em aberto por grupo (centralizador), a partir da última posição de títulos importada. */
export function titulosEmAbertoPorGrupo(db) {
  try {
    const centavos = new Map();
    for (const { dados } of db.prepare("SELECT dados FROM abat_linhas WHERE tipo = 'titulos'").all()) {
      const { grupo, saldo } = JSON.parse(dados);
      if (!grupo) continue;
      centavos.set(String(grupo), (centavos.get(String(grupo)) ?? 0) + (Number(saldo) || 0));
    }
    const posicaoEm = db.prepare("SELECT em FROM abat_importacoes WHERE tipo = 'titulos'").get()?.em ?? null;
    return { posicaoEm, grupos: Object.fromEntries([...centavos].map(([g, c]) => [g, Math.round(c) / 100])) };
  } catch (erro) {
    if (/no such table/i.test(String(erro?.message))) return { posicaoEm: null, grupos: {} };
    throw erro;
  }
}
