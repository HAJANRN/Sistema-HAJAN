import express from 'express';
import { papel, usuarioDaSessao } from './acesso.js';
import { avisarFaturados } from './avisoFaturamento.js';
import { gravar } from './emissorBanco.js';
import { criarNotificacao, criarNotificacaoUmaVez, listarNotificacoes, marcarLidas, prepararNotificacoes } from './notificacoes.js';
import { listOrders } from './store.js';

export const router = express.Router();

let banco = null;
/** Banco das notificações; as regras futuras usam isto com `criarNotificacao`. */
export const bancoNotificacoes = () => (banco ??= prepararNotificacoes(gravar()));

export function garantirAvisoTrocaSenha() {
  criarNotificacaoUmaVez(bancoNotificacoes(), 'politica-troca-senha-30-dias-v1', {
    titulo: 'Troca de senha obrigatória',
    mensagem: 'Por segurança, todos devem trocar a senha. A troca é obrigatória no primeiro acesso e, depois, a cada 30 dias.',
  });
}

/** Quem lê: a conta da equipe ou o login mestre do escritório. */
const leitorDe = (req) => {
  const id = usuarioDaSessao(req);
  return id === null ? 'admin' : `u-${id}`;
};

/** O sino é consultado a cada minuto por aparelho; a conferência do faturamento, bem menos. */
const INTERVALO_FATURADOS = 2 * 60_000;
const DIAS_CONFERIDOS = 30;
let ultimaConferencia = 0;

function conferirFaturados() {
  if (Date.now() - ultimaConferencia < INTERVALO_FATURADOS) return;
  ultimaConferencia = Date.now();
  try {
    const from = new Date(Date.now() - DIAS_CONFERIDOS * 86_400_000).toISOString().slice(0, 10);
    const db = bancoNotificacoes();
    avisarFaturados(db, listOrders({ from }), (dados) => criarNotificacao(db, dados));
  } catch (erro) {
    // o sino continua respondendo mesmo se a conferência falhar
    console.error('aviso de faturamento:', erro);
  }
}

router.get('/', (req, res) => {
  try {
    garantirAvisoTrocaSenha();
    conferirFaturados();
    res.json(listarNotificacoes(bancoNotificacoes(), { papel: papel(req), leitor: leitorDe(req) }));
  } catch (erro) {
    console.error('notificações:', erro);
    res.status(500).json({ error: 'não consegui ler as notificações' });
  }
});

router.post('/lidas', (req, res) => {
  const ids = Array.isArray(req.body?.ids) ? req.body.ids.slice(0, 500) : null;
  try {
    marcarLidas(bancoNotificacoes(), leitorDe(req), ids, papel(req));
    res.json(listarNotificacoes(bancoNotificacoes(), { papel: papel(req), leitor: leitorDe(req) }));
  } catch (erro) {
    console.error('notificações:', erro);
    res.status(500).json({ error: 'não consegui marcar como lidas' });
  }
});
