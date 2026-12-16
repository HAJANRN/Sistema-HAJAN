/**
 * PIs da carteira (Administração, TI e Vendas). Nada é gravado: a tela manda o PDF em cada pedido.
 *
 *  - POST /api/pi-carteira                 lista os pedidos do PDF (sem CNPJ)
 *  - POST /api/pi-carteira/pdf?pedido=n    PDF das PIs; sem `pedido`, todas menos as repetidas
 */
import express from 'express';
import { gravar } from './emissorBanco.js';
import { lerPdfPi } from './parsers/pedidosPi.js';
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

const anexo = (res, nome) => {
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `attachment; filename="${nome}"`);
};

export function criarRouterPiCarteira({ ler = lerPdfPi, prazos = prazosDoCadastro } = {}) {
  const router = express.Router();
  router.use((req, res, next) => {
    res.set('Cache-Control', 'no-store');
    next();
  });

  router.post('/', corpoCru, async (req, res) => {
    try {
      res.json(resumoDaCarteira(marcarRepetidos(await ler(req.body))));
    } catch (erro) {
      responderErro(res, erro);
    }
  });

  router.post('/pdf', corpoCru, async (req, res) => {
    try {
      const numeros = [req.query.pedido ?? []].flat().map(String);
      const pdf = await gerarPisDaCarteira(marcarRepetidos(await ler(req.body)), numeros, prazos());
      // o número vem do próprio PDF (só dígitos), então pode ir no nome do arquivo
      anexo(res, numeros.length === 1 && /^\d+$/.test(numeros[0]) ? `PI ${numeros[0]}.pdf` : 'PIs da carteira.pdf');
      res.send(pdf);
    } catch (erro) {
      responderErro(res, erro);
    }
  });

  return router;
}

export const router = criarRouterPiCarteira();
