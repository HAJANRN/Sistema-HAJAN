import express from 'express';
import { papel, usuarioDaSessao } from '../usuarios/acesso.js';
import { avisarDadosFaturamento } from './avisoDadosFaturamento.js';
import { avisarFaturados } from './avisoFaturamento.js';
import { listarAnomalias, lerPrazos } from '../anomalias/anomalias.js';
import { avisarNotasSemPedido } from './avisoNotasSemPedido.js';
import { avisarSemOk } from './avisoSemOk.js';
import { gravar } from '../emissor/emissorBanco.js';
import { criarNotificacao, criarNotificacaoUmaVez, listarNotificacoes, marcarLidas, prepararNotificacoes } from './notificacoes.js';
import { listOrders, notasCaixariaSemPedido } from '../base/store.js';
import { usuarioDeId } from '../usuarios/usuarios.js';
import { bancoUsuarios } from '../usuarios/usuariosRoutes.js';

export const router = express.Router();

let banco = null;
/** Banco das notificações; as regras futuras usam isto com `criarNotificacao`. */
export const bancoNotificacoes = () => (banco ??= prepararNotificacoes(gravar()));

export function garantirAvisoTrocaSenha() {
  criarNotificacaoUmaVez(bancoNotificacoes(), 'politica-troca-senha-90-dias-v1', {
    titulo: 'Atualização: troca de senha a cada 90 dias',
    mensagem: 'Por segurança, a troca é obrigatória no primeiro acesso e, depois, a cada 90 dias.',
  });
}

/** Quem lê: a conta da equipe ou o login mestre do escritório. */
const leitorDe = (req) => {
  const id = usuarioDaSessao(req);
  return id === null ? 'admin' : `u-${id}`;
};

const loginDe = (req) => {
  const id = usuarioDaSessao(req);
  return id === null ? null : usuarioDeId(bancoUsuarios(), id);
};

/** O sino é consultado a cada minuto por aparelho; a conferência do faturamento, bem menos. */
const INTERVALO_FATURADOS = 2 * 60_000;
const DIAS_CONFERIDOS = 30;
let ultimaConferencia = 0;
let ultimaConferenciaNotas = 0;
const DIAS_NOTAS_AVISADAS = 15;

function conferirFaturados() {
  if (Date.now() - ultimaConferencia < INTERVALO_FATURADOS) return;
  ultimaConferencia = Date.now();
  try {
    const from = new Date(Date.now() - DIAS_CONFERIDOS * 86_400_000).toISOString().slice(0, 10);
    const db = bancoNotificacoes();
    const pedidos = listOrders({ from });
    avisarFaturados(db, pedidos, (dados) => criarNotificacao(db, dados));
    avisarDadosFaturamento(pedidos, (chave, dados) => criarNotificacaoUmaVez(db, chave, dados));
  } catch (erro) {
    // o sino continua respondendo mesmo se a conferência falhar
    console.error('aviso de faturamento:', erro);
  }
}

let ultimaConferenciaSemOk = 0;

function conferirAnomaliasSemOk() {
  if (Date.now() - ultimaConferenciaSemOk < INTERVALO_FATURADOS) return;
  ultimaConferenciaSemOk = Date.now();
  try {
    const db = bancoNotificacoes();
    avisarSemOk({
      anomalias: listarAnomalias({ etapa: 'aviso' }),
      prazoHoras: lerPrazos().aviso,
      agora: new Date(),
      criarUmaVez: (chave, dados) => criarNotificacaoUmaVez(db, chave, dados),
    });
  } catch (erro) {
    // o sino continua respondendo mesmo se a conferência falhar
    console.error('aviso de anomalias sem ok:', erro);
  }
}

function conferirNotasSemPedido() {
  if (Date.now() - ultimaConferenciaNotas < INTERVALO_FATURADOS) return;
  ultimaConferenciaNotas = Date.now();
  try {
    const db = bancoNotificacoes();
    avisarNotasSemPedido(db, notasCaixariaSemPedido(DIAS_NOTAS_AVISADAS), (dados) => criarNotificacao(db, dados));
  } catch (erro) {
    // o sino continua respondendo mesmo se a conferência falhar
    console.error('aviso de notas sem pedido:', erro);
  }
}

router.get('/', (req, res) => {
  try {
    garantirAvisoTrocaSenha();
    conferirFaturados();
    conferirNotasSemPedido();
    conferirAnomaliasSemOk();
    res.json(listarNotificacoes(bancoNotificacoes(), { papel: papel(req), leitor: leitorDe(req), usuario: loginDe(req) }));
  } catch (erro) {
    console.error('notificações:', erro);
    res.status(500).json({ error: 'não consegui ler as notificações' });
  }
});

router.post('/lidas', (req, res) => {
  const ids = Array.isArray(req.body?.ids) ? req.body.ids.slice(0, 500) : null;
  try {
    marcarLidas(bancoNotificacoes(), leitorDe(req), ids, papel(req), loginDe(req));
    res.json(listarNotificacoes(bancoNotificacoes(), { papel: papel(req), leitor: leitorDe(req), usuario: loginDe(req) }));
  } catch (erro) {
    console.error('notificações:', erro);
    res.status(500).json({ error: 'não consegui marcar como lidas' });
  }
});
