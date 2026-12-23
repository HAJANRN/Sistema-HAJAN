/**
 * Contadores de senha errada. Cada armazém conta as faltas de uma chave dentro de uma janela
 * que começa na primeira falta; passada a janela, a contagem recomeça do zero.
 * Armazem = { faltas(chave): number, registrar(chave): void, limpar(chave): void }
 */
export const JANELA_PADRAO_MS = 15 * 60 * 1000;
const LIMITE_PARA_PODAR = 500;

const padrao = (opcoes = {}) => ({
  janelaMs: opcoes.janelaMs ?? JANELA_PADRAO_MS,
  agora: opcoes.agora ?? Date.now,
});

export function criarArmazemEmMemoria(opcoes) {
  const { janelaMs, agora } = padrao(opcoes);
  const registros = new Map();
  const vencido = (registro) => agora() - registro.janela > janelaMs;

  return {
    faltas(chave) {
      const registro = registros.get(chave);
      if (!registro) return 0;
      if (vencido(registro)) {
        registros.delete(chave);
        return 0;
      }
      return registro.faltas;
    },
    registrar(chave) {
      if (registros.size >= LIMITE_PARA_PODAR) {
        for (const [outra, registro] of registros) {
          if (vencido(registro)) registros.delete(outra);
        }
      }
      const atual = registros.get(chave);
      const viva = atual && !vencido(atual) ? atual : { faltas: 0, janela: agora() };
      registros.set(chave, { faltas: viva.faltas + 1, janela: viva.janela });
    },
    limpar(chave) {
      registros.delete(chave);
    },
  };
}

export function criarArmazemNoBanco(db, opcoes) {
  const { janelaMs, agora } = padrao(opcoes);
  db.exec(
    `CREATE TABLE IF NOT EXISTS tentativas_login (
       chave TEXT PRIMARY KEY,
       faltas INTEGER NOT NULL,
       janela INTEGER NOT NULL
     )`,
  );
  const ler = db.prepare('SELECT faltas, janela FROM tentativas_login WHERE chave = ?');
  const podar = db.prepare('DELETE FROM tentativas_login WHERE janela < ?');
  const gravar = db.prepare(
    `INSERT INTO tentativas_login (chave, faltas, janela) VALUES (?, 1, ?)
     ON CONFLICT(chave) DO UPDATE SET
       faltas = CASE WHEN excluded.janela - janela > ? THEN 1 ELSE faltas + 1 END,
       janela = CASE WHEN excluded.janela - janela > ? THEN excluded.janela ELSE janela END`,
  );
  const apagar = db.prepare('DELETE FROM tentativas_login WHERE chave = ?');

  return {
    faltas(chave) {
      const linha = ler.get(chave);
      if (!linha || agora() - linha.janela > janelaMs) return 0;
      return linha.faltas;
    },
    registrar(chave) {
      const instante = agora();
      podar.run(instante - janelaMs);
      gravar.run(chave, instante, janelaMs, janelaMs);
    },
    limpar(chave) {
      apagar.run(chave);
    },
  };
}
