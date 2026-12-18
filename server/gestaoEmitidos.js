/**
 * Pedidos emitidos pelo sistema (Histórico de pedidos): substituir, renumerar e excluir. Nada é
 * apagado do disco — PDF e clone que saem de circulação vão para a subpasta _excluidos.
 */
import { excluirCorrecoes, renumerarCorrecoes } from './correcoesPedido.js';
import fs from 'node:fs';
import path from 'node:path';
import { normalizarClone } from './cloneAntigo.js';
import { CLONES_DIR, PDF_DIRS, PDF_LOCAL_DIR } from './config.js';
import { gravar } from './emissorBanco.js';
import { categoriaDoClone, nomeArquivoClone } from './emissorIdentidade.js';
import { backupDoBanco } from './emissorImportar.js';
import { removerCargasDoPedido, renumerarCargasDoPedido, sincronizarCargas } from './cargaDoPedido.js';
import { gerarPdf } from './emissorPdf.js';
import { nomeArquivoPdf, resumoPedido } from './emissorRegras.js';

const erro = (mensagem, status = 400) => Object.assign(new Error(mensagem), { status, publico: true });

export const PASTA_EXCLUIDOS = '_excluidos';

export function pastasDoPdf() {
  const pastas = PDF_DIRS.filter((dir) => fs.existsSync(dir));
  if (!pastas.includes(PDF_LOCAL_DIR)) {
    try {
      fs.mkdirSync(PDF_LOCAL_DIR, { recursive: true });
      pastas.push(PDF_LOCAL_DIR);
    } catch {
      // sem a pasta local: o PDF fica só onde a rede permitir
    }
  }
  return pastas;
}

export function gravarAtomico(caminho, conteudo) {
  const temporario = `${caminho}.tmp`;
  fs.writeFileSync(temporario, conteudo);
  fs.renameSync(temporario, caminho);
}

const semanaDe = (db, numero) =>
  db.prepare('SELECT categoria, sigla, data_embarque FROM emissor_pedidos_semana WHERE numero = ?').all(numero);

function clonesDe(db, numero) {
  return db.prepare('SELECT categoria, payload FROM emissor_pedidos_clonagem WHERE numero = ?').all(numero);
}

function cloneDe(db, numero, categoria) {
  const candidatos = clonesDe(db, numero).filter((linha) => linha.categoria === categoria);
  const linha = candidatos[0];
  if (!linha) return null;
  try {
    return JSON.parse(linha.payload);
  } catch {
    return null;
  }
}

const brParaIso = (texto) => {
  const achado = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(String(texto ?? ''));
  return achado ? `${achado[3]}-${achado[2]}-${achado[1]}` : '';
};

export const siglaDaUnidade = (unidade) => String(unidade ?? '').trim().split(/\s*-\s*/)[0].slice(0, 12) || 'SEM';

function identidadeDoPedido(db, numero, categoria) {
  const clones = clonesDe(db, numero);
  const categoriasPedidas = categoria ? String(categoria).toUpperCase().split('-') : [];
  let candidatos = [];
  if (categoria) {
    candidatos = clones.filter((linha) => linha.categoria === String(categoria).toUpperCase());
    if (!candidatos.length) {
      candidatos = clones.filter((linha) =>
        String(linha.categoria).split('-').some((item) => categoriasPedidas.includes(item)),
      );
    }
  } else {
    candidatos = clones;
  }
  if (candidatos.length > 1) throw erro(`há mais de um pedido ${numero}; informe a categoria`, 409);

  const cloneLinha = candidatos[0] ?? null;
  const semana = semanaDe(db, numero);
  let categoriaId = cloneLinha?.categoria ?? '';
  if (!categoriaId) {
    const categorias = categoria
      ? categoriasPedidas.filter((cat) => semana.some((linha) => linha.categoria === cat))
      : [...new Set(semana.map((linha) => String(linha.categoria ?? '')))];
    categoriaId = categorias.join('-');
  }
  if (!categoriaId) return null;

  const categorias = categoriaId.split('-');
  const linhas = semana.filter((linha) => categorias.includes(String(linha.categoria ?? '')));
  const clone = cloneLinha
    ? (() => {
        try {
          return JSON.parse(cloneLinha.payload);
        } catch {
          return null;
        }
      })()
    : null;
  if (!linhas.length && !cloneLinha) return null;
  const sigla = linhas[0]?.sigla ?? (clone ? siglaDaUnidade(clone.unidade) : null);
  const embarque = linhas[0]?.data_embarque ?? brParaIso(clone?.data_embarque);
  return { numero, categoria: categoriaId, categorias, clone, sigla, embarque };
}

/** O pedido com essa identidade já foi gravado, ou null. */
export function emitidoDe(db, numero, categoria = '') {
  const registro = identidadeDoPedido(db, numero, categoria);
  if (!registro) return null;
  return {
    ...registro,
    fimDoNome: fimDoNomeDoPdf(numero, registro.sigla, registro.embarque, registro.categoria),
  };
}

/** O nome completo distingue também pedidos da mesma unidade, data e número em categorias diferentes. */
export function fimDoNomeDoPdf(numero, sigla, embarque, categoria = 'X') {
  if (!sigla || !embarque) return null;
  return nomeArquivoPdf({ numero, categorias: categoria, sigla, dataEmbarque: embarque });
}

/**
 * O pedido da linha clicada no histórico (mesmo número já foi usado por outra unidade ou data):
 * `clone` só vem se for desta linha; `categoria` só quando a linha é de um tipo só.
 */
export function emitidoDaLinha(db, numero, sigla, embarque, categoria = '') {
  const linhas = semanaDe(db, numero).filter((linha) => {
    if (sigla && linha.sigla !== sigla) return false;
    if (embarque && linha.data_embarque !== embarque) return false;
    return !categoria || String(categoria).split('-').includes(linha.categoria);
  });
  const categorias = new Set(linhas.map((l) => String(l.categoria ?? '')));
  const alvoCategoria = categoria || [...categorias].join('-');
  const registro = identidadeDoPedido(db, numero, alvoCategoria);
  const clone = registro?.clone ?? null;
  const alvoSigla = sigla || linhas[0]?.sigla || registro?.sigla || (clone ? siglaDaUnidade(clone.unidade) : null);
  const alvoData = embarque || linhas[0]?.data_embarque || registro?.embarque || brParaIso(clone?.data_embarque);
  const doClone = clone && siglaDaUnidade(clone.unidade) === alvoSigla && brParaIso(clone.data_embarque) === alvoData;
  const categoriaPdf = registro?.categoria ?? alvoCategoria;
  return {
    numero,
    fimDoNome: fimDoNomeDoPdf(numero, alvoSigla, alvoData, categoriaPdf),
    clone: doClone ? clone : null,
    categoria: categoriaPdf || null,
  };
}

/** O PDF emitido que está em disco (o mais novo), ou null. */
export function pdfGuardado(registro) {
  if (!registro?.fimDoNome) return null;
  let achado = null;
  for (const pasta of pastasDoPdf()) {
    try {
      for (const nome of fs.readdirSync(pasta)) {
        if (!nome.startsWith('Pedido Hajan ') || !nome.endsWith(registro.fimDoNome)) continue;
        const caminho = path.join(pasta, nome);
        const { mtimeMs } = fs.statSync(caminho);
        if (!achado || mtimeMs > achado.mtimeMs) achado = { caminho, nome, mtimeMs };
      }
    } catch {
      // pasta de rede fora do ar: segue para a próxima
    }
  }
  return achado;
}

function moverParaExcluidos(arquivo) {
  const destino = path.join(path.dirname(arquivo), PASTA_EXCLUIDOS);
  fs.mkdirSync(destino, { recursive: true });
  const carimbo = new Date().toISOString().replace(/[:.]/g, '-');
  fs.renameSync(arquivo, path.join(destino, `${carimbo} ${path.basename(arquivo)}`));
}

/** Tira de circulação os PDFs do pedido (menos `manter`); devolve avisos do que não deu. */
export function retirarPdfs(registro, manter = null) {
  const avisos = [];
  if (!registro?.fimDoNome) return avisos;
  for (const pasta of pastasDoPdf()) {
    try {
      for (const nome of fs.readdirSync(pasta)) {
        if (nome === manter || !nome.startsWith('Pedido Hajan ') || !nome.endsWith(registro.fimDoNome)) continue;
        moverParaExcluidos(path.join(pasta, nome));
      }
    } catch {
      avisos.push(`não foi possível retirar o PDF antigo de ${pasta}`);
    }
  }
  return avisos;
}

export function retirarClone(numero, categoria) {
  const arquivo = path.join(CLONES_DIR, nomeArquivoClone(numero, categoria));
  try {
    if (fs.existsSync(arquivo)) moverParaExcluidos(arquivo);
    const legado = path.join(CLONES_DIR, `${numero}.json`);
    if (fs.existsSync(legado)) {
      try {
        const payload = JSON.parse(fs.readFileSync(legado, 'utf8'));
        if (categoriaDoClone(payload) === categoria) moverParaExcluidos(legado);
      } catch {
        // Não é possível atribuir um clone legado corrompido a uma categoria.
      }
    }
    return [];
  } catch {
    return [`não foi possível retirar o clone antigo de ${CLONES_DIR}`];
  }
}

const numeroValido = (valor) => {
  const numero = String(valor ?? '').trim();
  if (!/^\d{1,10}$/.test(numero)) throw erro('número do pedido inválido (só dígitos)');
  return numero;
};

function transacao(db, fn) {
  db.exec('BEGIN IMMEDIATE');
  try {
    fn();
    db.exec('COMMIT');
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  }
}

export function excluirEmitido(entrada, categoriaOuDb = '', dbRecebido) {
  const categoria = typeof categoriaOuDb === 'string' ? categoriaOuDb : '';
  const db = typeof categoriaOuDb === 'object' ? categoriaOuDb : dbRecebido ?? gravar();
  const numero = numeroValido(entrada);
  const registro = emitidoDe(db, numero, categoria);
  if (!registro) throw erro(`pedido ${numero} não encontrado no histórico`, 404);
  backupDoBanco(db);
  transacao(db, () => {
    const placeholders = registro.categorias.map(() => '?').join(', ');
    db.prepare(`DELETE FROM emissor_pedidos_semana WHERE numero = ? AND categoria IN (${placeholders})`)
      .run(numero, ...registro.categorias);
    db.prepare('DELETE FROM emissor_pedidos_clonagem WHERE numero = ? AND categoria = ?').run(numero, registro.categoria);
    excluirCorrecoes(db, numero, registro.categoria);
  });
  removerCargasDoPedido(db, numero, registro.categorias);
  return { numero, avisos: [...retirarPdfs(registro), ...retirarClone(numero, registro.categoria)] };
}

/** Refaz o PDF a partir do clone, com o número que estiver nele. */
export async function pdfDoClone(db, guardado, categoria = null) {
  const clone = normalizarClone(guardado);
  const catalogo = new Map(db.prepare('SELECT codigo, categoria FROM emissor_produtos').all().map((p) => [String(p.codigo), p.categoria]));
  const clientes = new Map(
    db
      .prepare(
        `SELECT nome_formatado AS nome, COALESCE(cnpj,'') AS cnpj, COALESCE(cidade,'') AS cidade,
                COALESCE(uf,'') AS uf, COALESCE(prazo_padrao,'') AS prazo_padrao FROM emissor_clientes`,
      )
      .all()
      .map((c) => [c.nome, c]),
  );
  const entregas = (clone.entregas ?? []).map((e) => {
    const produtos = (e.produtos ?? []).map((p) => ({
      ...p,
      // pedidos gerados antes de o clone guardar a categoria: vale a do cadastro
      categoria:
        String(p.categoria ?? '').trim() ||
        String(catalogo.get(String(p.codigo)) ?? '').trim() ||
        (String(categoria ?? '').includes('-') ? '' : String(categoria ?? '').trim()) ||
        'PÇS',
    }));
    const pesoManual = e.peso_manual ?? null;
    return {
      ...e,
      produtos,
      pesoManual,
      peso: pesoManual ?? produtos.reduce((soma, p) => soma + p.qtd * p.peso, 0),
      prazo: clientes.get(e.cliente)?.prazo_padrao ?? '',
    };
  });
  const resumo = resumoPedido({ entregas });
  const sigla = siglaDaUnidade(clone.unidade);
  const dataEmbarque = brParaIso(clone.data_embarque);
  const buffer = await gerarPdf(
    {
      numero: clone.numero,
      sigla,
      categorias: resumo.categorias,
      atencao: clone.atencao ?? '',
      local: clone.local ?? '',
      unidade: clone.unidade ?? '',
      observacao: clone.observacao ?? '',
      dataEmissao: brParaIso(clone.data_pedido),
      dataEmbarque,
      dataEntrega: brParaIso(clone.data_entrega),
      pesoTotal: resumo.pesoTotal,
      veiculo: resumo.veiculo,
      nfsRemessa: resumo.nfsRemessa,
      entregas,
    },
    { clientes },
  );
  return { buffer, arquivo: nomeArquivoPdf({ numero: clone.numero, categorias: resumo.categorias, sigla, dataEmbarque }) };
}

export async function renumerarEmitido(entrada, entradaNova, categoriaOuDb = '', dbRecebido) {
  const categoria = typeof categoriaOuDb === 'string' ? categoriaOuDb : '';
  const db = typeof categoriaOuDb === 'object' ? categoriaOuDb : dbRecebido ?? gravar();
  const numero = numeroValido(entrada);
  const novo = numeroValido(entradaNova);
  if (novo === numero) throw erro('o pedido já tem esse número');
  const registro = emitidoDe(db, numero, categoria);
  if (!registro) throw erro(`pedido ${numero} não encontrado no histórico`, 404);
  if (emitidoDe(db, novo, registro.categoria)) throw erro(`já existe o pedido ${novo} na categoria ${registro.categoria}`, 409);
  const clone = registro.clone ? { ...registro.clone, numero: novo, categoria: registro.categoria } : null;
  backupDoBanco(db);
  transacao(db, () => {
    const placeholders = registro.categorias.map(() => '?').join(', ');
    db.prepare(`UPDATE emissor_pedidos_semana SET numero = ? WHERE numero = ? AND categoria IN (${placeholders})`)
      .run(novo, numero, ...registro.categorias);
    db.prepare('UPDATE emissor_pedidos_clonagem SET numero = ? WHERE numero = ? AND categoria = ?')
      .run(novo, numero, registro.categoria);
    renumerarCorrecoes(db, numero, registro.categoria, novo);
    if (clone) {
      db.prepare('UPDATE emissor_pedidos_clonagem SET payload = ? WHERE numero = ? AND categoria = ?')
        .run(JSON.stringify(clone), novo, registro.categoria);
    }
  });

  renumerarCargasDoPedido(db, numero, novo, registro.categorias);
  if (clone) sincronizarCargas(db, clone);

  const avisos = [];
  let arquivo = null;
  if (clone) {
    try {
      const pdf = await pdfDoClone(db, clone);
      for (const pasta of pastasDoPdf()) {
        try {
          gravarAtomico(path.join(pasta, pdf.arquivo), pdf.buffer);
          arquivo = pdf.arquivo;
        } catch {
          avisos.push(`não foi possível gravar em ${pasta}`);
        }
      }
    } catch (e) {
      console.error(`PDF do pedido renumerado ${novo}:`, e);
    }
    try {
      fs.mkdirSync(CLONES_DIR, { recursive: true });
      gravarAtomico(path.join(CLONES_DIR, nomeArquivoClone(novo, registro.categoria)), JSON.stringify(clone, null, 2));
    } catch {
      avisos.push(`não foi possível gravar o clone em ${CLONES_DIR}`);
    }
  }
  if (!arquivo) avisos.push('não consegui refazer o PDF: abra o pedido no Revisor e gere de novo');
  // o PDF antigo só sai depois que o novo existe
  else avisos.push(...retirarPdfs(registro));
  avisos.push(...retirarClone(numero, registro.categoria));
  return { numero: novo, arquivo, avisos };
}
