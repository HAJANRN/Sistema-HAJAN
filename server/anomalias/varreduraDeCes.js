/**
 * Varredura única das CEs dos últimos dias: lê o Gmail (só leitura, sem avisos), cadastra as anomalias com a data
 * de cada e-mail e depois anda as etapas pelas planilhas de RA e de APs. O estado fica na memória: serve para a
 * tela mostrar "rodando" e o resultado.
 */
const estado = { rodando: false, iniciadaEm: null, terminouEm: null, dias: null, lidas: null, avancadas: null, erro: null };

export const estadoDaVarredura = () => ({ ...estado });

/**
 * @param {(dias: number) => Promise<{ lidas: number, avancadas: number }>} executar
 * @returns {boolean} false quando já existe uma varredura rodando
 */
export function iniciarVarredura(executar, dias = 60) {
  if (estado.rodando) return false;
  Object.assign(estado, { rodando: true, iniciadaEm: new Date().toISOString(), terminouEm: null, dias, lidas: null, avancadas: null, erro: null });
  Promise.resolve()
    .then(() => executar(dias))
    .then((r) => Object.assign(estado, { lidas: r.lidas, avancadas: r.avancadas }))
    .catch((causa) => {
      estado.erro = String(causa?.message ?? causa).slice(0, 200);
      console.error('varredura das CEs:', estado.erro);
    })
    .finally(() => {
      estado.rodando = false;
      estado.terminouEm = new Date().toISOString();
    });
  return true;
}
