/**
 * Memória das tentativas de importar anexos do e-mail: o que já entrou (não se reenvia), o que falhou
 * (tenta de novo, até TENTATIVAS_MAXIMAS) e o que a tela de Administração mostra para cada tipo.
 */
export const TENTATIVAS_MAXIMAS = 3;
const LIMITE_DO_ERRO = 300;
const MS_POR_DIA = 24 * 60 * 60 * 1000;

export function prepararEntradas(db) {
  db.exec(`CREATE TABLE IF NOT EXISTS entradas_email (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    tipo TEXT NOT NULL,
    chave TEXT NOT NULL,
    data_email TEXT,
    tentativas INTEGER NOT NULL DEFAULT 0,
    resultado TEXT NOT NULL,
    erro TEXT,
    primeira_em TEXT NOT NULL,
    ultima_em TEXT NOT NULL,
    UNIQUE (tipo, chave)
  )`);
  return db;
}

export const limitarErro = (texto) => String(texto ?? '').slice(0, LIMITE_DO_ERRO);

/** Este anexo não precisa mais ser tentado: entrou, já estava lá, ou falhou o máximo de vezes. */
export function jaTratada(db, tipo, chave) {
  const linha = db.prepare('SELECT resultado, tentativas FROM entradas_email WHERE tipo = ? AND chave = ?').get(tipo, chave);
  if (!linha) return false;
  return linha.resultado !== 'erro' || linha.tentativas >= TENTATIVAS_MAXIMAS;
}

/** Soma uma tentativa e guarda o resultado dela. `resultado`: 'ok', 'ignorado' ou 'erro'. */
export function registrarTentativa(db, { tipo, chave, dataEmail, resultado, erro }, agora = new Date()) {
  const quando = agora.toISOString();
  db.prepare(
    `INSERT INTO entradas_email (tipo, chave, data_email, tentativas, resultado, erro, primeira_em, ultima_em)
     VALUES (?, ?, ?, 1, ?, ?, ?, ?)
     ON CONFLICT (tipo, chave) DO UPDATE SET tentativas = tentativas + 1, resultado = excluded.resultado,
       erro = excluded.erro, ultima_em = excluded.ultima_em`,
  ).run(tipo, chave, dataEmail ? new Date(dataEmail).toISOString() : null, resultado, erro ? limitarErro(erro) : null, quando, quando);
  return { tentativas: db.prepare('SELECT tentativas FROM entradas_email WHERE tipo = ? AND chave = ?').get(tipo, chave).tentativas };
}

/** Uma linha por tipo das regras: último que entrou, última tentativa e se está atrasado. */
export function estadoDasEntradas(db, regras, agora = new Date()) {
  return regras.map(({ tipo, prazoDias }) => {
    const ultimoOk = db
      .prepare("SELECT MAX(data_email) AS em FROM entradas_email WHERE tipo = ? AND resultado IN ('ok', 'ignorado')")
      .get(tipo)?.em ?? null;
    const ultima = db
      .prepare('SELECT resultado, erro, ultima_em FROM entradas_email WHERE tipo = ? ORDER BY ultima_em DESC, id DESC LIMIT 1')
      .get(tipo);
    const diasSemChegar = ultimoOk ? Math.floor((agora.getTime() - new Date(ultimoOk).getTime()) / MS_POR_DIA) : null;
    return {
      tipo,
      ultimoOk,
      ultimaTentativa: ultima?.ultima_em ?? null,
      resultado: ultima?.resultado ?? null,
      erro: ultima?.erro ?? null,
      diasSemChegar,
      atrasado: diasSemChegar === null || diasSemChegar > prazoDias,
    };
  });
}

/** Data do e-mail mais recente deste tipo que já entrou (ou que já estava no sistema); null se nenhum. */
export function ultimaDataQueEntrou(db, tipo) {
  return db.prepare("SELECT MAX(data_email) AS em FROM entradas_email WHERE tipo = ? AND resultado IN ('ok', 'ignorado')").get(tipo)?.em ?? null;
}
