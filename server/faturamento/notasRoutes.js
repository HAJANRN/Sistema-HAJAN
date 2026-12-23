/**
 * Rotas das notas fiscais do Google Drive (ver driveNotas.js). Todas passam pelo login do /api.
 *
 * - GET  /api/notas/situacao        configurado? última leitura, total de notas, erro
 * - POST /api/notas/sincronizar     procura notas novas agora
 * - GET  /api/notas?nf=107096-1,...&inst=362688   notas que casam com o pedido
 * - GET  /api/notas/cargas?de=&ate=&q=  histórico de cargas montado das notas
 * - GET  /api/notas/transporte?inst=362688,...  placas, transportadoras e motoristas por Inst. Filial
 * - PUT  /api/notas/vinculo  { casamento, numero }  liga a nota (ex.: revenda) ao pedido
 * - GET  /api/notas/vinculos  vínculos feitos à mão
 * - DELETE /api/notas/vinculo/:casamento  desfaz o vínculo
 * - GET  /api/notas/pdfs            { "107096-1": chave } das notas que têm DANFE
 * - GET  /api/notas/:chave/titulos  valores e vencimentos das duplicatas do XML
 * - GET  /api/notas/:chave/pdf|xml  abre o DANFE/XML (o servidor baixa do Drive e repassa)
 */
import { criarCardDasNotas } from './cardDasNotas.js';
import express from 'express';
import {
  arquivoDaNota,
  clienteDrive,
  historicoCargas,
  transportePorInstFilial,
  notasDoPedido,
  pdfsPorCasamento,
  situacaoNotasDrive,
  sincronizarAgora,
} from './driveNotas.js';
import { papel } from '../usuarios/acesso.js';
import { gereSistema } from '../usuarios/equipes.js';
import {
  clientesCortadosDasNotas,
  cortarClienteDasNotas,
  desvincularNota,
  listarVinculosManuais,
  notasCaixariaSemPedido,
  notasDriveSemPedido,
  reativarClienteDasNotas,
  vincularNota,
} from '../base/store.js';
import { chaveValida, lerXmlNota } from '../parsers/notaFiscal.js';

export const router = express.Router();

const lista = (valor) =>
  String(valor ?? '')
    .split(',')
    .map((parte) => parte.trim())
    .filter(Boolean);

router.get('/situacao', (req, res) => {
  res.json(situacaoNotasDrive());
});

router.post('/sincronizar', async (req, res) => {
  try {
    const resumo = await sincronizarAgora();
    res.json({ ok: true, emAndamento: resumo === null, resumo, situacao: situacaoNotasDrive() });
  } catch (erro) {
    res.status(erro.status === 400 ? 400 : 502).json({ error: erro.message });
  }
});

router.get('/', (req, res) => {
  if (!situacaoNotasDrive().configurado) return res.json({ configurado: false, notas: [] });
  try {
    const casamentos = lista(req.query.nf).filter((nf) => /^\d{1,9}(-\d{1,3})?$/.test(nf));
    const instFiliais = lista(req.query.inst);
    res.json({ configurado: true, notas: notasDoPedido({ casamentos, instFiliais }) });
  } catch (erro) {
    console.error('notas do pedido:', erro);
    res.status(500).json({ error: 'não consegui ler as notas do Drive' });
  }
});

router.get('/cargas', (req, res) => {
  try {
    res.json(historicoCargas({ de: req.query.de, ate: req.query.ate, q: String(req.query.q ?? '').slice(0, 60) }));
  } catch (erro) {
    if (erro.status === 400) return res.status(400).json({ error: erro.message });
    console.error('histórico de cargas:', erro);
    res.status(500).json({ error: 'não consegui montar o histórico de cargas' });
  }
});

router.get('/transporte', (req, res) => {
  try {
    res.json(transportePorInstFilial(lista(req.query.inst)));
  } catch (erro) {
    console.error('transporte das cargas:', erro);
    res.status(500).json({ error: 'não consegui ler o transporte das notas' });
  }
});

router.get('/sem-pedido/caixaria', (req, res) => {
  if (!gereSistema(papel(req))) return res.status(403).json({ error: 'somente Administração e TI' });
  try {
    return res.json(notasCaixariaSemPedido());
  } catch (erro) {
    console.error('notas sem pedido (caixaria):', erro);
    return res.status(500).json({ error: 'não consegui listar as notas sem pedido' });
  }
});

router.post('/sem-pedido/card', (req, res) => {
  if (!gereSistema(papel(req))) return res.status(403).json({ error: 'somente Administração e TI' });
  try {
    const carga = notasCaixariaSemPedido().find((c) => String(c.instrucao) === String(req.body?.instrucao ?? ''));
    if (!carga) return res.status(404).json({ error: 'essa instrução não está mais em Notas sem pedido' });
    return res.json(criarCardDasNotas(carga));
  } catch (erro) {
    if (erro.status) return res.status(erro.status).json({ error: erro.message });
    console.error('criar card das notas:', erro);
    return res.status(500).json({ error: 'não consegui criar o card' });
  }
});

router.get('/sem-pedido/clientes-ignorados', (req, res) => {
  if (!gereSistema(papel(req))) return res.status(403).json({ error: 'somente Administração e TI' });
  try {
    return res.json(clientesCortadosDasNotas());
  } catch (erro) {
    console.error('clientes ignorados:', erro);
    return res.status(500).json({ error: 'não consegui listar os clientes ignorados' });
  }
});

router.post('/sem-pedido/clientes-ignorados', (req, res) => {
  if (!gereSistema(papel(req))) return res.status(403).json({ error: 'somente Administração e TI' });
  const nome = String(req.body?.nome ?? '').trim().slice(0, 120);
  if (!nome) return res.status(400).json({ error: 'informe o cliente' });
  try {
    cortarClienteDasNotas(nome);
    return res.json(clientesCortadosDasNotas());
  } catch (erro) {
    console.error('ignorar cliente:', erro);
    return res.status(500).json({ error: 'não consegui ignorar o cliente' });
  }
});

router.delete('/sem-pedido/clientes-ignorados', (req, res) => {
  if (!gereSistema(papel(req))) return res.status(403).json({ error: 'somente Administração e TI' });
  const nome = String(req.body?.nome ?? req.query?.nome ?? '').trim().slice(0, 120);
  if (!nome) return res.status(400).json({ error: 'informe o cliente' });
  try {
    reativarClienteDasNotas(nome);
    return res.json(clientesCortadosDasNotas());
  } catch (erro) {
    console.error('reativar cliente:', erro);
    return res.status(500).json({ error: 'não consegui reativar o cliente' });
  }
});

router.get('/sem-pedido', (req, res) => {
  try {
    res.json(notasDriveSemPedido(req.query.dias));
  } catch (erro) {
    console.error('notas sem pedido:', erro);
    res.status(500).json({ error: 'não consegui listar as notas sem pedido' });
  }
});

const CASAMENTO = /^\d{1,9}(-\d{1,3})?$/;

router.put('/vinculo', (req, res) => {
  const casamentos = Array.isArray(req.body?.casamentos) ? req.body.casamentos.slice(0, 50) : [];
  if (!casamentos.length || !casamentos.every((c) => CASAMENTO.test(String(c)))) {
    return res.status(400).json({ error: 'notas inválidas' });
  }
  try {
    for (const casamento of casamentos) vincularNota(casamento, req.body?.numero);
    res.json({ ok: true });
  } catch (erro) {
    if (erro.status) return res.status(erro.status).json({ error: erro.message });
    console.error('vincular nota:', erro);
    res.status(500).json({ error: 'não consegui vincular a nota' });
  }
});

router.get('/vinculos', (req, res) => {
  try {
    res.json(listarVinculosManuais());
  } catch (erro) {
    console.error('vínculos de notas:', erro);
    res.status(500).json({ error: 'não consegui listar os vínculos' });
  }
});

router.delete('/vinculo/:casamento', (req, res) => {
  if (!CASAMENTO.test(req.params.casamento)) return res.status(400).json({ error: 'nota inválida' });
  desvincularNota(req.params.casamento);
  res.json({ ok: true });
});

router.get('/pdfs', (req, res) => {
  if (!situacaoNotasDrive().configurado) return res.json({ configurado: false, pdfs: {} });
  try {
    res.json({ configurado: true, pdfs: pdfsPorCasamento() });
  } catch (erro) {
    console.error('pdfs das notas:', erro);
    res.status(500).json({ error: 'não consegui ler as notas do Drive' });
  }
});

router.get('/:chave/titulos', async (req, res) => {
  const { chave } = req.params;
  if (!chaveValida(chave)) return res.status(400).json({ error: 'nota inválida' });
  const cliente = clienteDrive();
  if (!cliente) return res.status(400).json({ error: 'notas do Drive não configuradas neste servidor' });
  const arquivo = arquivoDaNota(chave, 'xml');
  if (!arquivo) return res.status(404).json({ error: 'não há XML desta nota no Drive' });
  try {
    const nota = lerXmlNota(await cliente.baixar(arquivo.id));
    if (!nota.ok || nota.tipo !== 'nfe') {
      return res.status(422).json({ error: 'não consegui ler os dados dos títulos desta nota' });
    }
    return res.json({
      chave: nota.chave,
      numero: nota.numero,
      valor: nota.valor,
      duplicatas: nota.duplicatas,
    });
  } catch (erro) {
    console.error('ler títulos da nota:', erro.message);
    return res.status(502).json({ error: 'não consegui buscar os dados dos títulos no Drive' });
  }
});

router.get('/:chave/:formato', async (req, res) => {
  const { chave, formato } = req.params;
  if (!chaveValida(chave) || !['pdf', 'xml'].includes(formato)) {
    return res.status(400).json({ error: 'nota ou formato inválido' });
  }
  const cliente = clienteDrive();
  if (!cliente) return res.status(400).json({ error: 'notas do Drive não configuradas neste servidor' });
  const arquivo = arquivoDaNota(chave, formato);
  if (!arquivo) return res.status(404).json({ error: `não há ${formato.toUpperCase()} desta nota no Drive` });
  try {
    const bytes = await cliente.baixar(arquivo.id);
    const nome = formato === 'pdf' ? `DANFE ${arquivo.numero}.pdf` : `NF ${arquivo.numero}.xml`;
    res.set('Content-Type', formato === 'pdf' ? 'application/pdf' : 'application/xml; charset=utf-8');
    res.set('Content-Disposition', `${formato === 'pdf' ? 'inline' : 'attachment'}; filename="${nome}"`);
    res.send(bytes);
  } catch (erro) {
    console.error('abrir nota do Drive:', erro.message);
    res.status(502).json({ error: 'não consegui baixar a nota do Drive agora' });
  }
});
