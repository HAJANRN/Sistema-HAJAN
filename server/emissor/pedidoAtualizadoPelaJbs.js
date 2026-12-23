/**
 * Pedido já feito que acompanha a instrução da JBS: quando chega um PDF de instrução com outro carro
 * (placa, motorista, transportadora) ou outra data de embarque para a mesma Inst. Filial, o pedido é
 * atualizado sozinho (clone, carga em Cargas e PDF). Entregas, datas de entrega e produtos NÃO mudam
 * sozinhos: continuam só como aviso, porque alteram o que foi enviado à JBS.
 *
 * Só age quando o conteúdo da instrução mudou desde a última vez que o sistema a viu; assim uma
 * correção feita à mão no pedido não é desfeita a cada sincronização. Na primeira vez que vê uma
 * instrução, só registra o que ela traz.
 */
import { clonesEmAndamento } from '../cadastros/cadastroNosPedidos.js';
import { categoriaDoClone } from './emissorIdentidade.js';

const apenasDigitos = (valor) => String(valor ?? '').replace(/\D/g, '');
const igualLista = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);
const DATA_BR = /^\d{2}\/\d{2}\/\d{4}$/;
const formatarPlaca = (placa) => (/^[A-Z]{3}\d/.test(placa) ? `${placa.slice(0, 3)}-${placa.slice(3)}` : placa);

/** Assinatura do que a instrução diz sobre carro e embarque. */
export const assinaturaDaInstrucao = (i) =>
  JSON.stringify([i.instFilial, i.placas, i.motoristas, i.transportadoras, i.embarque ?? '']);

/**
 * Aplica a instrução ao clone. Devolve { clone, trocas: [{ campo, de, para }] }; sem troca, o mesmo clone.
 * Motorista e transportadora só trocam se a instrução traz um só; placa, se traz até duas.
 */
/** Entregas do pedido que esta instrução cobre: pela Inst. Filial; se ela mudou de número, pelo pedido JBS. */
export function entregasDaInstrucao(clone, instrucao) {
  const filial = apenasDigitos(instrucao.instFilial);
  const entregas = clone.entregas ?? [];
  const pelaFilial = entregas.filter((e) => filial && apenasDigitos(e.inst_filial) === filial);
  if (pelaFilial.length) return new Set(pelaFilial);
  const numeros = new Set((instrucao.pedidosJbs ?? []).map(String));
  // pedido JBS dividido em cargas: a entrega que está na Inst. Filial de outra carga não é desta
  const deOutraCarga = (e) => (instrucao.outrasCargas?.[e.pedido_jbs] ?? []).map(apenasDigitos).includes(apenasDigitos(e.inst_filial));
  return new Set(entregas.filter((e) => numeros.has(String(e.pedido_jbs ?? '')) && !deOutraCarga(e)));
}

export function aplicarInstrucaoAoClone(clone, instrucao) {
  const entregas = clone.entregas ?? [];
  const ligadas = entregasDaInstrucao(clone, instrucao);
  const filiaisDoPedido = new Set(entregas.map((e) => apenasDigitos(e.inst_filial)).filter(Boolean));
  if (!ligadas.size) return { clone, trocas: [] };
  const trocas = [];
  const novasEntregas = entregas.map((entrega) => {
    if (!ligadas.has(entrega)) return entrega;
    const nova = { ...entrega };
    const placas = instrucao.placas ?? [];
    if (placas.length >= 1 && placas.length <= 2) {
      const depois = placas.map(formatarPlaca).join(' ');
      const antes = String(entrega.placa ?? '').trim();
      const iguais = igualLista(
        [...(antes.toUpperCase().match(/[A-Z]{3}-?\d[A-Z0-9]\d{2}/g) ?? [])].map((p) => p.replace('-', '')).sort(),
        [...placas].sort(),
      );
      if (!iguais) {
        nova.placa = depois;
        trocas.push({ campo: 'placa', de: antes, para: depois });
      }
    }
    for (const [campo, lista] of [['motorista', instrucao.motoristas], ['transportadora', instrucao.transportadoras]]) {
      if (lista?.length !== 1) continue;
      const antes = String(entrega[campo] ?? '').replace(/\s+/g, ' ').trim();
      if (antes.toUpperCase() !== lista[0]) {
        nova[campo] = lista[0];
        trocas.push({ campo, de: antes, para: lista[0] });
      }
    }
    return nova;
  });
  let atualizado = { ...clone, entregas: novasEntregas };
  // a data vale para o pedido todo, então só muda se ele tem uma Inst. Filial só
  if (filiaisDoPedido.size === 1 && DATA_BR.test(instrucao.embarque ?? '') && instrucao.embarque !== clone.data_embarque) {
    trocas.push({ campo: 'data de embarque', de: clone.data_embarque ?? '', para: instrucao.embarque });
    atualizado = { ...atualizado, data_embarque: instrucao.embarque };
  }
  return trocas.length ? { clone: atualizado, trocas } : { clone, trocas: [] };
}

const temTabela = (db, nome) => Boolean(db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?").get(nome));

export function prepararAtualizacoesJbs(db) {
  db.exec(`CREATE TABLE IF NOT EXISTS pedidos_instrucao_vista (
    numero TEXT NOT NULL, categoria TEXT NOT NULL, inst_filial TEXT NOT NULL, assinatura TEXT NOT NULL,
    PRIMARY KEY (numero, categoria, inst_filial))`);
  // pedido gravado cuja carga ou PDF ainda não foram refeitos: tenta de novo na próxima rodada
  db.exec('CREATE TABLE IF NOT EXISTS pedidos_jbs_pendentes (numero TEXT NOT NULL, categoria TEXT NOT NULL, PRIMARY KEY (numero, categoria))');
  db.exec(`CREATE TABLE IF NOT EXISTS pedidos_atualizados_jbs (
    id INTEGER PRIMARY KEY AUTOINCREMENT, quando TEXT NOT NULL, numero TEXT NOT NULL, campo TEXT NOT NULL,
    de TEXT, para TEXT, resultado TEXT NOT NULL)`);
}

/** Datas do resumo semanal seguem o formato que já tinham (ISO ou dd/mm/aaaa). */
function atualizarSemana(db, clone, embarque) {
  if (!temTabela(db, 'emissor_pedidos_semana')) return;
  const [dia, mes, ano] = embarque.split('/');
  const categorias = categoriaDoClone(clone).split('-');
  for (const categoria of categorias) {
    const linha = db.prepare('SELECT data_embarque FROM emissor_pedidos_semana WHERE numero = ? AND categoria = ?').get(String(clone.numero), categoria);
    if (!linha) continue;
    const valor = /^\d{4}-/.test(String(linha.data_embarque ?? '')) ? `${ano}-${mes}-${dia}` : embarque;
    db.prepare('UPDATE emissor_pedidos_semana SET data_embarque = ? WHERE numero = ? AND categoria = ?').run(valor, String(clone.numero), categoria);
  }
}

/**
 * @param instrucoes instruções dos PDFs recebidos ({ instFilial, placas, motoristas, transportadoras, embarque })
 * @param agir { backup, sincronizar(clone), regerar(clone) } (nos testes, substitutos)
 * @param avisar ({ numero, categoria, descricao }) chamado por pedido atualizado
 */
export async function atualizarPedidosPelasInstrucoes(db, instrucoes, agir, avisar = () => {}, agora = new Date().toISOString()) {
  prepararAtualizacoesJbs(db);
  const vistas = db.prepare('SELECT assinatura FROM pedidos_instrucao_vista WHERE numero = ? AND categoria = ? AND inst_filial = ?');
  const marcar = db.prepare('INSERT OR REPLACE INTO pedidos_instrucao_vista (numero, categoria, inst_filial, assinatura) VALUES (?, ?, ?, ?)');
  const registrar = db.prepare('INSERT INTO pedidos_atualizados_jbs (quando, numero, campo, de, para, resultado) VALUES (?, ?, ?, ?, ?, ?)');
  const pendente = db.prepare('INSERT OR IGNORE INTO pedidos_jbs_pendentes (numero, categoria) VALUES (?, ?)');
  const resolvida = db.prepare('DELETE FROM pedidos_jbs_pendentes WHERE numero = ? AND categoria = ?');
  const atualizados = [];
  const emAndamento = clonesEmAndamento(db);
  // o payload já foi gravado mas a carga ou o PDF falharam: refaz só essas duas etapas
  const pendentes = new Set(db.prepare('SELECT numero, categoria FROM pedidos_jbs_pendentes').all().map((p) => `${p.categoria}|${p.numero}`));
  for (const clone of emAndamento) {
    if (!pendentes.has(`${categoriaDoClone(clone)}|${clone.numero}`)) continue;
    try {
      await agir.sincronizar(clone);
      await agir.regerar(clone);
      resolvida.run(String(clone.numero), categoriaDoClone(clone));
    } catch (erro) {
      console.error(`pedido ${clone.numero}: carga ou PDF ainda não refeitos:`, erro.message);
    }
  }
  for (const original of emAndamento) {
    let clone = original;
    const trocas = [];
    const marcas = [];
    const numero = String(original.numero);
    const categoria = categoriaDoClone(original);
    for (const instrucao of instrucoes) {
      const filial = apenasDigitos(instrucao.instFilial);
      // a mesma Inst. Filial pode vir em mais de uma instrução: cada uma tem a sua marca
      const chaveVista = `${instrucao.chave ?? filial}`;
      const assinatura = assinaturaDaInstrucao(instrucao);
      const antes = vistas.get(numero, categoria, chaveVista)?.assinatura;
      if (antes === assinatura) continue;
      if (antes === undefined) {
        // primeira vez: só aprende o que a instrução traz (não mexe em pedido antigo)
        if (entregasDaInstrucao(clone, instrucao).size) marcas.push([chaveVista, assinatura]);
        continue;
      }
      const feito = aplicarInstrucaoAoClone(clone, instrucao);
      clone = feito.clone;
      trocas.push(...feito.trocas);
      marcas.push([chaveVista, assinatura]);
    }
    if (!trocas.length) {
      for (const [filial, assinatura] of marcas) marcar.run(numero, categoria, filial, assinatura);
      continue;
    }
    let resultado = 'atualizado';
    try {
      agir.backup?.();
      db.exec('BEGIN IMMEDIATE');
      try {
        db.prepare('UPDATE emissor_pedidos_clonagem SET payload = ? WHERE numero = ? AND categoria = ?').run(
          JSON.stringify(clone),
          numero,
          categoria,
        );
        const mudouData = trocas.some((t) => t.campo === 'data de embarque');
        if (mudouData) atualizarSemana(db, clone, clone.data_embarque);
        for (const [chave, assinatura] of marcas) marcar.run(numero, categoria, chave, assinatura);
        pendente.run(numero, categoria);
        db.exec('COMMIT');
      } catch (erro) {
        db.exec('ROLLBACK');
        throw erro;
      }
      await agir.sincronizar(clone);
      await agir.regerar(clone);
      resolvida.run(numero, categoria);
      const descricao = [...new Set(trocas.map((t) => (t.de ? `${t.campo} ${t.de} → ${t.para}` : `${t.campo} → ${t.para}`)))].join('; ');
      atualizados.push({ numero, categoria, descricao });
      avisar({ numero, categoria, descricao });
    } catch (erro) {
      resultado = `erro: ${erro.message}`;
      console.error(`pedido ${numero} não acompanhou a instrução da JBS:`, erro);
    }
    for (const t of trocas) registrar.run(agora, numero, t.campo, t.de ?? '', t.para ?? '', resultado);
  }
  return atualizados;
}
