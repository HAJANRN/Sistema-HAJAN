/**
 * Quais backups do banco guardar. O banco é copiado inteiro a cada operação importante, e uma rajada
 * de operações enchia o disco com cópias quase iguais. Ficam as mais recentes e a última de cada dia.
 */
const NOME = /^hajan-(\d{4}-\d{2}-\d{2})T(\d{2})-(\d{2})-(\d{2})-(\d{3})Z-[0-9a-f]+\.db$/;
export const RECENTES = 3;
export const DIAS = 7;
/** Dois backups com menos tempo que isto entre si valem o mesmo: reaproveita o último. */
export const INTERVALO_MINIMO_MS = 3 * 60 * 1000;

/** Quando o backup foi feito, lido do nome; null para arquivo que não é backup automático (ficam intocados). */
export function momentoDoBackup(nome) {
  const m = NOME.exec(nome);
  return m ? new Date(`${m[1]}T${m[2]}:${m[3]}:${m[4]}.${m[5]}Z`) : null;
}

/** Nomes que podem ser apagados: sobram os 3 mais novos e o mais novo de cada um dos últimos 7 dias com backup. */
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
