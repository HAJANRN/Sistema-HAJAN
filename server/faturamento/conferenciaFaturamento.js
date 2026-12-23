/**
 * Conferência do relatório de faturamento da JBS (chega pelo Gmail): compara cada pedido faturado com
 * os pedidos HAJAN já gerados e guarda o que não bate. Só avisa; nunca altera pedido.
 *
 * Problemas: pedido faturado que o sistema não tem, Inst. Filial diferente, placa diferente e pedido
 * espalhado por 3 ou mais Inst. Filiais (a placa pode ter ido para o pedido errado).
 */
import crypto from 'node:crypto';
import XLSX from 'xlsx';
import { criarNotificacaoUmaVez, prepararNotificacoes } from '../notificacoes/notificacoes.js';

const GUARDADOS = 5;
/** O relatório real tem uns 400 linhas por mês: o teto só barra planilha gigante antes de montar tudo na memória. */
const MAX_LINHAS = 20000;
const MAX_COLUNAS = 200;
const FILIAIS_PARA_MISTURA = 3;
const erro = (mensagem, status = 400) => Object.assign(new Error(mensagem), { status });
const semAcento = (t) => String(t ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase().replace(/\s+/g, ' ').trim();
const soPlaca = (t) => String(t ?? '').replace(/[^A-Za-z0-9]/g, '').toUpperCase();
const soDigitos = (t) => String(t ?? '').replace(/\D/g, '');

const COLUNAS = {
  pedido: ['PEDIDO'],
  empresa: ['EMPRESA DE ENTREGA'],
  instrucao: ['CODIGO INSTRUCAO'],
  filial: ['CODIGO INSTRUCAO FILIAL'],
  placa: ['PLACA DO VEICULO'],
  cliente: ['NOME DO TERCEIRO'],
};

/** Lê a planilha e junta as linhas por pedido JBS. */
export function lerRelatorio(buffer) {
  let planilha;
  try {
    planilha = XLSX.read(buffer, { type: 'buffer', sheetRows: MAX_LINHAS + 2 });
  } catch {
    throw erro('planilha ilegível');
  }
  const folha = planilha.Sheets[planilha.SheetNames[0]];
  if (!folha) throw erro('planilha vazia');
  const area = XLSX.utils.decode_range(folha['!ref'] ?? 'A1');
  if (area.e.c + 1 > MAX_COLUNAS) throw erro('planilha com colunas demais para ser o relatório de faturamento');
  const linhas = XLSX.utils.sheet_to_json(folha, { header: 1, defval: '' });
  if (linhas.length > MAX_LINHAS) throw erro('planilha com linhas demais para ser o relatório de faturamento');
  const cabecalho = linhas.findIndex((l) => l.some((c) => semAcento(c) === 'PEDIDO') && l.some((c) => semAcento(c) === 'CODIGO INSTRUCAO FILIAL'));
  if (cabecalho < 0) throw erro('não parece o relatório de faturamento (faltam as colunas Pedido e Código Instrução Filial)');
  const nomes = linhas[cabecalho].map(semAcento);
  const col = Object.fromEntries(Object.entries(COLUNAS).map(([k, apelidos]) => [k, nomes.findIndex((n) => apelidos.includes(n))]));
  const porPedido = new Map();
  for (const linha of linhas.slice(cabecalho + 1)) {
    const pedido = soDigitos(linha[col.pedido]);
    if (!pedido) continue;
    const atual = porPedido.get(pedido) ?? { pedido, empresa: '', cliente: '', instrucoes: new Set(), filiais: new Set(), placas: new Set() };
    atual.empresa ||= String(linha[col.empresa] ?? '').trim();
    atual.cliente ||= String(linha[col.cliente] ?? '').trim();
    for (const [campo, chave, limpar] of [['instrucoes', 'instrucao', soDigitos], ['filiais', 'filial', soDigitos], ['placas', 'placa', soPlaca]]) {
      const valor = limpar(linha[col[chave]]);
      if (valor) atual[campo].add(valor);
    }
    porPedido.set(pedido, atual);
  }
  return [...porPedido.values()];
}

const PLACA = /[A-Za-z]{3}-?\d[A-Za-z0-9]\d{2}/g;
const placasDoTexto = (texto) => new Set([...String(texto ?? '').matchAll(PLACA)].map((m) => soPlaca(m[0])));

/** Inst. Filial → cargas da tela Cargas (tabela orders) que a têm anotada, com as placas de cada uma. */
export function cargasDoSistema(db) {
  const mapa = new Map();
  const existe = db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'orders'").get();
  if (!existe) return mapa;
  for (const o of db.prepare("SELECT id, number, type, plates, branch_instruction FROM orders WHERE COALESCE(branch_instruction, '') <> ''").all()) {
    const filial = soDigitos(o.branch_instruction);
    if (!filial) continue;
    const atual = mapa.get(filial) ?? [];
    atual.push({ ordemId: Number(o.id), numero: String(o.number), categoria: String(o.type ?? ''), placas: placasDoTexto(o.plates) });
    mapa.set(filial, atual);
  }
  return mapa;
}

/** Pedido JBS → entregas dele nos pedidos HAJAN gerados (todos, em andamento ou não). */
export function pedidosDoSistema(db) {
  const existe = db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'emissor_pedidos_clonagem'").get();
  const mapa = new Map();
  mapa.semPedidoJbs = 0;
  mapa.cargas = cargasDoSistema(db);
  if (!existe) return mapa;
  // bancos antigos ainda não separam o pedido por categoria
  const temCategoria = db.prepare('PRAGMA table_info(emissor_pedidos_clonagem)').all().some((c) => c.name === 'categoria');
  const consulta = temCategoria ? 'SELECT numero, categoria, payload FROM emissor_pedidos_clonagem' : "SELECT numero, '' AS categoria, payload FROM emissor_pedidos_clonagem";
  for (const { numero, categoria, payload } of db.prepare(consulta).all()) {
    let clone;
    try {
      clone = JSON.parse(payload);
    } catch {
      continue;
    }
    for (const e of clone.entregas ?? []) {
      const jbs = soDigitos(e.pedido_jbs);
      if (!jbs) {
        mapa.semPedidoJbs += 1;
        continue;
      }
      const atual = mapa.get(jbs) ?? [];
      atual.push({ numero: String(numero), categoria, instFilial: soDigitos(e.inst_filial), placa: soPlaca(e.placa) });
      mapa.set(jbs, atual);
    }
  }
  return mapa;
}

const lista = (valores) => [...valores].join(', ');
const hajan = (entregas) => [...new Set(entregas.map((e) => `${e.numero} ${e.categoria}`))].join(' / ');

/** Divergências do relatório contra o sistema: [{ chave, tipo, pedido, detalhe }]. */
export function conferir(pedidos, sistema) {
  const achados = [];
  const novo = (tipo, p, detalhe, entregas = []) => {
    // pedidos HAJAN (número + categoria) a que a divergência pertence, para aparecer na carga
    // `placas` e `pedidoJbs` deixam o botão "Usar a placa do faturamento" agir sem reler o relatório
    const alvo = (e) => ({ numero: e.numero, categoria: e.categoria, ...(e.ordemId ? { ordemId: e.ordemId } : {}), pedidoJbs: p.pedido, placas: [...p.placas] });
    const hajan = [...new Map(entregas.map((e) => [`${e.numero}|${e.categoria}|${e.ordemId ?? ''}`, alvo(e)])).values()];
    achados.push({ chave: `${tipo}|${p.pedido}`, tipo, pedido: p.pedido, detalhe, hajan });
  };
  const cargas = sistema.cargas ?? new Map();
  for (const p of pedidos) {
    const doSistema = sistema.get(p.pedido);
    // cargas importadas (sem pedido gerado pelo Emissor) que têm a Inst. Filial do faturamento
    const dasCargas = [...p.filiais].flatMap((f) => cargas.get(f) ?? []);
    if (!doSistema && dasCargas.length) {
      const placasCargas = new Set(dasCargas.flatMap((c) => [...c.placas]));
      if (p.placas.size && placasCargas.size && ![...p.placas].every((placa) => placasCargas.has(placa))) {
        novo('placa_diferente', p, `Placa ${lista(p.placas)} no faturamento, ${lista(placasCargas)} na carga ${dasCargas.map((c) => `${c.numero} ${c.categoria}`).join(' / ')} (Cargas).`, dasCargas);
      }
      continue;
    }
    if (!doSistema) {
      const aviso = sistema.semPedidoJbs ? ` Há ${sistema.semPedidoJbs} entregas em pedidos HAJAN sem o número do pedido JBS: pode ser uma delas.` : '';
      novo('sem_pedido', p, `Faturado (${p.empresa}, ${p.cliente}) e não há pedido HAJAN com ele${p.filiais.size ? ` · Inst. Filial ${lista(p.filiais)}` : ''}.${aviso}`);
      continue;
    }
    const filiaisSistema = new Set(doSistema.map((e) => e.instFilial).filter(Boolean));
    // se o faturamento tem a Inst. Filial que a carga em Cargas já recebeu, o pedido gerado só ficou para trás
    const filialNasCargas = [...p.filiais].some((f) => cargas.has(f));
    if (p.filiais.size && filiaisSistema.size && !filialNasCargas && ![...p.filiais].some((f) => filiaisSistema.has(f))) {
      novo('filial_diferente', p, `Inst. Filial ${lista(p.filiais)} no faturamento, ${lista(filiaisSistema)} no pedido ${hajan(doSistema)}.`, doSistema);
    }
    const placasSistema = new Set(doSistema.map((e) => e.placa).filter(Boolean));
    if (p.placas.size && placasSistema.size && ![...p.placas].every((placa) => placasSistema.has(placa))) {
      novo('placa_diferente', p, `Placa ${lista(p.placas)} no faturamento, ${lista(placasSistema)} no pedido ${hajan(doSistema)}.`, doSistema);
    }
    if (p.filiais.size >= FILIAIS_PARA_MISTURA && p.instrucoes.size > 1) {
      novo('misturada', p, `Aparece em ${p.filiais.size} Inst. Filiais (${lista(p.filiais)}) e ${p.instrucoes.size} instruções (${lista(p.instrucoes)}): confira se a placa foi para o pedido certo.`, doSistema);
    }
  }
  return achados;
}

export function prepararConferencia(db) {
  prepararNotificacoes(db);
  db.exec(`
    CREATE TABLE IF NOT EXISTS conferencia_relatorios (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      hash TEXT NOT NULL UNIQUE,
      nome TEXT NOT NULL DEFAULT '',
      email_em TEXT NOT NULL,
      recebido_em TEXT NOT NULL,
      pedidos INTEGER NOT NULL,
      xlsx BLOB NOT NULL
    );
    CREATE TABLE IF NOT EXISTS conferencia_faturamento (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      chave TEXT NOT NULL UNIQUE,
      tipo TEXT NOT NULL,
      pedido TEXT NOT NULL,
      detalhe TEXT NOT NULL,
      visto_em TEXT NOT NULL,
      resolvida_em TEXT,
      motivo TEXT,
      hajan TEXT NOT NULL DEFAULT '[]'
    );
  `);
  if (!db.prepare('PRAGMA table_info(conferencia_faturamento)').all().some((c) => c.name === 'hajan')) {
    db.exec("ALTER TABLE conferencia_faturamento ADD COLUMN hajan TEXT NOT NULL DEFAULT '[]'");
  }
  return db;
}

const TITULO = { sem_pedido: 'faturado sem pedido no sistema', filial_diferente: 'Inst. Filial diferente', placa_diferente: 'placa diferente', misturada: 'instruções misturadas' };
export const rotuloDoTipo = (tipo) => TITULO[tipo] ?? tipo;

/** Grava o resultado: divergência nova abre, a que sumiu fecha sozinha, a dispensada à mão continua dispensada. */
export function registrarResultado(db, achados, agora) {
  const atuais = new Set(achados.map((a) => a.chave));
  const novas = [];
  db.exec('BEGIN IMMEDIATE');
  try {
    for (const a of achados) {
      const antes = db.prepare('SELECT id, resolvida_em, motivo, detalhe FROM conferencia_faturamento WHERE chave = ?').get(a.chave);
      if (!antes) {
        db.prepare('INSERT INTO conferencia_faturamento (chave, tipo, pedido, detalhe, visto_em, hajan) VALUES (?, ?, ?, ?, ?, ?)').run(a.chave, a.tipo, a.pedido, a.detalhe, agora, JSON.stringify(a.hajan ?? []));
        novas.push(a);
      } else if (antes.resolvida_em && (antes.motivo === 'auto' || antes.detalhe !== a.detalhe)) {
        db.prepare('UPDATE conferencia_faturamento SET resolvida_em = NULL, motivo = NULL, detalhe = ?, visto_em = ?, hajan = ? WHERE id = ?').run(a.detalhe, agora, JSON.stringify(a.hajan ?? []), antes.id);
        novas.push(a);
      } else {
        db.prepare('UPDATE conferencia_faturamento SET detalhe = ?, visto_em = ?, hajan = ? WHERE id = ?').run(a.detalhe, agora, JSON.stringify(a.hajan ?? []), antes.id);
      }
    }
    for (const aberta of db.prepare('SELECT id, chave FROM conferencia_faturamento WHERE resolvida_em IS NULL').all()) {
      if (!atuais.has(aberta.chave)) db.prepare("UPDATE conferencia_faturamento SET resolvida_em = ?, motivo = 'auto' WHERE id = ?").run(agora, aberta.id);
    }
    db.exec('COMMIT');
  } catch (causa) {
    db.exec('ROLLBACK');
    throw causa;
  }
  return novas;
}

function avisar(db, novas, hash) {
  if (!novas.length) return;
  const porTipo = new Map();
  for (const n of novas) porTipo.set(n.tipo, (porTipo.get(n.tipo) ?? 0) + 1);
  const resumo = [...porTipo].map(([tipo, n]) => `${n} ${rotuloDoTipo(tipo)}`).join('\n');
  const doQueHaDeNovo = crypto.createHash('sha1').update(novas.map((n) => n.chave).sort().join(',')).digest('hex').slice(0, 12);
  criarNotificacaoUmaVez(db, `conferencia-faturamento|${hash}|${doQueHaDeNovo}`, {
    titulo: `Faturamento: ${novas.length} ${novas.length === 1 ? 'divergência nova' : 'divergências novas'}`,
    mensagem: resumo,
    equipes: ['logistica'],
    rota: 'anomalias',
  });
}

const ultimoRelatorio = (db) => db.prepare('SELECT id, hash, nome, email_em, recebido_em, pedidos FROM conferencia_relatorios ORDER BY email_em DESC, id DESC LIMIT 1').get();

function conferirAgora(db, pedidos, hash, agora) {
  const achados = conferir(pedidos, pedidosDoSistema(db));
  const novas = registrarResultado(db, achados, agora);
  try {
    avisar(db, novas, hash);
  } catch (causa) {
    console.error('aviso da conferência do faturamento:', causa.message);
  }
  return { divergencias: achados.length, novas: novas.length };
}

/** Relatório novo do e-mail. E-mail mais antigo que o último guardado, ou o mesmo arquivo, não faz nada. */
let aposRelatorio = null;
/** Quem quiser agir sobre um relatório novo (ex.: trocas de carro); erros dele não atrapalham o recebimento. */
export function definirAposRelatorio(funcao) {
  aposRelatorio = funcao;
}

export function receberRelatorio(db, buffer, dataDoEmail, nome = '', agora = new Date()) {
  const lido = new Date(dataDoEmail ?? '');
  if (Number.isNaN(lido.getTime())) throw erro('data do e-mail inválida');
  const emEm = new Date(Math.min(lido.getTime(), agora.getTime())).toISOString();
  const arquivo = Buffer.isBuffer(buffer) ? buffer : Buffer.alloc(0);
  const lidos = lerRelatorio(arquivo); // recusa arquivo que não é o relatório antes de guardar
  const hash = crypto.createHash('sha256').update(arquivo).digest('hex');
  const guardado = ultimoRelatorio(db);
  if (guardado && (guardado.hash === hash || emEm <= guardado.email_em)) return { ok: true, ignorada: true };
  const { lastInsertRowid } = db
    .prepare('INSERT INTO conferencia_relatorios (hash, nome, email_em, recebido_em, pedidos, xlsx) VALUES (?, ?, ?, ?, ?, ?)')
    .run(hash, String(nome).slice(0, 200), emEm, agora.toISOString(), lidos.length, arquivo);
  let resultado;
  try {
    resultado = conferirAgora(db, lidos, hash, agora.toISOString());
  } catch (causa) {
    // sem conferência, o relatório não pode ficar guardado: a nova tentativa do script o trataria como repetido
    db.prepare('DELETE FROM conferencia_relatorios WHERE id = ?').run(lastInsertRowid);
    throw causa;
  }
  db.prepare(`DELETE FROM conferencia_relatorios WHERE id NOT IN (SELECT id FROM conferencia_relatorios ORDER BY email_em DESC, id DESC LIMIT ${GUARDADOS})`).run();
  if (aposRelatorio) {
    Promise.resolve()
      .then(() => aposRelatorio(lidos))
      .catch((causa) => console.error('após o relatório de faturamento:', causa.message));
  }
  return { ok: true, pedidos: lidos.length, ...resultado };
}

/** Confere de novo o último relatório guardado (o sistema pode ter ganhado pedidos desde então). */
export function conferirDeNovo(db, agora = new Date()) {
  const ultimo = ultimoRelatorio(db);
  if (!ultimo) throw erro('ainda não chegou nenhum relatório de faturamento', 404);
  const { xlsx } = db.prepare('SELECT xlsx FROM conferencia_relatorios WHERE id = ?').get(ultimo.id);
  return conferirAgora(db, lerRelatorio(Buffer.from(xlsx)), ultimo.hash, agora.toISOString());
}

export function painelConferencia(db) {
  const abertas = db.prepare('SELECT id, tipo, pedido, detalhe, visto_em AS vistoEm, hajan FROM conferencia_faturamento WHERE resolvida_em IS NULL ORDER BY tipo, pedido').all();
  const ultimo = ultimoRelatorio(db);
  return {
    relatorio: ultimo ? { id: ultimo.id, nome: ultimo.nome, emailEm: ultimo.email_em, pedidos: ultimo.pedidos } : null,
    divergencias: abertas.map(({ hajan, ...a }) => ({ ...a, rotulo: rotuloDoTipo(a.tipo), usaPlaca: podeUsarPlaca(a.tipo, hajan) })),
  };
}

const normalizarCategoria = (c) => String(c ?? '').toUpperCase().replace('Ç', 'C');

/** Divergências abertas por número de pedido HAJAN, para o cartão da carga. */
export function divergenciasPorPedido(db) {
  const porNumero = {};
  for (const d of db.prepare('SELECT id, tipo, pedido, detalhe, hajan FROM conferencia_faturamento WHERE resolvida_em IS NULL ORDER BY id').all()) {
    let destinos = [];
    try {
      destinos = JSON.parse(d.hajan);
    } catch {
      continue;
    }
    for (const { numero, categoria } of destinos) {
      const lista = (porNumero[numero] ??= []);
      lista.push({ id: d.id, tipo: d.tipo, rotulo: rotuloDoTipo(d.tipo), pedido: d.pedido, detalhe: d.detalhe, categorias: normalizarCategoria(categoria).split('-'), usaPlaca: podeUsarPlaca(d.tipo, d.hajan) });
    }
  }
  return porNumero;
}

const MAX_PLACAS_AUTOMATICAS = 2;
const lerAlvos = (hajan) => {
  try {
    return JSON.parse(hajan);
  } catch {
    return [];
  }
};
/** "Usar a placa do faturamento" só quando o relatório tem 1 ou 2 placas: com mais, o pedido é só parte da carga. */
export function podeUsarPlaca(tipo, hajan) {
  const alvos = lerAlvos(hajan);
  return tipo === 'placa_diferente' && alvos.length > 0 && alvos.every((a) => a.placas?.length >= 1 && a.placas.length <= MAX_PLACAS_AUTOMATICAS);
}

const formatarPlaca = (placa) => (/^[A-Z]{3}\d/.test(placa) ? `${placa.slice(0, 3)}-${placa.slice(3)}` : placa);

/**
 * Leva a placa do faturamento para a carga (Cargas) e para o pedido gerado e fecha o aviso.
 * `agir`: { atualizarCarga(ordemId, placas), atualizarPedido(numero, montado) }. Devolve o que foi feito e o que falhou.
 */
export async function usarPlacaDoFaturamento(db, id, agir, agora = new Date()) {
  const d = db.prepare('SELECT id, tipo, hajan FROM conferencia_faturamento WHERE id = ? AND resolvida_em IS NULL').get(id);
  if (!d) throw erro('divergência não encontrada', 404);
  if (!podeUsarPlaca(d.tipo, d.hajan)) throw erro('esta divergência não tem uma placa única do faturamento para usar (rode "Conferir de novo")');
  const feitos = [];
  const falhas = [];
  for (const alvo of lerAlvos(d.hajan)) {
    const placas = alvo.placas.map(formatarPlaca);
    const nome = `${alvo.numero} ${alvo.categoria}`;
    try {
      if (alvo.ordemId) {
        if (!agir.atualizarCarga(alvo.ordemId, placas.join(' / '))) throw erro('carga não encontrada');
      } else {
        await agir.atualizarPedido(alvo.numero, { instFilial: '', entregas: [{ pedido_jbs: alvo.pedidoJbs, placa: placas.join(' ') }] });
      }
      feitos.push(nome);
    } catch (causa) {
      falhas.push(`${nome}: ${causa.message}`);
    }
  }
  if (!falhas.length) {
    db.prepare("UPDATE conferencia_faturamento SET resolvida_em = ?, motivo = 'placa' WHERE id = ?").run(agora.toISOString(), id);
  }
  return { feitos, falhas };
}

export function dispensar(db, id, agora = new Date()) {
  const { changes } = db.prepare("UPDATE conferencia_faturamento SET resolvida_em = ?, motivo = 'manual' WHERE id = ? AND resolvida_em IS NULL").run(agora.toISOString(), id);
  if (!changes) throw erro('divergência não encontrada', 404);
}

export const arquivoDoRelatorio = (db) => {
  const ultimo = ultimoRelatorio(db);
  if (!ultimo) return null;
  return { nome: ultimo.nome || 'faturamento.xlsx', xlsx: Buffer.from(db.prepare('SELECT xlsx FROM conferencia_relatorios WHERE id = ?').get(ultimo.id).xlsx) };
};
