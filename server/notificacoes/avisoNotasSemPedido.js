/**
 * Avisa quando chega nota fiscal do Drive que não pertence a nenhum pedido interno. Só caixaria; avisa
 * uma vez por instrução. A nota só conta depois de um tempo no sistema:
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
    // uma marca por Inst. Filial (as de antes continuam valendo); avisa uma vez por instrução
    const novas = carga.filiais.filter((f) => anotar.run(`inst:${f.instFilial}`, em).changes > 0);
    if (!novas.length || primeira) continue;
    const numeros = carga.notas.map((n) => n.numero).join(', ');
    const clientes = carga.clientes.slice(0, MAX_CLIENTES_NO_AVISO);
    criar({
      titulo: `Notas sem pedido: instrução ${carga.instrucao}`,
      mensagem: [
        `NF ${numeros} · ${BRL(carga.valor)}`,
        ...clientes,
        ...(carga.clientes.length > clientes.length ? [`+${carga.clientes.length - clientes.length} clientes`] : []),
      ].join('\n'),
      equipes: ['administracao', 'ti'],
      // o clique abre o e-mail que pede a instrução fechada
      rota: `cargas#sem-pedido:${carga.instrucao}`,
    });
  }
}
