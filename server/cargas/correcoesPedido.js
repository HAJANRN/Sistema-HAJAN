/**
 * O que mudou quando um pedido foi gerado de novo com o mesmo número. A comparação é entre os
 * clones (o que foi para o PDF antes e agora), e fica guardada para o Histórico e o cartão.
 */
const semCodigo = (nome) => String(nome ?? '').replace(/\s*\(\d+\)\s*$/, '').trim();
const ou = (valor) => String(valor ?? '').trim() || '—';

const CAMPOS_PEDIDO = [
  ['data_pedido', 'Emissão'],
  ['data_embarque', 'Embarque'],
  ['data_entrega', 'Entrega'],
  ['unidade', 'Unidade'],
  ['atencao', 'Atenção'],
  ['local', 'Local'],
  ['observacao', 'Observação'],
];
const CAMPOS_ENTREGA = [
  ['cliente', 'cliente'],
  ['destino', 'destino'],
  ['operacao', 'operação'],
  ['pedido_jbs', 'pedido JBS'],
  ['instrucao', 'instrução'],
  ['inst_filial', 'Inst. Filial'],
  ['placa', 'placa'],
  ['motorista', 'motorista'],
  ['transportadora', 'transportadora'],
];

const nomeDaEntrega = (e) => [semCodigo(e.cliente), semCodigo(e.cliente_jbs)].filter(Boolean).join(' - ');
const medida = (p) => `${p.qtd} ${p.unidade}`;

/** Casa cada entrega nova com a antiga pelo pedido JBS e, sem ele, pelo cliente: a posição não conta. */
function parear(antigas, novas) {
  const livres = [...antigas];
  const tirar = (serve) => {
    const i = livres.findIndex(serve);
    return i < 0 ? null : livres.splice(i, 1)[0];
  };
  const pares = novas.map((nova) => [nova.pedido_jbs ? tirar((a) => a.pedido_jbs === nova.pedido_jbs) : null, nova]);
  const completos = pares.map(([antiga, nova]) => [antiga ?? tirar((a) => nomeDaEntrega(a) === nomeDaEntrega(nova)), nova]);
  return { pares: completos, retiradas: livres };
}

function diferencaDeProdutos(nome, antigos = [], novos = []) {
  const livres = [...antigos];
  const linhas = [];
  const incluidos = [];
  for (const novo of novos) {
    const i = livres.findIndex((a) => a.codigo === novo.codigo);
    if (i < 0) {
      incluidos.push(`${nome} — incluído: ${novo.descricao} (${medida(novo)})`);
      continue;
    }
    const [antigo] = livres.splice(i, 1);
    if (medida(antigo) !== medida(novo)) linhas.push(`${nome} — ${novo.descricao}: ${medida(antigo)} → ${medida(novo)}`);
    if (Number(antigo.preco ?? 0) !== Number(novo.preco ?? 0)) {
      linhas.push(`${nome} — ${novo.descricao}, preço: ${antigo.preco ?? 0} → ${novo.preco ?? 0}`);
    }
  }
  return [...linhas, ...incluidos, ...livres.map((p) => `${nome} — retirado: ${p.descricao} (${medida(p)})`)];
}

export function diferencaPedido(antes, depois) {
  const campos = CAMPOS_PEDIDO.filter(([c]) => ou(antes[c]) !== ou(depois[c])).map(
    ([c, rotulo]) => `${rotulo}: ${ou(antes[c])} → ${ou(depois[c])}`,
  );
  const { pares, retiradas } = parear(antes.entregas ?? [], depois.entregas ?? []);
  const entregas = pares.flatMap(([antiga, nova]) => {
    const nome = nomeDaEntrega(nova);
    if (!antiga) return [`Entrega incluída: ${nome}`];
    const linhas = CAMPOS_ENTREGA.filter(([c]) => ou(antiga[c]) !== ou(nova[c])).map(
      ([c, rotulo]) => `${nome} — ${rotulo}: ${ou(antiga[c])} → ${ou(nova[c])}`,
    );
    if ((antiga.peso_manual ?? null) !== (nova.peso_manual ?? null)) {
      linhas.push(`${nome} — peso: ${antiga.peso_manual ?? '—'} kg → ${nova.peso_manual ?? '—'} kg`);
    }
    return [...linhas, ...diferencaDeProdutos(nome, antiga.produtos, nova.produtos)];
  });
  return [...campos, ...entregas, ...retiradas.map((e) => `Entrega retirada: ${nomeDaEntrega(e)}`)];
}

function preparar(db) {
  db.exec(`CREATE TABLE IF NOT EXISTS emissor_pedidos_correcoes (
    numero TEXT NOT NULL, categoria TEXT NOT NULL, corrigido_em TEXT NOT NULL,
    mudancas TEXT NOT NULL, cartao INTEGER NOT NULL)`);
}

export function registrarCorrecao(db, { numero, categoria, mudancas, cartao }, agora = new Date().toISOString()) {
  preparar(db);
  db.prepare('INSERT INTO emissor_pedidos_correcoes VALUES (?, ?, ?, ?, ?)').run(
    String(numero), categoria, agora, JSON.stringify(mudancas), cartao ? 1 : 0,
  );
}

/** Da mais nova para a mais antiga. */
export function listarCorrecoes(db) {
  preparar(db);
  return db
    .prepare('SELECT * FROM emissor_pedidos_correcoes ORDER BY corrigido_em DESC')
    .all()
    .map((l) => ({
      numero: l.numero,
      categoria: l.categoria,
      corrigidoEm: l.corrigido_em,
      mudancas: JSON.parse(l.mudancas),
      cartao: Boolean(l.cartao),
    }));
}

export function renumerarCorrecoes(db, numero, categoria, novo) {
  preparar(db);
  db.prepare('UPDATE emissor_pedidos_correcoes SET numero = ? WHERE numero = ? AND categoria = ?').run(String(novo), String(numero), categoria);
}

export function excluirCorrecoes(db, numero, categoria) {
  preparar(db);
  db.prepare('DELETE FROM emissor_pedidos_correcoes WHERE numero = ? AND categoria = ?').run(String(numero), categoria);
}
