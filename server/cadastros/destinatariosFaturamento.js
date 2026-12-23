/**
 * Quem recebe o pedido de "Dados do Faturamento" em cada unidade, tirado dos e-mails que a equipe
 * já mandava. Entra uma vez no cadastro de Unidades; dali em diante vale o que estiver lá.
 */
const jbs = (...nomes) => nomes.map((nome) => `${nome}@friboi.com.br`);
const HAJAN = ['hajan.rn', 'hajan.rn.equipe', 'hajan.rn.logistica', 'hajan.rn.logistica2'].map((c) => `${c}@gmail.com`);

const PADRAO = {
  RED: {
    para: jbs('faturamento.red', 'jose.ramos'),
    copia: jbs('jose.tiago', 'poliana.silva', 'alex.souza1', 'flavia.rodrigues', 'claudimar.nascimento', 'soares.silva'),
  },
  ATO: {
    para: jbs('dourado.cruz'),
    copia: jbs('faturamento.ato', 'filipe.silva', 'huryel.martins', 'joao.silveira', 'sousa.filho', 'ramyllo.silva', 'rildo.barata'),
  },
  TCM: {
    para: jbs('faturamento.tcm'),
    copia: jbs('jasiel.sousa', 'mariel.ribeiro', 'pedro.dias', 'andre.reis', 'ana.rebelim'),
  },
};

export function semearDestinatarios(db) {
  db.exec('CREATE TABLE IF NOT EXISTS cad_semeados (chave TEXT PRIMARY KEY)');
  for (const [sigla, { para, copia }] of Object.entries(PADRAO)) {
    const chave = `faturamento:${sigla}`;
    if (db.prepare('SELECT 1 FROM cad_semeados WHERE chave = ?').get(chave)) continue;
    const { changes } = db
      .prepare(
        `UPDATE cad_unidades SET emails_faturamento = COALESCE(emails_faturamento, ?),
         copia_faturamento = COALESCE(copia_faturamento, ?) WHERE upper(sigla) = ?`,
      )
      .run(para.join('; '), [...copia, ...HAJAN].join('; '), sigla);
    // unidade ainda não cadastrada: tenta de novo na próxima partida
    if (changes) db.prepare('INSERT INTO cad_semeados (chave) VALUES (?)').run(chave);
  }
}
