/**
 * Carro refeito pela instrução. Cada pedido HAJAN de caixaria acompanha a instrução atual da sua Inst. Filial:
 * entra o cliente que a instrução tem e o carro não, sai o que ela não traz mais (indo para o carro cuja
 * instrução o traz). O mesmo pedido JBS pode estar em várias instruções: então fica em todos os carros delas.
 * O faturamento (relatório e notas) confirma e trava o cliente no carro. Só age quando a lista de pedidos JBS
 * da instrução mudou desde a última leitura, para não desfazer correção feita à mão.
 */
import { aplicarMontadoAoClone, gravarClonesAtualizados } from './atualizarPedidoJbs.js';
import { clonesEmAndamento } from './cadastroNosPedidos.js';
import { categoriaDoClone } from './emissorIdentidade.js';
import { categoriaPermitidaCaixaria } from './emissorJbsMontagem.js';

const digitos = (valor) => String(valor ?? '').replace(/\D/g, '');
const sigla = (clone) => String(clone.unidade ?? '').split('-')[0].trim().toUpperCase();
const chaveDe = (c) => `${categoriaDoClone(c)}|${c.numero}`;

export function prepararTrocas(db) {
  db.exec(`CREATE TABLE IF NOT EXISTS entregas_vistas (
    pedido_jbs TEXT PRIMARY KEY, inst_filial TEXT NOT NULL, visto_em TEXT NOT NULL)`);
  db.exec(`CREATE TABLE IF NOT EXISTS entregas_confirmadas (
    pedido_jbs TEXT PRIMARY KEY, inst_filial TEXT NOT NULL, fonte TEXT NOT NULL, quando TEXT NOT NULL)`);
  db.exec(`CREATE TABLE IF NOT EXISTS carros_vistos (
    numero TEXT NOT NULL, categoria TEXT NOT NULL, inst_filial TEXT NOT NULL, membros TEXT NOT NULL,
    PRIMARY KEY (numero, categoria, inst_filial))`);
  db.exec(`CREATE TABLE IF NOT EXISTS trocas_de_carro (
    id INTEGER PRIMARY KEY AUTOINCREMENT, quando TEXT NOT NULL, pedido_jbs TEXT NOT NULL, cliente TEXT NOT NULL DEFAULT '',
    inst_filial TEXT NOT NULL DEFAULT '', fonte TEXT NOT NULL DEFAULT '', situacao TEXT NOT NULL,
    de_numero TEXT NOT NULL DEFAULT '', para_numero TEXT NOT NULL DEFAULT '', mensagem TEXT NOT NULL DEFAULT '')`);
  // o mesmo pedido JBS em várias instruções é normal: esses avisos da primeira versão não valem mais
  db.exec("DELETE FROM trocas_de_carro WHERE mensagem LIKE '%aparece em mais de uma Inst. Filial%'");
}

/** Últimas trocas registradas (mais novas primeiro), para o painel da Caixaria. */
export function trocasRecentes(db, limite = 100) {
  prepararTrocas(db);
  return db
    .prepare('SELECT id, quando, pedido_jbs, cliente, inst_filial, fonte, situacao, de_numero, para_numero, mensagem FROM trocas_de_carro ORDER BY id DESC LIMIT ?')
    .all(limite)
    .map((l) => ({ id: l.id, quando: l.quando, pedidoJbs: l.pedido_jbs, cliente: l.cliente, instFilial: l.inst_filial, fonte: l.fonte, situacao: l.situacao, de: l.de_numero, para: l.para_numero, mensagem: l.mensagem }));
}

/** Grava o resultado; 'aguardando', 'travada' e 'aviso' iguais ao último registro do mesmo pedido JBS não se repetem. */
function registrarResultado(db, r, cliente, agora) {
  if (!['movida', 'incluida', 'erro'].includes(r.situacao)) {
    const repetido = db
      .prepare('SELECT 1 FROM trocas_de_carro WHERE pedido_jbs = ? AND situacao = ? AND inst_filial = ? AND mensagem = ? AND de_numero = ? LIMIT 1')
      .get(r.pedidoJbs, r.situacao, r.instFilial, r.mensagem ?? '', r.de?.numero ?? '');
    if (repetido) return;
  }
  db.prepare(
    'INSERT INTO trocas_de_carro (quando, pedido_jbs, cliente, inst_filial, fonte, situacao, de_numero, para_numero, mensagem) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
  ).run(agora, r.pedidoJbs, cliente, r.instFilial, r.fonte, r.situacao, r.de?.numero ?? '', r.para?.numero ?? '', r.mensagem ?? '');
}

// ---------------------------------------------------------------------------
// Confirmação do faturamento
// ---------------------------------------------------------------------------

/** Guarda (pedido JBS, Inst. Filial) confirmados pelo relatório ou pelas notas: esses nunca saem do carro. */
export function confirmarEntregas(db, observados, agora = new Date().toISOString()) {
  prepararTrocas(db);
  const gravar = db.prepare('INSERT OR REPLACE INTO entregas_confirmadas (pedido_jbs, inst_filial, fonte, quando) VALUES (?, ?, ?, ?)');
  let n = 0;
  for (const o of observados) {
    const filial = digitos(o.instFilial);
    if (!o.pedidoJbs || !filial) continue;
    gravar.run(`${o.pedidoJbs}|${filial}`, filial, o.fonte, agora);
    n += 1;
  }
  return n;
}
const confirmadasDe = (db) => new Set(db.prepare('SELECT pedido_jbs FROM entregas_confirmadas').all().map((l) => l.pedido_jbs));

// ---------------------------------------------------------------------------
// Refazer os carros
// ---------------------------------------------------------------------------

/** Só se mexe em entrega de caixaria com número de pedido JBS. */
const entregaMovel = (entrega) =>
  Boolean(entrega.pedido_jbs) && (entrega.produtos ?? []).every((p) => !p.categoria || categoriaPermitidaCaixaria(p.categoria));

const filiaisDo = (clone) => [...new Set((clone.entregas ?? []).map((e) => digitos(e.inst_filial)).filter(Boolean))];
const membrosDe = (montado) => new Set([...(montado.entregas ?? []).map((e) => String(e.pedido_jbs)), ...(montado.pedidosDaInstrucao ?? []).map(String)]);

/**
 * @param montados uma instrução montada por Inst. Filial (a mais recente): { instFilial, entregas, pedidosDaInstrucao?, ... }
 * @param agir { backup, sincronizar(clone), regerar(clone) }
 * Devolve [{ situacao: 'movida'|'incluida'|'aguardando'|'aviso'|'erro', pedidoJbs, cliente, instFilial, fonte, de, para, mensagem }].
 */
export async function refazerCarros(db, montados, agir, { avisar = () => {}, agora = new Date().toISOString() } = {}) {
  prepararTrocas(db);
  const porFilial = new Map(montados.map((m) => [digitos(m.instFilial), m]));
  const membros = new Map([...porFilial].map(([filial, m]) => [filial, membrosDe(m)]));
  const confirmadas = confirmadasDe(db);
  const clones = clonesEmAndamento(db).filter((c) => categoriaPermitidaCaixaria(categoriaDoClone(c)));
  const trabalho = new Map(clones.map((c) => [chaveDe(c), structuredClone(c)]));
  const vistos = new Map(db.prepare('SELECT numero, categoria, inst_filial, membros FROM carros_vistos').all().map((v) => [`${v.categoria}|${v.numero}|${v.inst_filial}`, v.membros]));
  const resultados = [];
  const mudaram = [];
  const aprender = [];
  const naoAprender = new Set();
  const resultado = (situacao, base) => ({ situacao, pedidoJbs: '', cliente: '', instFilial: '', fonte: 'instrucao', de: null, para: null, mensagem: '', ...base });

  // o que cada pedido HAJAN já viu: a primeira vez só aprende; depois só age se a lista de pedidos JBS mudou
  for (const clone of clones) {
    for (const filial of filiaisDo(clone)) {
      const lista = membros.get(filial);
      if (!lista) continue;
      const chave = `${chaveDe(clone)}|${filial}`;
      const assinatura = JSON.stringify([...lista].sort());
      if (vistos.get(chave) === assinatura) continue;
      if (vistos.get(chave) === undefined) aprender.push({ clone, filial, assinatura });
      else mudaram.push({ clone, filial, assinatura });
    }
  }

  const destinoDe = (origem, pedido, filialOrigem) => {
    for (const [filial, lista] of membros) {
      if (filial === filialOrigem || !lista.has(pedido)) continue;
      const clone = [...trabalho.values()].find((c) => c !== origem && sigla(c) === sigla(origem) && filiaisDo(c).includes(filial));
      return { filial, clone: clone ?? null };
    }
    return null;
  };

  // 1) sai do carro o cliente que a instrução não traz mais, se há para onde ele ir
  const saidas = [];
  for (const { clone: original, filial, assinatura } of mudaram) {
    const origem = trabalho.get(chaveDe(original));
    const feito = aplicarMontadoAoClone(origem, porFilial.get(filial), new Set(), {
      soRemover: true,
      membros: membros.get(filial),
      podeRemover: (e) => {
        const pedido = String(e.pedido_jbs);
        if (digitos(e.inst_filial) !== filial || !entregaMovel(e) || confirmadas.has(`${pedido}|${filial}`)) return false;
        const destino = destinoDe(origem, pedido, filial);
        if (!destino) {
          resultados.push(resultado('aviso', { pedidoJbs: pedido, cliente: String(e.cliente ?? ''), instFilial: filial, de: { numero: String(origem.numero) }, mensagem: `O pedido JBS ${pedido} não está mais na instrução ${filial} e não aparece em outra: ficou no pedido ${origem.numero}. Confira se deve sair.` }));
          naoAprender.add(`${chaveDe(origem)}|${filial}`);
          return false;
        }
        if (!destino.clone) {
          resultados.push(resultado('aguardando', { pedidoJbs: pedido, cliente: String(e.cliente ?? ''), instFilial: destino.filial, de: { numero: String(origem.numero) } }));
          naoAprender.add(`${chaveDe(origem)}|${filial}`);
          return false;
        }
        return true;
      },
    });
    resultados.push(...feito.avisos.map((mensagem) => resultado('aviso', { mensagem, de: { numero: String(origem.numero) } })));
    if (feito.removidas.length) {
      trabalho.set(chaveDe(original), feito.clone);
      for (const r of feito.removidas) saidas.push({ ...r, de: String(origem.numero), filialOrigem: filial });
    }
  }

  // 2) entra no carro o cliente que a instrução tem e o carro não (e se atualiza o resto pela instrução)
  const alterados = new Set(saidas.map((s) => `${categoriaDoClone(clones.find((c) => String(c.numero) === s.de) ?? {})}|${s.de}`));
  const emOutrosDe = (clone) => {
    const bloqueados = new Set();
    for (const outro of trabalho.values()) {
      if (outro === clone) continue;
      for (const e of outro.entregas ?? []) {
        const filial = digitos(e.inst_filial);
        if (e.pedido_jbs && !(membros.get(filial)?.has(String(e.pedido_jbs)))) bloqueados.add(String(e.pedido_jbs)); // sobra que ainda não saiu
      }
    }
    return bloqueados;
  };
  for (const { clone: original, filial } of mudaram) {
    const atual = trabalho.get(chaveDe(original));
    const feito = aplicarMontadoAoClone(atual, porFilial.get(filial), emOutrosDe(atual));
    if (!feito.trocas.length) continue;
    trabalho.set(chaveDe(original), feito.clone);
    alterados.add(chaveDe(original));
    for (const inc of feito.incluidas) {
      const saida = saidas.find((s) => s.pedidoJbs === inc.pedidoJbs);
      resultados.push(resultado(saida ? 'movida' : 'incluida', {
        pedidoJbs: inc.pedidoJbs,
        cliente: inc.cliente,
        instFilial: filial,
        de: saida ? { numero: saida.de } : null,
        para: { numero: String(atual.numero) },
      }));
    }
    resultados.push(...feito.avisos.map((mensagem) => resultado('aviso', { mensagem, para: { numero: String(atual.numero) } })));
  }
  // saída sem entrada correspondente (o carro novo não pôde receber): conta como movida só de saída
  for (const s of saidas) {
    if (!resultados.some((r) => r.pedidoJbs === s.pedidoJbs && ['movida', 'incluida'].includes(r.situacao))) {
      resultados.push(resultado('aviso', { pedidoJbs: s.pedidoJbs, cliente: s.cliente, instFilial: s.filialOrigem, de: { numero: s.de }, mensagem: `O pedido JBS ${s.pedidoJbs} saiu do pedido ${s.de}, mas não entrou em outro carro: confira.` }));
    }
  }

  const gravar = clones.filter((c) => alterados.has(chaveDe(c))).map((c) => trabalho.get(chaveDe(c)));
  const historico = resultados
    .filter((r) => ['movida', 'incluida'].includes(r.situacao))
    .flatMap((r) => [
      r.de ? { numero: r.de.numero, campo: 'entrega movida', de: `pedido JBS ${r.pedidoJbs}`, para: `pedido ${r.para.numero}` } : null,
      r.para ? { numero: r.para.numero, campo: r.de ? 'entrega movida' : 'entrega incluída', de: r.de ? `pedido ${r.de.numero}` : '', para: `pedido JBS ${r.pedidoJbs}` } : null,
    ])
    .filter(Boolean);
  if (gravar.length) {
    const { falhas } = await gravarClonesAtualizados(db, gravar, agir, historico, agora);
    for (const falha of falhas) {
      for (const r of resultados) {
        if (['movida', 'incluida'].includes(r.situacao) && [r.de?.numero, r.para?.numero].includes(falha.numero)) Object.assign(r, { situacao: 'erro', mensagem: falha.mensagem });
      }
    }
  }
  const lembrar = db.prepare('INSERT OR REPLACE INTO carros_vistos (numero, categoria, inst_filial, membros) VALUES (?, ?, ?, ?)');
  for (const { clone, filial, assinatura } of [...aprender, ...mudaram]) {
    if (naoAprender.has(`${chaveDe(clone)}|${filial}`)) continue;
    lembrar.run(String(clone.numero), categoriaDoClone(clone), filial, assinatura);
  }
  const clienteDe = (pedido) => clones.flatMap((c) => c.entregas ?? []).find((e) => String(e.pedido_jbs) === String(pedido))?.cliente ?? '';
  for (const r of resultados) {
    r.cliente = r.cliente || clienteDe(r.pedidoJbs);
    registrarResultado(db, r, r.cliente, agora);
    avisar(r);
  }
  return resultados;
}

const NOME_DA_FONTE = { carteira: 'carteira', instrucao: 'instrução da JBS', relatorio: 'faturamento', nota: 'nota fiscal' };

/** Texto da notificação de cada resultado de `refazerCarros`. */
export function avisoDeTroca(r) {
  const origem = r.de?.numero;
  const destino = r.para?.numero;
  const fonte = NOME_DA_FONTE[r.fonte] ?? r.fonte;
  const titulo = `Pedido JBS ${r.pedidoJbs} mudou de carro`;
  if (r.situacao === 'movida') {
    const para = destino ? `foi para o ${destino}` : 'vai para um carro novo';
    return { titulo, mensagem: `Saiu do pedido ${origem} e ${para} (${fonte}). Os dois PDFs foram refeitos.` };
  }
  if (r.situacao === 'incluida') {
    return { titulo: `Pedido JBS ${r.pedidoJbs} entrou no carro`, mensagem: `Entrou no pedido ${destino}, que a instrução da JBS já trazia (${fonte}). O PDF foi refeito.` };
  }
  if (r.situacao === 'travada') {
    return { titulo: `Pedido JBS ${r.pedidoJbs} não mudou de carro`, mensagem: `O pedido JBS ${r.pedidoJbs} já confirmado no faturamento no pedido ${origem}; a instrução nova foi ignorada.` };
  }
  if (r.situacao === 'aguardando') {
    return { titulo, mensagem: `Vai para a Inst. Filial ${r.instFilial}, que ainda não tem pedido; muda quando o carro novo for gerado.` };
  }
  if (r.situacao === 'erro') {
    return { titulo: `Troca de carro do pedido JBS ${r.pedidoJbs} incompleta`, mensagem: `A entrega foi movida, mas a carga ou o PDF não foram refeitos: ${r.mensagem}. A próxima sincronização tenta de novo.` };
  }
  return { titulo: 'Troca de carro não feita', mensagem: r.mensagem };
}
