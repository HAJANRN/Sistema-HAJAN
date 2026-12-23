/** O total vem do PDF; onde o PDF não está (servidor na nuvem), soma o peso das entregas. */
export function pesoDoPedido(total, entregas) {
  if (total != null) return total;
  const soma = entregas.reduce((s, e) => s + (Number(e.weightKg) || 0), 0);
  return soma > 0 ? Math.round(soma * 1000) / 1000 : null;
}
