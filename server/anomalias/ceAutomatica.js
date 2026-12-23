/**
 * Completa a anomalia com o que a NF e o pedido já dizem, só nos campos vazios e sem gravar:
 * a equipe confere na ficha e o que ela digitar manda.
 */
import { ehEsc } from '../emissor/emissorRegras.js';
import { clientesDaCarga } from '../cargas/paradas.js';
import { mesmoCliente } from '../cadastros/mesmoCliente.js';
import { completarDevolucao } from '../abatimentos/devolucaoDaPlanilha.js';

const digitos = (v) => String(v ?? '').replace(/\D/g, '');
const normalizar = (v) =>
  String(v ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toUpperCase()
    .replace(/^\s*DESOSSA\s*-\s*/, '')
    .replace(/\s+-\s+.*$/, '')
    .replace(/ (I|II|III)$/, '')
    .trim();

/** Tabela ou coluna que ainda não existe neste banco vale como "sem dado". */
const consultar = (db, sql, ...valores) => {
  try {
    return db.prepare(sql).all(...valores);
  } catch (erro) {
    if (/no such (table|column)/i.test(String(erro?.message))) return [];
    throw erro;
  }
};

/** Sigla da unidade que emitiu a nota; sem uma única certa, a cidade por extenso. */
export function unidadeDaNota(nota, db) {
  const cnpj = String(nota.chave ?? '').slice(6, 20);
  const unidades = consultar(db, 'SELECT sigla, nome, cnpj, cidade, uf FROM cad_unidades');
  const peloCnpj = unidades.filter((u) => cnpj && digitos(u.cnpj) === cnpj);
  if (peloCnpj.length === 1) return peloCnpj[0].sigla;
  const cidade = normalizar(nota.emit_cidade);
  if (!cidade) return '';
  const naCidade = unidades.filter((u) => normalizar(u.cidade || u.nome) === cidade && (!u.uf || u.uf === nota.emit_uf));
  return naCidade.length === 1 ? naCidade[0].sigla : [cidade, nota.emit_uf].filter(Boolean).join('/');
}

function motoristaDaNota(nota, db) {
  const cpf = digitos(nota.cpf_motorista);
  if (cpf.length !== 11) return '';
  const formatado = `CPF ${cpf.replace(/^(\d{3})(\d{3})(\d{3})(\d{2})$/, '$1.$2.$3-$4')}`;
  const nome = consultar(db, 'SELECT nome, cpf FROM cad_motoristas').find((m) => digitos(m.cpf) === cpf)?.nome ?? '';
  // cadastro criado das notas guarda só o CPF no lugar do nome
  const deVerdade = nome && !/\d{3}|\bCPF\b/i.test(nome);
  return deVerdade ? `${nome} – ${formatado}` : formatado;
}

/** Como a equipe escreve: "2577 TCM"; charque e SPG levam o tipo junto. */
export const escreverPedido = ({ type, number, route }) => {
  const tipo = type === 'PCS' ? 'PÇS' : type;
  if (!/^[A-Z]{3}$/.test(route ?? '')) return `${tipo} ${number}`;
  return ['CXS', 'PÇS'].includes(tipo) ? `${number} ${route}` : `${tipo} ${number} ${route}`;
};

/** Pedidos em que o relatório de faturamento lista a NF (número e data: cada planta numera as suas). */
function pedidosDoFaturamento(nota, db) {
  const numero = Number(nota.numero);
  const dia = String(nota.emissao ?? '').slice(0, 10);
  if (!numero || !dia) return new Set();
  const linhas = consultar(db, 'SELECT order_id, data FROM billing WHERE data LIKE ?', `%${numero}%`);
  return new Set(
    linhas
      .filter((l) => (JSON.parse(l.data).invoices ?? []).some((n) => Number(n.number) === numero && n.date === dia))
      .map((l) => l.order_id),
  );
}

/** O pedido da nota: o vínculo feito à mão, o do faturamento ou o único com a instrução dela. */
function pedidoDaNota(nota, db) {
  const [manual] = consultar(db, 'SELECT numero FROM notas_vinculos_manuais WHERE casamento = ?', nota.casamento ?? '');
  const instrucoes = [nota.instrucao, nota.inst_filial].map(digitos).filter(Boolean);
  const faturados = manual ? new Set() : pedidosDoFaturamento(nota, db);
  if (!manual && !faturados.size && !instrucoes.length) return null;
  const achados = new Map();
  for (const p of consultar(db, 'SELECT id, type, number, route, branch_instruction FROM orders ORDER BY rowid')) {
    let bate;
    if (manual) bate = p.number === manual.numero;
    else if (faturados.size) bate = faturados.has(p.id);
    else bate = String(p.branch_instruction ?? '').split(/\D+/).some((i) => instrucoes.includes(i));
    if (bate) achados.set(`${p.type}|${p.number}`, p); // a revisão mais nova fica
  }
  return achados.size === 1 ? [...achados.values()][0] : null;
}

/** "3 entregas": clientes que o caminhão visita, sem o escritório. */
export function descreverCarga(entregas) {
  const n = clientesDaCarga(entregas.filter((e) => !ehEsc(e.name))).length;
  return n ? `${n} ${n === 1 ? 'entrega' : 'entregas'}` : '';
}

const cargaDoPedido = (pedido, db) =>
  descreverCarga(consultar(db, 'SELECT seq, name, city FROM deliveries WHERE order_id = ? ORDER BY seq', pedido.id));

function notaDaAnomalia(anomalia, db) {
  const chave = consultar(db, 'SELECT chave_nf FROM anomalias WHERE id = ?', anomalia.id)[0]?.chave_nf;
  const porChave = chave ? consultar(db, 'SELECT * FROM notas_drive WHERE chave = ?', chave)[0] : null;
  if (porChave) return porChave;
  const numero = digitos(anomalia.nf);
  if (!numero) return null;
  const notas = consultar(
    db,
    "SELECT * FROM notas_drive WHERE numero IN (?, ?) AND COALESCE(situacao, '') <> 'cancelada' ORDER BY emissao DESC",
    numero,
    String(Number(numero)),
  );
  return notas.find((nota) => mesmoCliente(nota.destinatario, anomalia.cliente)) ?? null;
}

const planilhas = (db) => consultar(db, "SELECT dados FROM abat_linhas WHERE tipo IN ('ra', 'ap')").map((l) => JSON.parse(l.dados));

export function completarCe(entrada, db) {
  const anomalia = completarDevolucao(entrada, planilhas(db));
  const nota = notaDaAnomalia(anomalia, db);
  if (!nota) return anomalia;
  const pedido = pedidoDaNota(nota, db);
  // as anomalias antigas guardaram a instrução filial no lugar da planta
  const semPlanta = !anomalia.planta || digitos(anomalia.planta) === anomalia.planta;
  const praca = /^[A-Z]{3}$/.test(anomalia.rota ?? '') ? anomalia.rota : '';
  const sugestoes = {
    planta: semPlanta ? unidadeDaNota(nota, db) || praca : '',
    placa: nota.placa_veiculo || nota.placa || '',
    motorista: motoristaDaNota(nota, db),
    transportadora: nota.transportadora ?? '',
    pedido: pedido ? escreverPedido(pedido) : '',
    carga: pedido ? cargaDoPedido(pedido, db) : '',
  };
  const completa = { ...anomalia };
  if (semPlanta) completa.planta = sugestoes.planta;
  for (const [campo, valor] of Object.entries(sugestoes)) if (campo !== 'planta' && !completa[campo] && valor) completa[campo] = valor;
  // a data da CE é a do faturamento: a da nota vale sobre o que estiver gravado
  const faturamento = /^\d{4}-\d{2}-\d{2}/.exec(nota.emissao ?? '')?.[0];
  if (faturamento) Object.assign(completa, { data_embarque: faturamento, data_faturamento: faturamento });
  return completa;
}
