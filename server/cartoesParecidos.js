/**
 * Cartões de caixaria da mesma unidade, de embarque próximo, que ainda não têm instrução ligada:
 * ao emitir um pedido novo eles podem ser a mesma carga (emitida antes por planilha ou à mão).
 * "Sem instrução ligada" = Inst. Filial vazia, desconhecida (nem em instruções salvas nem em notas)
 * ou de outra unidade; cartões emitidos pelo site (com clone) ficam de fora. Só os dígitos contam: "984.917" e "984917" são a mesma instrução.
 */
const JANELA_DIAS = 7;
const MS_POR_DIA = 86_400_000;
const MIN_DIGITOS = 4;

const soDigitos = (valor) => String(valor ?? '').replace(/\D/g, '');

function paraIso(texto) {
  const valor = String(texto ?? '').trim();
  const br = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(valor);
  return br ? `${br[3]}-${br[2]}-${br[1]}` : valor.slice(0, 10);
}

function lerTabela(db, sql) {
  try {
    return db.prepare(sql).all();
  } catch {
    return []; // tabela ausente (banco novo): ninguém é "conhecido"
  }
}

export function cartoesParecidos(db, { sigla, embarque, numero }) {
  const alvo = Date.parse(paraIso(embarque));
  const unidade = String(sigla ?? '').trim().toUpperCase();
  if (!unidade || Number.isNaN(alvo)) return [];

  const unidadeDaInstrucao = new Map();
  for (const linha of lerTabela(db, 'SELECT inst_filial, unidade FROM emissor_instrucoes_jbs')) {
    const chave = soDigitos(linha.inst_filial);
    if (chave) unidadeDaInstrucao.set(chave, String(linha.unidade ?? '').trim().toUpperCase());
  }
  const dasNotas = new Set(
    lerTabela(db, "SELECT DISTINCT inst_filial FROM notas_drive WHERE COALESCE(inst_filial, '') <> ''")
      .map((linha) => soDigitos(linha.inst_filial))
      .filter(Boolean),
  );

  // cartão emitido pelo site tem clone (pedido JBS e Inst. Filial gravados): o aviso de "instrução já tem pedido" cobre
  const comClone = new Set(
    lerTabela(db, 'SELECT numero, categoria FROM emissor_pedidos_clonagem').map((linha) => `${linha.numero}|${linha.categoria}`),
  );

  const ligada = (instrucao) => {
    const chave = soDigitos(instrucao);
    if (chave.length < MIN_DIGITOS) return false;
    if (unidadeDaInstrucao.has(chave)) {
      const dona = unidadeDaInstrucao.get(chave);
      return !dona || dona === unidade;
    }
    return dasNotas.has(chave);
  };

  return db
    .prepare("SELECT number, route, ship_date, branch_instruction FROM orders WHERE type = 'CXS' AND UPPER(route) = ? ORDER BY ship_date DESC, number DESC")
    .all(unidade)
    .filter((cartao) => String(cartao.number) !== String(numero))
    .filter((cartao) => Math.abs(Date.parse(paraIso(cartao.ship_date)) - alvo) <= JANELA_DIAS * MS_POR_DIA)
    .filter((cartao) => !comClone.has(`${cartao.number}|CXS`))
    .filter((cartao) => !ligada(cartao.branch_instruction))
    .map((cartao) => ({
      numero: String(cartao.number),
      rota: String(cartao.route),
      embarque: paraIso(cartao.ship_date),
      instrucao: String(cartao.branch_instruction ?? '').trim(),
    }));
}

/** Texto do 409: lista os cartões e diz por que eles aparecem. */
export function mensagemCartoesParecidos(cartoes) {
  const lista = cartoes
    .map((c) => {
      const [, mes, dia] = /^\d{4}-(\d{2})-(\d{2})/.exec(c.embarque) ?? [];
      return `${c.numero} (${c.rota}, embarque ${dia}/${mes}${c.instrucao ? `, instrução "${c.instrucao}"` : ', sem instrução'})`;
    })
    .join('; ');
  return `há pedido(s) da mesma unidade sem instrução ligada: ${lista}. Pode ser a mesma carga`;
}
