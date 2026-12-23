import { randomBytes } from 'node:crypto';
import { ADMIN_HORAS, SESSAO_OCIOSA_HORAS } from '../config.js';

/**
 * Sessões de login local guardadas no banco, para poderem ser revogadas e expirar por
 * inatividade. Todos os tempos em milissegundos; `usuario_id` nulo é o login mestre.
 * ArmazemDeSessoes = { criar, ler, revogar, revogarDaConta, revogarMestre, limparVencidas }
 */
const HORA_MS = 3_600_000;
const GRAVA_USO_PADRAO_MS = 60_000;
const RETENCAO_MS = 7 * 24 * HORA_MS;
const BYTES_DO_ID = 32;

export function criarArmazemDeSessoes(db, opcoes = {}) {
  const agora = opcoes.agora ?? Date.now;
  const ociosaMs = opcoes.ociosaMs ?? SESSAO_OCIOSA_HORAS * HORA_MS;
  const tetoMs = opcoes.tetoMs ?? ADMIN_HORAS * HORA_MS;
  // no máximo metade do limite ocioso: um limite curto (testes de fumaça) não pode matar sessão ativa
  const gravaUsoACadaMs = opcoes.gravaUsoACadaMs ?? Math.min(GRAVA_USO_PADRAO_MS, ociosaMs / 2);

  db.exec(
    `CREATE TABLE IF NOT EXISTS sessoes (
       id TEXT PRIMARY KEY,
       usuario_id INTEGER NULL,
       criada INTEGER NOT NULL,
       ultimo_uso INTEGER NOT NULL,
       trocar_senha INTEGER NOT NULL DEFAULT 0,
       revogada INTEGER NOT NULL DEFAULT 0
     )`,
  );
  const inserir = db.prepare(
    'INSERT INTO sessoes (id, usuario_id, criada, ultimo_uso, trocar_senha) VALUES (?, ?, ?, ?, ?)',
  );
  const buscar = db.prepare(
    'SELECT usuario_id, criada, ultimo_uso, trocar_senha, revogada FROM sessoes WHERE id = ?',
  );
  const marcarUso = db.prepare('UPDATE sessoes SET ultimo_uso = ? WHERE id = ?');
  const revogarUma = db.prepare('UPDATE sessoes SET revogada = 1 WHERE id = ?');
  const revogarConta = db.prepare(
    'UPDATE sessoes SET revogada = 1 WHERE usuario_id = ? AND revogada = 0 AND id IS NOT ?',
  );
  const revogarSemConta = db.prepare(
    'UPDATE sessoes SET revogada = 1 WHERE usuario_id IS NULL AND revogada = 0 AND id IS NOT ?',
  );
  const apagarVencidas = db.prepare('DELETE FROM sessoes WHERE criada < ?');

  const vale = (linha, instante) =>
    !linha.revogada && instante - linha.ultimo_uso <= ociosaMs && instante - linha.criada <= tetoMs;

  return {
    criar({ usuarioId, trocarSenha }) {
      const id = randomBytes(BYTES_DO_ID).toString('base64url');
      const instante = agora();
      inserir.run(id, usuarioId, instante, instante, trocarSenha ? 1 : 0);
      return id;
    },
    ler(id) {
      const linha = buscar.get(id);
      const instante = agora();
      if (!linha || !vale(linha, instante)) return null;
      if (instante - linha.ultimo_uso >= gravaUsoACadaMs) marcarUso.run(instante, id);
      return { id, usuarioId: linha.usuario_id, trocarSenha: linha.trocar_senha === 1 };
    },
    revogar(id) {
      revogarUma.run(id);
    },
    revogarDaConta(usuarioId, menosId = null) {
      return Number(revogarConta.run(usuarioId, menosId).changes);
    },
    revogarMestre(menosId = null) {
      return Number(revogarSemConta.run(menosId).changes);
    },
    limparVencidas() {
      return Number(apagarVencidas.run(agora() - RETENCAO_MS).changes);
    },
  };
}

/**
 * Depois de trocar a senha: abre uma sessão nova, sem a marca de troca, e revoga as outras da mesma
 * conta (ou do login mestre). Se algo falhar, tenta revogar TODAS, sem exceção, para uma sessão antiga
 * não sobreviver à troca, e repassa o erro original.
 */
export function renovarAposTroca(armazem, usuarioId) {
  try {
    const novoId = armazem.criar({ usuarioId, trocarSenha: false });
    if (usuarioId === null) armazem.revogarMestre(novoId);
    else armazem.revogarDaConta(usuarioId, novoId);
    return novoId;
  } catch (erro) {
    try {
      if (usuarioId === null) armazem.revogarMestre();
      else armazem.revogarDaConta(usuarioId);
    } catch (erroRevogar) {
      console.error('sessões: não consegui revogar as sessões antigas:', erroRevogar?.message);
    }
    throw erro;
  }
}
