/**
 * Aviso no sino: a anomalia está na etapa "Aviso" há mais que o prazo (44 h por padrão) sem o ok da JBS,
 * então já dá para mandar a CE com a observação de que o ok não chegou. Um aviso por anomalia.
 */
const EQUIPES = ['administracao', 'ti', 'logistica', 'vendas'];
const MS_POR_HORA = 3_600_000;
/** Anomalias mais antigas que isso não geram aviso (evita enxurrada com dados antigos). */
const JANELA_MAXIMA_HORAS = 24 * 10;

/**
 * @param anomalias lista de anomalias (qualquer etapa)
 * @param prazoHoras prazo da etapa Aviso; null/0 = sem prazo, não avisa
 * @param criarUmaVez (chave, dados) => grava a notificação se a chave ainda não existir
 */
export function avisarSemOk({ anomalias, prazoHoras, agora, criarUmaVez }) {
  if (!Number.isFinite(prazoHoras) || prazoHoras <= 0) return;
  for (const a of anomalias) {
    // importada do AppSheet é história antiga: não toca o sino
    if (a.etapa !== 'aviso' || a.ok_jbs_em || a.appsheet_id) continue;
    const horas = (agora.getTime() - new Date(a.criado_em).getTime()) / MS_POR_HORA;
    if (!Number.isFinite(horas) || horas < prazoHoras || horas > JANELA_MAXIMA_HORAS) continue;
    criarUmaVez(`anomalia-sem-ok-${a.id}`, {
      titulo: `Sem ok da JBS há ${Math.floor(horas)} h: NF ${a.nf}`,
      mensagem: `${a.cliente}\nPassou o prazo de ${prazoHoras} h. Já pode mandar a CE com a observação de que o ok não chegou.`,
      equipes: EQUIPES,
      rota: 'anomalias',
    });
  }
}
