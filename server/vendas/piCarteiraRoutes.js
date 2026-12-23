/**
 * PIs da carteira (Administração, TI e Vendas). O PDF de pedidos enviado fica guardado (as últimas
 * 10 versões), então quem abre a tela depois baixa as PIs sem precisar mandar o arquivo de novo.
 *
 *  - POST /api/pi-carteira                 guarda o PDF e lista os pedidos (sem CNPJ)
 *  - POST /api/pi-carteira/pdf?pedido=n    PDF das PIs de um PDF mandado na hora (sem guardar)
 *  - GET  /api/pi-carteira/arquivos        PDFs guardados, do mais novo para o mais antigo
 *  - GET  /api/pi-carteira/arquivos/:id    lista os pedidos de um PDF guardado
 *  - GET  /api/pi-carteira/arquivos/:id/pdf?pedido=n   PDF das PIs; sem `pedido`, todas menos as repetidas
 */
import { createHash } from 'node:crypto';
import express from 'express';
import { gravar } from '../emissor/emissorBanco.js';
import { lerPdfPi } from '../parsers/pedidosPi.js';
import { gerarPisDaCarteira, marcarRepetidos, resumoDaCarteira } from './piCarteira.js';
import { baseDoEmissor } from './piVendas.js';

// O mesmo limite do PDF das cargas.
const MAX_PDF = 20 * 1024 * 1024;
const corpoCru = express.raw({ type: () => true, limit: MAX_PDF });

/** Prazo do cadastro, para o pedido que vem sem vencimento (pedido mãe). */
const prazosDoCadastro = () => new Map([...baseDoEmissor(gravar()).clientes].map(([codigo, c]) => [codigo, c.prazo]));

const responderErro = (res, erro) => {
  if (erro.status) return res.status(erro.status).json({ error: erro.message });
  console.error('PIs da carteira:', erro);
  return res.status(500).json({ error: 'não consegui gerar as PIs' });
};

const GUARDADOS = 10;

function prepararArquivos(db) {
  db.exec(`CREATE TABLE IF NOT EXISTS pi_carteira_arquivos (
    id INTEGER PRIMARY KEY AUTOINCREMENT, hash TEXT NOT NULL UNIQUE, nome TEXT NOT NULL,
    enviado_em TEXT NOT NULL, pedidos INTEGER NOT NULL, pis INTEGER NOT NULL, pdf BLOB NOT NULL)`);
}

const nomeSeguro = (cabecalho) => {
  let nome = '';
  try {
    nome = decodeURIComponent(String(cabecalho ?? ''));
  } catch {
    nome = '';
  }
  return nome.replace(/[\u0000-\u001f\\/]/g, ' ').trim().slice(0, 120) || 'PEDIDOS HAJAN.pdf';
};

const dadosDoArquivo = (l) => ({ id: l.id, nome: l.nome, enviadoEm: l.enviado_em, pedidos: l.pedidos, pis: l.pis });

/** Guarda o PDF (o mesmo conteúdo não duplica: só renova a data) e apaga os mais antigos. */
function guardarArquivo(db, corpo, nome, resumo, agora) {
  const hash = createHash('sha256').update(corpo).digest('hex');
  const existente = db.prepare('SELECT id FROM pi_carteira_arquivos WHERE hash = ?').get(hash);
  if (existente) {
    db.prepare('UPDATE pi_carteira_arquivos SET enviado_em = ?, nome = ? WHERE id = ?').run(agora, nome, existente.id);
  } else {
    db.prepare('INSERT INTO pi_carteira_arquivos (hash, nome, enviado_em, pedidos, pis, pdf) VALUES (?, ?, ?, ?, ?, ?)').run(
      hash, nome, agora, resumo.total, resumo.pis, corpo,
    );
  }
  db.prepare(
    `DELETE FROM pi_carteira_arquivos WHERE id NOT IN (SELECT id FROM pi_carteira_arquivos ORDER BY enviado_em DESC, id DESC LIMIT ?)`,
  ).run(GUARDADOS);
  return dadosDoArquivo(db.prepare('SELECT * FROM pi_carteira_arquivos WHERE hash = ?').get(hash));
}

const anexo = (res, nome) => {
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `attachment; filename="${nome}"`);
};

export function criarRouterPiCarteira({ ler = lerPdfPi, prazos = prazosDoCadastro, banco = gravar, agora = () => new Date().toISOString() } = {}) {
  const router = express.Router();
  const arquivoDe = (id) => {
    const db = banco();
    prepararArquivos(db);
    return /^\d+$/.test(String(id)) ? db.prepare('SELECT * FROM pi_carteira_arquivos WHERE id = ?').get(Number(id)) : undefined;
  };
  const pdfDasPis = async (res, pdfOrigem, numeros) => {
    const pdf = await gerarPisDaCarteira(marcarRepetidos(await ler(pdfOrigem)), numeros, prazos());
    // o número vem do próprio PDF (só dígitos), então pode ir no nome do arquivo
    anexo(res, numeros.length === 1 && /^\d+$/.test(numeros[0]) ? `PI ${numeros[0]}.pdf` : 'PIs da carteira.pdf');
    res.send(pdf);
  };
  router.use((req, res, next) => {
    res.set('Cache-Control', 'no-store');
    next();
  });

  router.post('/', corpoCru, async (req, res) => {
    try {
      const resumo = resumoDaCarteira(marcarRepetidos(await ler(req.body)));
      // só guarda um PDF que foi lido como pedidos HAJAN
      const db = banco();
      prepararArquivos(db);
      const arquivo = guardarArquivo(db, Buffer.from(req.body), nomeSeguro(req.get('x-nome-arquivo')), resumo, agora());
      res.json({ ...resumo, arquivo });
    } catch (erro) {
      responderErro(res, erro);
    }
  });

  router.get('/arquivos', (req, res) => {
    try {
      const db = banco();
      prepararArquivos(db);
      res.json(
        db
          .prepare('SELECT id, nome, enviado_em, pedidos, pis FROM pi_carteira_arquivos ORDER BY enviado_em DESC, id DESC')
          .all()
          .map(dadosDoArquivo),
      );
    } catch (erro) {
      responderErro(res, erro);
    }
  });

  router.get('/arquivos/:id', async (req, res) => {
    try {
      const guardado = arquivoDe(req.params.id);
      if (!guardado) return res.status(404).json({ error: 'esse PDF não está mais guardado' });
      return res.json({ ...resumoDaCarteira(marcarRepetidos(await ler(Buffer.from(guardado.pdf)))), arquivo: dadosDoArquivo(guardado) });
    } catch (erro) {
      return responderErro(res, erro);
    }
  });

  router.get('/arquivos/:id/pdf', async (req, res) => {
    try {
      const guardado = arquivoDe(req.params.id);
      if (!guardado) return res.status(404).json({ error: 'esse PDF não está mais guardado' });
      const numeros = [req.query.pedido ?? []].flat().map(String);
      return await pdfDasPis(res, Buffer.from(guardado.pdf), numeros);
    } catch (erro) {
      return responderErro(res, erro);
    }
  });

  router.post('/pdf', corpoCru, async (req, res) => {
    try {
      await pdfDasPis(res, req.body, [req.query.pedido ?? []].flat().map(String));
    } catch (erro) {
      responderErro(res, erro);
    }
  });

  return router;
}

export const router = criarRouterPiCarteira();
