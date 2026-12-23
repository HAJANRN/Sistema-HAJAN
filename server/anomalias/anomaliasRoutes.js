/**
 * Rotas das anomalias (ver anomalias.js). Todas passam pelo login do /api.
 *
 * - GET  /api/anomalias            lista (?etapa=&tipo=&q=)
 * - GET  /api/anomalias/prazos     prazos por etapa e dias de alerta do título
 * - PUT  /api/anomalias/prazos     altera prazos
 * - GET  /api/anomalias/ces-lidas    CEs lidas dos e-mails e a anomalia de cada uma
 * - GET  /api/anomalias/proxima-ce   próximo número de CE do ano
 * - GET  /api/anomalias/notas?q=   busca NFs (notas do Drive) por número ou destinatário
 * - GET  /api/anomalias/:id        uma anomalia
 * - POST /api/anomalias            cria
 * - PUT  /api/anomalias/:id        altera campos editáveis
 * - POST /api/anomalias/:id/avancar    passa para a próxima etapa
 * - POST /api/anomalias/:id/cancelar   cancela (exige motivo)
 */
import express from 'express';
import {
  atualizarAnomalia,
  avancarEtapa,
  buscarNotas,
  cancelarAnomalia,
  criarAnomalia,
  listarCesLidas,
  lerPrazos,
  listarAnomalias,
  comItensDaNota, obterAnomalia,
  daEntrega, outrasNfsComACe, proximaNumeroCe, ultimoDestinatario,
  salvarPrazos,
} from './anomalias.js';
import { papel } from '../usuarios/acesso.js';
import { importarCes } from './importarAppSheet.js';
import { backupDoBanco } from '../emissor/emissorImportar.js';
import { gereSistema } from '../usuarios/equipes.js';
import { estadoDaVarredura, iniciarVarredura } from './varreduraDeCes.js';
import { avisoDaAnomalia } from '../notificacoes/avisoAnomalias.js';
import { arquivosDaAnomalia } from './anomaliaDaEntregaApoio.js';
import { getOrder } from '../base/store.js';
import { completarCe } from './ceAutomatica.js';
import { acharArquivo, excluirArquivo, guardarArquivo, listarArquivos } from './anomaliasArquivos.js';
import { ANEXO_MAX_BYTES } from '../config.js';
import { gravar } from '../emissor/emissorBanco.js';
import fs from 'node:fs';
import { criarNotificacao } from '../notificacoes/notificacoes.js';
import { bancoNotificacoes } from '../notificacoes/notificacoesRoutes.js';

export const router = express.Router();

const id = (valor) => {
  const numero = Number(valor);
  if (!Number.isInteger(numero) || numero <= 0) throw Object.assign(new Error('id inválido'), { status: 400 });
  return numero;
};

const falhar = (res, erro, contexto) => {
  if (erro.status) return res.status(erro.status).json({ error: erro.message });
  console.error(`anomalias (${contexto}):`, erro);
  return res.status(500).json({ error: 'não consegui concluir a operação com a anomalia' });
};

/** O aviso nunca derruba a operação: a anomalia já foi gravada. */
const avisar = (anomalia, etapa) => {
  try {
    const aviso = avisoDaAnomalia(anomalia, etapa);
    if (aviso) criarNotificacao(bancoNotificacoes(), aviso);
  } catch (erro) {
    console.error('aviso de anomalia:', erro);
  }
  return anomalia;
};

const responder = (contexto, fn) => (req, res) => {
  try {
    res.json(fn(req));
  } catch (erro) {
    falhar(res, erro, contexto);
  }
};

router.get('/', responder('listar', (req) => listarAnomalias(req.query ?? {})));
let varredor = null;
/** Liga a varredura das CEs ao leitor do Gmail (chamado ao iniciar o servidor). */
export const definirVarredor = (executar) => {
  varredor = executar;
};
const soGestao = (req) => {
  if (!gereSistema(papel(req))) throw Object.assign(new Error('somente Administração e TI'), { status: 403 });
};
router.get('/varredura-ces', responder('varredura', (req) => (soGestao(req), estadoDaVarredura())));
router.post('/varredura-ces', (req, res) => {
  try {
    soGestao(req);
    if (!varredor) throw Object.assign(new Error('leitor do Gmail desligado'), { status: 409 });
    iniciarVarredura(varredor, 60);
    res.status(202).json(estadoDaVarredura());
  } catch (erro) {
    falhar(res, erro, 'varredura');
  }
});
/** CEs lidas do AppSheet (JSON no corpo); sem ?gravar=1 só mostra o que seria feito. */
router.post('/importar-appsheet', express.raw({ type: () => true, limit: '5mb' }), responder('importar', (req) => {
  soGestao(req);
  let arquivo = null;
  try {
    arquivo = JSON.parse(req.body.toString('utf8'));
  } catch {
    // importarCes recusa com 400
  }
  const gravarDeFato = req.query?.gravar === '1';
  if (gravarDeFato) {
    importarCes(arquivo, { gravarDeFato: false }, gravar()); // arquivo ruim não gasta a cópia do banco
    backupDoBanco(gravar());
  }
  return importarCes(arquivo, { gravarDeFato }, gravar());
}));
router.get('/prazos', responder('prazos', () => lerPrazos()));
router.put('/prazos', responder('salvar prazos', (req) => salvarPrazos(req.body ?? {})));
router.get('/ces-lidas', responder('CEs lidas', () => listarCesLidas()));
router.get('/proxima-ce', responder('próxima CE', () => ({ ce: proximaNumeroCe(), destinatario: ultimoDestinatario() })));
router.get('/da-entrega', responder('da entrega', (req) => daEntrega(req.query?.pedido, req.query?.seq)));
router.get('/notas', responder('notas', (req) => buscarNotas(req.query?.q)));
/** O que vai para a ficha: campos vazios completados pela NF e pelo pedido. */
const paraFicha = (anomalia) => completarCe(comItensDaNota(anomalia), gravar());
router.get('/:id/arquivos', responder('arquivos', (req) => {
  const anomalia = obterAnomalia(id(req.params.id));
  return { ...arquivosDaAnomalia(anomalia, getOrder), proprios: listarArquivos(anomalia.id, gravar()) };
}));
router.post('/:id/arquivos', express.raw({ type: () => true, limit: ANEXO_MAX_BYTES }), responder('anexar', (req) => {
  const { id: anomaliaId } = obterAnomalia(id(req.params.id));
  return guardarArquivo(anomaliaId, req.query?.name, Buffer.isBuffer(req.body) ? req.body : null, gravar());
}));
router.get('/:id/arquivos/:arquivo', (req, res) => {
  try {
    const item = acharArquivo(id(req.params.id), req.params.arquivo, gravar());
    const abre = /^(image\/|application\/pdf)/.test(item.mime) ? 'inline' : 'attachment';
    res.set('Content-Type', item.mime);
    res.set('X-Content-Type-Options', 'nosniff');
    res.set('Content-Disposition', `${abre}; filename*=UTF-8''${encodeURIComponent(item.name)}`);
    const leitura = fs.createReadStream(item.caminho).on('error', (erro) => falhar(res, erro, 'abrir arquivo'));
    res.on('close', () => leitura.destroy());
    leitura.pipe(res);
  } catch (erro) {
    falhar(res, erro, 'abrir arquivo');
  }
});
router.delete('/:id/arquivos/:arquivo', responder('excluir arquivo', (req) => {
  excluirArquivo(id(req.params.id), req.params.arquivo, gravar());
  return { removido: true };
}));
router.get('/:id', responder('abrir', (req) => paraFicha(obterAnomalia(id(req.params.id)))));
router.post('/', responder('criar', (req) => paraFicha(avisar(criarAnomalia(req.body ?? {}), 'aviso'))));
router.put('/:id', responder('alterar', (req) => {
  const salva = atualizarAnomalia(id(req.params.id), req.body ?? {});
  return { ...paraFicha(salva), ceRepetida: outrasNfsComACe(salva.ce, salva.id) };
}));
router.post('/:id/avancar', responder('avançar', (req) => paraFicha(avisar(avancarEtapa(id(req.params.id))))));
router.post('/:id/cancelar', responder('cancelar', (req) => paraFicha(cancelarAnomalia(id(req.params.id), req.body?.motivo))));
