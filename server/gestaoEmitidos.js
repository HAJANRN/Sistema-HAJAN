/**
 * Pedidos emitidos pelo sistema (Histórico de pedidos): substituir, renumerar e excluir. Nada é
 * apagado do disco — PDF e clone que saem de circulação vão para a subpasta _excluidos.
 */
import fs from 'node:fs';
import path from 'node:path';
import { normalizarClone } from './cloneAntigo.js';
import { CLONES_DIR, PDF_DIRS, PDF_LOCAL_DIR } from './config.js';
import { gravar } from './emissorBanco.js';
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

function cloneDe(db, numero) {
  const linha = db.prepare('SELECT payload FROM emissor_pedidos_clonagem WHERE numero = ?').get(numero);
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

/** O que já está gravado com esse número, ou null. `fimDoNome` identifica os PDFs dele. */
export function emitidoDe(db, numero) {
  const semana = semanaDe(db, numero);
  const temClone = Boolean(db.prepare('SELECT 1 FROM emissor_pedidos_clonagem WHERE numero = ?').get(numero));
  if (!semana.length && !temClone) return null;
  const clone = cloneDe(db, numero);
  const sigla = semana[0]?.sigla ?? (clone ? siglaDaUnidade(clone.unidade) : null);
  const embarque = semana[0]?.data_embarque ?? brParaIso(clone?.data_embarque);
  return { numero, clone, fimDoNome: fimDoNomeDoPdf(numero, sigla, embarque) };
}

/** "nº 7300 (Embarque MRB 27.11.26).pdf": o que separa os PDFs de um número repetido. */
export function fimDoNomeDoPdf(numero, sigla, embarque) {
  if (!sigla || !embarque) return null;
  const nome = nomeArquivoPdf({ numero, categorias: 'X', sigla, dataEmbarque: embarque });
  return nome.slice(nome.indexOf('nº '));
}

/**
 * O pedido da linha clicada no histórico (mesmo número já foi usado por outra unidade ou data):
 * `clone` só vem se for desta linha; `categoria` só quando a linha é de um tipo só.
 */
export function emitidoDaLinha(db, numero, sigla, embarque) {
  const linhas = semanaDe(db, numero);
  const clone = cloneDe(db, numero);
  const alvoSigla = sigla || linhas[0]?.sigla || (clone ? siglaDaUnidade(clone.unidade) : null);
  const alvoData = embarque || linhas[0]?.data_embarque || brParaIso(clone?.data_embarque);
  const doClone = clone && siglaDaUnidade(clone.unidade) === alvoSigla && brParaIso(clone.data_embarque) === alvoData;
  const categorias = new Set(linhas.filter((l) => l.sigla === alvoSigla && l.data_embarque === alvoData).map((l) => l.categoria));
  return {
    numero,
    fimDoNome: fimDoNomeDoPdf(numero, alvoSigla, alvoData),
    clone: doClone ? clone : null,
    categoria: categorias.size === 1 ? [...categorias][0] : null,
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

function retirarClone(numero) {
  const arquivo = path.join(CLONES_DIR, `${numero}.json`);
  try {
    if (fs.existsSync(arquivo)) moverParaExcluidos(arquivo);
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

export function excluirEmitido(entrada, db = gravar()) {
  const numero = numeroValido(entrada);
  const registro = emitidoDe(db, numero);
  if (!registro) throw erro(`pedido ${numero} não encontrado no histórico`, 404);
  backupDoBanco(db);
  transacao(db, () => {
    db.prepare('DELETE FROM emissor_pedidos_semana WHERE numero = ?').run(numero);
    db.prepare('DELETE FROM emissor_pedidos_clonagem WHERE numero = ?').run(numero);
  });
  removerCargasDoPedido(db, numero);
  return { numero, avisos: [...retirarPdfs(registro), ...retirarClone(numero)] };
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
      categoria: String(p.categoria ?? '').trim() || categoria || String(catalogo.get(String(p.codigo)) ?? '').trim() || 'PÇS',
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

export async function renumerarEmitido(entrada, entradaNova, db = gravar()) {
  const numero = numeroValido(entrada);
  const novo = numeroValido(entradaNova);
  if (novo === numero) throw erro('o pedido já tem esse número');
  const registro = emitidoDe(db, numero);
  if (!registro) throw erro(`pedido ${numero} não encontrado no histórico`, 404);
  if (emitidoDe(db, novo)) throw erro(`já existe o pedido ${novo}`, 409);
  const clone = registro.clone ? { ...registro.clone, numero: novo } : null;
  backupDoBanco(db);
  transacao(db, () => {
    db.prepare('UPDATE emissor_pedidos_semana SET numero = ? WHERE numero = ?').run(novo, numero);
    db.prepare('UPDATE emissor_pedidos_clonagem SET numero = ? WHERE numero = ?').run(novo, numero);
    if (clone) db.prepare('UPDATE emissor_pedidos_clonagem SET payload = ? WHERE numero = ?').run(JSON.stringify(clone), novo);
  });

  renumerarCargasDoPedido(db, numero, novo);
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
      gravarAtomico(path.join(CLONES_DIR, `${novo}.json`), JSON.stringify(clone, null, 2));
    } catch {
      avisos.push(`não foi possível gravar o clone em ${CLONES_DIR}`);
    }
  }
  if (!arquivo) avisos.push('não consegui refazer o PDF: abra o pedido no Revisor e gere de novo');
  // o PDF antigo só sai depois que o novo existe
  else avisos.push(...retirarPdfs(registro));
  avisos.push(...retirarClone(numero));
  return { numero: novo, arquivo, avisos };
}
