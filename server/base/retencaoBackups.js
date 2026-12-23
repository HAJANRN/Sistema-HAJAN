/**
 * Quais cópias de segurança do banco guardar. O banco é copiado inteiro antes de cada operação importante, e uma
 * rajada de operações enchia o disco. Os backups de verdade ficam só no S: (o agente do escritório baixa todo dia);
 * aqui fica apenas a última cópia, numa pasta temporária do servidor, nunca no volume persistente do Railway.
 */
const NOME = /^hajan-(\d{4}-\d{2}-\d{2})T(\d{2})-(\d{2})-(\d{2})-(\d{3})Z-[0-9a-f]+\.db$/;
export const RECENTES = 1;
export const DIAS = 0;
/** Dois backups com menos tempo que isto entre si valem o mesmo: reaproveita o último. */
export const INTERVALO_MINIMO_MS = 3 * 60 * 1000;

/** Quando o backup foi feito, lido do nome; null para arquivo que não é backup automático (ficam intocados). */
export function momentoDoBackup(nome) {
  const m = NOME.exec(nome);
  return m ? new Date(`${m[1]}T${m[2]}:${m[3]}:${m[4]}.${m[5]}Z`) : null;
}

/** Nomes que podem ser apagados: só a cópia mais nova fica. */
export function backupsParaApagar(nomes) {
  const automaticos = nomes.filter((n) => momentoDoBackup(n)).sort().reverse();
  const manter = new Set(automaticos.slice(0, RECENTES));
  const dias = new Set();
  for (const nome of automaticos) {
    const dia = nome.slice(6, 16);
    if (dias.has(dia)) continue;
    if (dias.size >= DIAS) break;
    dias.add(dia);
    manter.add(nome);
  }
  return automaticos.filter((n) => !manter.has(n));
}

/** O backup automático mais recente com menos de INTERVALO_MINIMO_MS, se houver. */
export function backupRecente(nomes, agora = new Date()) {
  const novo = nomes.filter((n) => momentoDoBackup(n)).sort().reverse()[0];
  if (!novo) return null;
  const idade = agora.getTime() - momentoDoBackup(novo).getTime();
  return idade >= 0 && idade < INTERVALO_MINIMO_MS ? novo : null;
}
