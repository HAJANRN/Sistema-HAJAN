/**
 * Painel da conferência do faturamento, sob /api/anomalias/conferencia-faturamento (área comum, como os
 * abatimentos). Precisa ser montado ANTES de /api/anomalias.
 */
import express from 'express';
import { gravar } from '../emissor/emissorBanco.js';
import { arquivoDoRelatorio, conferirDeNovo, dispensar, divergenciasPorPedido, painelConferencia, prepararConferencia, receberRelatorio, usarPlacaDoFaturamento } from './conferenciaFaturamento.js';

const TIPO_XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

/**
 * `agir` liga a ação à carga e ao pedido gerado: { atualizarCarga(ordemId, placas), atualizarPedido(numero, montado) }.
 * Sem ele, o botão "Usar a placa do faturamento" responde que não está disponível.
 */
export function criarRouterConferencia({ banco = () => prepararConferencia(gravar()), agir = null } = {}) {
  const router = express.Router();
  const rota = (padrao, fazer) => (req, res) => {
    try {
      return fazer(req, res);
    } catch (erro) {
      if ([400, 404].includes(erro?.status)) return res.status(erro.status).json({ error: erro.message });
      console.error(padrao, erro);
      return res.status(500).json({ error: padrao });
    }
  };
  router.get('/', rota('não consegui carregar a conferência', (req, res) => res.json(painelConferencia(banco()))));
  router.get('/por-pedido', rota('não consegui carregar os avisos', (req, res) => res.json(divergenciasPorPedido(banco()))));
  // envio à mão: vale como um relatório recebido agora (o mesmo arquivo de antes é reconhecido e não repete)
  router.put('/enviar', express.raw({ type: () => true, limit: '8mb' }), rota('não consegui ler o relatório', (req, res) => {
    const nome = String(req.query.nome ?? '').slice(0, 200);
    const resultado = receberRelatorio(banco(), req.body, new Date().toISOString(), nome);
    return res.json({ ...resultado, ...painelConferencia(banco()) });
  }));
  router.post('/conferir', rota('não consegui conferir', (req, res) => res.json({ ...conferirDeNovo(banco()), ...painelConferencia(banco()) })));
  router.post('/:id/resolver', rota('não consegui dispensar', (req, res) => {
    if (!/^[1-9]\d{0,9}$/.test(req.params.id)) return res.status(400).json({ error: 'id inválido' });
    dispensar(banco(), Number(req.params.id));
    return res.json(painelConferencia(banco()));
  }));
  router.post('/:id/usar-placa', async (req, res) => {
    try {
      if (!agir) return res.status(404).json({ error: 'não disponível' });
      if (!/^[1-9]\d{0,9}$/.test(req.params.id)) return res.status(400).json({ error: 'id inválido' });
      const resultado = await usarPlacaDoFaturamento(banco(), Number(req.params.id), agir(req, res));
      return res.json({ ...resultado, ...painelConferencia(banco()) });
    } catch (erro) {
      if ([400, 404].includes(erro?.status)) return res.status(erro.status).json({ error: erro.message });
      console.error('usar a placa do faturamento:', erro);
      return res.status(500).json({ error: 'não consegui atualizar a placa' });
    }
  });
  router.get('/arquivo', rota('não consegui baixar o relatório', (req, res) => {
    const arquivo = arquivoDoRelatorio(banco());
    if (!arquivo) return res.status(404).json({ error: 'ainda não chegou nenhum relatório de faturamento' });
    const ascii = arquivo.nome.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^\x20-\x7e]/g, '_').replace(/["\\%]/g, '_');
    res.set({ 'Content-Type': TIPO_XLSX, 'Content-Disposition': `attachment; filename="${ascii}"`, 'Cache-Control': 'no-store' });
    return res.send(arquivo.xlsx);
  }));
  return router;
}
