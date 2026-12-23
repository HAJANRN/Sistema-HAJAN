/** Painel "Trocas de carro" da guia Caixaria: lista o que mudou e confere de novo sob pedido. */
import express from 'express';
import { trocasRecentes } from './trocasDeCarro.js';

/** @param conferir () => Promise<resultados[]> lê instruções e notas e aplica o que mudou. */
export function criarRouterTrocas({ banco, conferir }) {
  const router = express.Router();
  router.get('/trocas', (req, res) => {
    try {
      res.json({ trocas: trocasRecentes(banco()) });
    } catch (erro) {
      console.error('listar trocas de carro:', erro);
      res.status(500).json({ error: 'não consegui carregar as trocas de carro' });
    }
  });
  router.post('/trocas/conferir', async (req, res) => {
    try {
      const resultados = await conferir();
      res.json({ conferidas: resultados.length, trocas: trocasRecentes(banco()) });
    } catch (erro) {
      console.error('conferir trocas de carro:', erro);
      res.status(500).json({ error: 'não consegui conferir as trocas de carro' });
    }
  });
  return router;
}
