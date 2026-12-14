/**
 * Transporte dos pedidos de caixaria tirado dos PDFs de instrução (driveInstrucoes.js).
 *
 * A instrução se liga ao pedido HAJAN só pelo número do pedido JBS ou pela Inst. Filial. O
 * resultado fica na tabela transporte_instrucao, que o preenchimento automático (store.js) usa por
 * último, depois do que foi digitado e do que veio da nota ou do faturamento. A tabela não é
 * limpa quando o PDF sai da janela guardada: o que o pedido já recebeu continua.
 */
import { nome, placasDe, statusPedidoHajan } from './emissorJbsMontagem.js';
import { extrairPedidos } from './parsers/pedidoJbs.js';

/** Até este peso a carga vai de bitruck (uma placa); acima, carreta (até duas). */
const LIMITE_BITRUCK_KG = 18000;

const unicos = (lista) => [...new Set(lista.filter(Boolean))].sort();
// o leitor do PDF tira os espaços: acha cada placa mesmo que venham coladas
const formatarInst = (codigo) => {
  const digitos = String(codigo ?? '').replace(/\D/g, '');
  return digitos.length > 3 ? `${digitos.slice(0, -3)}.${digitos.slice(-3)}` : null;
};

const CAMPOS = ['instFiliais', 'placas', 'motoristas', 'transportadoras'];
const juntarCampos = (itens) => Object.fromEntries(CAMPOS.map((c) => [c, unicos(itens.flatMap((i) => i[c]))]));

/** Pedidos de um PDF agrupados por instrução + Inst. Filial, com o transporte de cada uma. */
export function instrucoesComTransporte(pedidos) {
  const porChave = new Map();
  for (const pedido of pedidos) {
    for (const carga of pedido.cargas ?? []) {
      if (!carga.instrucao) continue;
      const chave = `${carga.instrucao}|${carga.inst_filial}`;
      const parte = {
        pedidosJbs: [String(pedido.numero)],
        instFiliais: [carga.inst_filial],
        placas: placasDe(pedido.placa),
        motoristas: [nome(pedido.motorista)],
        transportadoras: [nome(pedido.transportadora)],
      };
      const atual = porChave.get(chave);
      porChave.set(chave, {
        chave,
        instFilial: carga.inst_filial,
        pedidosJbs: unicos([...(atual?.pedidosJbs ?? []), ...parte.pedidosJbs]),
        ...juntarCampos(atual ? [atual, parte] : [parte]),
      });
    }
  }
  return [...porChave.values()];
}

/** Uma linha por pedido HAJAN (número + unidade) com tudo que as instruções dele trazem. */
export function juntarTransporte(instrucoes, emitidos) {
  const porPedido = new Map();
  for (const instrucao of instrucoes) {
    const status = statusPedidoHajan(instrucao, emitidos);
    if (status.tipo !== 'gerado') continue;
    for (const numero of status.numeros) {
      for (const sigla of unicos(emitidos.filter((e) => e.numero === numero).map((e) => e.sigla))) {
        const chave = `${numero}|${sigla}`;
        if (!porPedido.has(chave)) porPedido.set(chave, { numero, sigla, partes: [] });
        porPedido.get(chave).partes.push(instrucao);
      }
    }
  }
  return [...porPedido.values()].map(({ numero, sigla, partes }) => ({ numero, sigla, ...juntarCampos(partes) }));
}

function preparar(db) {
  db.exec(`CREATE TABLE IF NOT EXISTS transporte_instrucao (
    numero TEXT NOT NULL,
    sigla TEXT NOT NULL,
    dados TEXT NOT NULL,
    PRIMARY KEY (numero, sigla))`);
}

/** O pedido saiu do Histórico, ou o número vai ser regravado: o transporte dele sai junto. */
export function esquecerTransporte(db, numero) {
  preparar(db);
  return db.prepare('DELETE FROM transporte_instrucao WHERE numero = ?').run(String(numero)).changes > 0;
}

export function renumerarTransporte(db, numero, novo) {
  esquecerTransporte(db, novo);
  db.prepare("UPDATE transporte_instrucao SET numero = ?, dados = json_set(dados, '$.numero', ?) WHERE numero = ?").run(
    String(novo),
    String(novo),
    String(numero),
  );
}

/**
 * O pedido gerado já traz a Inst. Filial, a placa, o motorista e a transportadora do PDF: guarda
 * como a instrução recebida por e-mail, que depois o substitui se chegar. Devolve true se havia ou
 * passou a haver algo deste número (só então as cargas precisam ser recalculadas).
 */
export function gravarTransporteDoPedido(db, clone) {
  preparar(db);
  const numero = String(clone.numero);
  // a mesma sigla que a carga usa como rota
  const sigla = nome(String(clone.unidade ?? '').split('-')[0]);
  // sai o que um pedido gerado gravou e o que é de outra unidade (número reaproveitado);
  // o que veio do PDF de instrução desta unidade fica
  const apagou = db
    .prepare("DELETE FROM transporte_instrucao WHERE numero = ? AND (sigla <> ? OR json_extract(dados, '$.doPedido'))")
    .run(numero, sigla).changes > 0;
  if (clone.importado) return apagou;
  const dados = juntarCampos(
    (clone.entregas ?? []).map((e) => ({
      instFiliais: [String(e.inst_filial ?? '').replace(/\D/g, '')],
      placas: placasDe(e.placa),
      motoristas: [nome(e.motorista)],
      transportadoras: [nome(e.transportadora)],
    })),
  );
  if (!CAMPOS.some((campo) => dados[campo].length)) return apagou;
  const { changes } = db.prepare('INSERT OR IGNORE INTO transporte_instrucao (numero, sigla, dados) VALUES (?, ?, ?)').run(
    numero,
    sigla,
    JSON.stringify({ numero, sigla, doPedido: true, ...dados }),
  );
  return apagou || changes > 0;
}

const temTabela = (db, nome) => Boolean(db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?").get(nome));

/** PDFs já lidos, por função de leitura: o mesmo arquivo não é aberto de novo a cada rodada. */
const lidos = new WeakMap();

function instrucoesGuardadas(db, ler) {
  if (!temTabela(db, 'emissor_instrucoes_pdf')) return [];
  if (!lidos.has(ler)) lidos.set(ler, new Map());
  const cache = lidos.get(ler);
  const buscarPdf = db.prepare('SELECT pdf FROM emissor_instrucoes_pdf WHERE drive_id = ?');
  // do mais antigo para o mais novo: o PDF corrigido substitui o anterior da mesma instrução
  const arquivos = db
    .prepare('SELECT drive_id FROM emissor_instrucoes_pdf WHERE duplicado = 0 AND erro IS NULL ORDER BY recebido_em, drive_id')
    .all();
  const porChave = new Map();
  for (const { drive_id: id } of arquivos) {
    if (!cache.has(id)) {
      try {
        cache.set(id, instrucoesComTransporte(ler(Buffer.from(buscarPdf.get(id).pdf))));
      } catch (erro) {
        console.error(`transporte da instrução (${id}):`, erro.message);
        cache.set(id, []);
      }
    }
    for (const instrucao of cache.get(id)) porChave.set(instrucao.chave, instrucao);
  }
  return [...porChave.values()];
}

/** Recalcula a tabela a partir dos PDFs guardados. Devolve true se alguma linha mudou. */
export function atualizarTransporte(db, emitidos, ler = extrairPedidos) {
  preparar(db);
  const atual = db.prepare('SELECT dados FROM transporte_instrucao WHERE numero = ? AND sigla = ?');
  const gravar = db.prepare('INSERT OR REPLACE INTO transporte_instrucao (numero, sigla, dados) VALUES (?, ?, ?)');
  let mudou = false;
  const instrucoes = instrucoesGuardadas(db, ler);
  // além das linhas por pedido, uma por Inst. Filial (numero vazio): vale para o pedido que a tem anotada
  const porFilial = unicos(instrucoes.map((i) => i.instFilial)).map((filial) => ({
    numero: '',
    sigla: filial,
    ...juntarCampos(instrucoes.filter((i) => i.instFilial === filial)),
  }));
  for (const linha of [...juntarTransporte(instrucoes, emitidos), ...porFilial]) {
    const dados = JSON.stringify(linha);
    if (atual.get(linha.numero, linha.sigla)?.dados === dados) continue;
    gravar.run(linha.numero, linha.sigla, dados);
    mudou = true;
  }
  return mudou;
}

export function lerTransporte(db) {
  if (!temTabela(db, 'transporte_instrucao')) return [];
  return db.prepare('SELECT dados FROM transporte_instrucao').all().map((l) => JSON.parse(l.dados));
}

/** O motivo para não preencher, quando o que veio quebra as regras de um caminhão só. */
function motivoParaConferir({ instFiliais, placas, motoristas, transportadoras }, pesoKg) {
  if (instFiliais.length > 1) return `${instFiliais.length} instruções filiais no mesmo pedido`;
  if (motoristas.length > 1) return `${motoristas.length} motoristas no mesmo pedido`;
  if (transportadoras.length > 1) return `${transportadoras.length} transportadoras no mesmo pedido`;
  const bitruck = pesoKg != null && pesoKg <= LIMITE_BITRUCK_KG;
  if (placas.length > (bitruck ? 1 : 2)) return `${placas.length} placas para ${bitruck ? 'um bitruck' : 'uma carreta'}`;
  return null;
}

/**
 * @param pedido linha da tabela orders (number, route, total_kg, branch_instruction)
 * @param rotas unidades em que existe caixaria com este número
 */
export function transporteDoPedido(pedido, linhas, rotas) {
  // o que veio de um pedido gerado só vale na mesma unidade: o número pode repetir o de outra carga
  const peloNumero = linhas.filter(
    (l) => l.numero === String(pedido.number) && ((rotas.length < 2 && !l.doPedido) || l.sigla === pedido.route),
  );
  const filial = String(pedido.branch_instruction ?? '').replace(/\D/g, '');
  // sem ligação pelo número JBS, vale a Inst. Filial anotada no pedido
  const dele = peloNumero.length ? peloNumero : linhas.filter((l) => l.numero === '' && filial && l.sigla === filial);
  if (!dele.length) return null;
  const junto = juntarCampos(dele);
  const conferir = motivoParaConferir(junto, pedido.total_kg);
  if (conferir) return { instrucao: null, placas: [], transportadora: null, motorista: null, conferir };
  return {
    instrucao: formatarInst(junto.instFiliais[0]),
    placas: junto.placas,
    transportadora: junto.transportadoras[0] ?? null,
    motorista: junto.motoristas[0] ?? null,
    conferir: null,
  };
}
