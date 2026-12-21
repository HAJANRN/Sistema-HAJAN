/**
 * Entradas por e-mail, sob /api/gestao/entradas-email (só Administração e TI, como todo /api/gestao):
 * o que chegou de cada tipo de arquivo, a última tentativa e o erro, e "Verificar agora".
 */
import express from 'express';
import { NOMES_DOS_TIPOS } from './anexosGmail.js';
import { REGRAS } from './anexosRegras.js';
import { estadoDasEntradas } from './entradasEmail.js';

export function criarRouterEntradasEmail({ banco, buscador, regras = REGRAS }) {
  const router = express.Router();
  const corpo = () => ({
    ...buscador.estado(),
    tipos: estadoDasEntradas(banco(), regras).map((linha) => ({ ...linha, nome: NOMES_DOS_TIPOS[linha.tipo] ?? linha.tipo })),
  });

  router.get('/', (_req, res) => {
    res.set('Cache-Control', 'no-store');
    res.json(corpo());
  });

  router.post('/verificar', async (_req, res) => {
    try {
      await buscador.rodarUmaVez();
      res.set('Cache-Control', 'no-store');
      res.json(corpo());
    } catch (erro) {
      console.error('verificar anexos do e-mail:', erro.message);
      res.status(500).json({ error: 'não consegui verificar o e-mail agora' });
    }
  });
  return router;
}
