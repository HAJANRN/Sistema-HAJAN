/**
 * Clones do Emissor antigo guardam o produto junto ("40 - C. Mole") e a operação por extenso
 * ("Operação 9"). Aqui viram o formato atual; clone já no formato atual passa igual.
 */
export function normalizarClone(clone) {
  const produto = (p) => {
    if (p.codigo !== undefined) return p;
    const partes = /^\s*(\S+)\s*-\s*(.*)$/.exec(String(p.produto ?? ''));
    return { ...p, codigo: partes?.[1] ?? '', descricao: partes?.[2] ?? String(p.produto ?? '') };
  };
  return {
    ...clone,
    entregas: (clone.entregas ?? []).map((entrega) => ({
      ...entrega,
      operacao: /9/.test(String(entrega.operacao)) ? 9 : 3,
      produtos: (entrega.produtos ?? []).map(produto),
    })),
  };
}
