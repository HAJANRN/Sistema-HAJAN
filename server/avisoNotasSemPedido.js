/**
 * Avisa quando chega nota fiscal do Drive que não pertence a nenhum pedido interno. Cada carga
 * (Inst. Filial) ou nota solta avisa uma vez só. A nota só conta depois de um tempo no sistema:
 * a ligação com o pedido (faturamento do ERP, instrução) pode levar alguns minutos.
 */
const CARENCIA_MS = 2 * 60 * 60_000;
const INICIO = '__inicio__';
const MAX_CLIENTES_NO_AVISO = 5;

const BRL = (v) => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

export function avisarNotasSemPedido(db, cargas, criar, agora = Date.now()) {
  db.exec('BEGIN IMMEDIATE');
  try {
    anotarEAvisar(db, cargas, criar, agora);
    db.exec('COMMIT');
  } catch (erro) {
    db.exec('ROLLBACK');
    throw erro;
  }
}

const maduras = (carga, agora) =>
  carga.notas.every((n) => !n.atualizado_em || agora - Date.parse(n.atualizado_em) >= CARENCIA_MS);

function anotarEAvisar(db, cargas, criar, agora) {
  db.exec('CREATE TABLE IF NOT EXISTS notas_sem_pedido_avisadas (chave TEXT PRIMARY KEY, em TEXT NOT NULL)');
  const anotar = db.prepare('INSERT OR IGNORE INTO notas_sem_pedido_avisadas (chave, em) VALUES (?, ?)');
  const em = new Date(agora).toISOString();
  // na primeira passada só anota: não despeja um aviso para cada nota antiga
  const primeira = anotar.run(INICIO, em).changes > 0;
  for (const carga of cargas) {
    if (!maduras(carga, agora)) continue;
    const chave = carga.instFilial ? `inst:${carga.instFilial}` : `nota:${carga.notas[0].chave}`;
    if (anotar.run(chave, em).changes === 0 || primeira) continue;
    const numeros = carga.notas.map((n) => n.numero).join(', ');
    const clientes = carga.clientes.slice(0, MAX_CLIENTES_NO_AVISO);
    criar({
      titulo: carga.instFilial
        ? `Notas sem pedido: Inst. Filial ${carga.instFilial}`
        : `Nota ${numeros} sem pedido`,
      mensagem: [
        `NF ${numeros} · ${BRL(carga.valor)}`,
        ...clientes,
        ...(carga.clientes.length > clientes.length ? [`+${carga.clientes.length - clientes.length} clientes`] : []),
      ].join('\n'),
      equipes: ['administracao', 'ti', 'logistica', 'vendas'],
      // o clique abre o e-mail que pede a instrução fechada desta carga
      rota: `cargas#sem-pedido:${chave}`,
    });
  }
}
