/**
 * Rotas das vendas de grandes contas (ver vendasJbs.js). Todas passam pelo login do /api.
 *
 * - GET    /api/vendas-jbs                lista
 * - GET    /api/vendas-jbs/:id            uma venda completa
 * - POST   /api/vendas-jbs                cria
 * - PUT    /api/vendas-jbs/:id            altera
 * - DELETE /api/vendas-jbs/:id            apaga
 * - GET    /api/vendas-jbs/:id/planilha   baixa o .xlsx no modelo "Pedidos - Grandes Contas"
 * - GET    /api/vendas-jbs/:id/pi         baixa o PI (Pedido Comercial): uma página por cliente
 */
import express from 'express';
import { gerarPlanilha, nomeDoArquivo } from './planilhaGrandesContas.js';
import { apagarVenda, listarVendas, obterVenda, salvarVenda } from './vendasJbs.js';
import { gravar } from '../emissor/emissorBanco.js';
import { baseDoEmissor, gerarPisPdf, montarPis } from './piVendas.js';

export const router = express.Router();

const id = (valor) => {
  const numero = Number(valor);
  if (!Number.isInteger(numero) || numero <= 0) throw Object.assign(new Error('id inválido'), { status: 400 });
  return numero;
};

const falhar = (res, erro, contexto) => {
  if (erro.status) return res.status(erro.status).json({ error: erro.message });
  console.error(`vendas JBS (${contexto}):`, erro);
  return res.status(500).json({ error: 'não consegui concluir a operação com a venda' });
};

const responder = (contexto, fn) => (req, res) => {
  try {
    res.json(fn(req));
  } catch (erro) {
    falhar(res, erro, contexto);
  }
};

router.get('/', responder('listar', () => listarVendas()));
router.get('/:id', responder('abrir', (req) => obterVenda(id(req.params.id))));
router.post('/', responder('criar', (req) => salvarVenda(req.body ?? {})));
router.put('/:id', responder('alterar', (req) => salvarVenda(req.body ?? {}, id(req.params.id))));
router.delete('/:id', responder('apagar', (req) => ({ ok: apagarVenda(id(req.params.id)) })));

router.get('/:id/planilha', (req, res) => {
  try {
    const venda = obterVenda(id(req.params.id));
    const arquivo = gerarPlanilha(venda);
    const nome = nomeDoArquivo(venda);
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="${nome.replace(/[^\x20-\x7e]/g, '_')}"; filename*=UTF-8''${encodeURIComponent(nome)}`);
    res.send(arquivo);
  } catch (erro) {
    falhar(res, erro, 'planilha');
  }
});

router.get('/:id/pi', async (req, res) => {
  try {
    const venda = obterVenda(id(req.params.id));
    const pis = montarPis(venda, baseDoEmissor(gravar()));
    if (!pis.length) return res.status(400).json({ error: 'a venda não tem quantidade para nenhum cliente' });
    const pdf = await gerarPisPdf(pis);
    const nome = `PI ${venda.empresa} ${venda.embarque}.pdf`;
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${nome.replace(/[^\x20-\x7e]/g, '_')}"; filename*=UTF-8''${encodeURIComponent(nome)}`);
    res.send(pdf);
  } catch (erro) {
    falhar(res, erro, 'pi');
  }
});
