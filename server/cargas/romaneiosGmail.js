/**
 * Guarda o romaneio que a JBS manda na resposta de "Dados do Faturamento", um por pedido PÇS.
 * Só lê o Gmail. O que falhar é tentado na rodada seguinte.
 */
import { TAMANHO_MAXIMO, agruparPaginas, escolherRomaneios, lerPaginas } from './romaneio.js';

const MS_POR_DIA = 24 * 60 * 60 * 1000;
/** A primeira rodada depois de ligar olha para trás; as seguintes, só a última semana. */
const DIAS_AO_LIGAR = 90;
const DIAS_DEPOIS = 7;

function preparar(db) {
  db.exec(`CREATE TABLE IF NOT EXISTS romaneios (
    numero INTEGER PRIMARY KEY, nome TEXT NOT NULL, data_email TEXT NOT NULL, clientes TEXT NOT NULL, arquivo BLOB NOT NULL)`);
  return db;
}

export const listarRomaneios = (db) =>
  preparar(db)
    .prepare('SELECT numero, data_email, clientes FROM romaneios')
    .all()
    .map((r) => ({ numero: r.numero, dataEmail: r.data_email, clientes: JSON.parse(r.clientes) }));

export function lerRomaneio(db, numero) {
  const r = preparar(db).prepare('SELECT nome, clientes, arquivo FROM romaneios WHERE numero = ?').get(Number(numero));
  return r ? { nome: r.nome, clientes: JSON.parse(r.clientes), arquivo: Buffer.from(r.arquivo) } : null;
}

export function criarBuscadorDeRomaneios({ db, abrirCaixa, agora = () => new Date(), intervaloMs = 600_000 }) {
  let jaVarreu = false;
  let emAndamento = false;
  let timer = null;

  async function buscar() {
    preparar(db);
    const caixa = await abrirCaixa();
    try {
      const dias = jaVarreu ? DIAS_DEPOIS : DIAS_AO_LIGAR;
      const mensagens = await caixa.anexosDesde(new Date(agora().getTime() - dias * MS_POR_DIA));
      let falhou = false;
      for (const r of escolherRomaneios(mensagens)) {
        const data = r.dataEmail.toISOString();
        const guardado = db.prepare('SELECT data_email FROM romaneios WHERE numero = ?').get(r.numero);
        if (guardado && guardado.data_email >= data) continue;
        try {
          const arquivo = await caixa.baixarAnexo({ uid: r.uid }, r.parte, TAMANHO_MAXIMO);
          const clientes = agruparPaginas(await lerPaginas(arquivo));
          db.prepare('INSERT OR REPLACE INTO romaneios (numero, nome, data_email, clientes, arquivo) VALUES (?, ?, ?, ?, ?)').run(
            r.numero, r.nome, data, JSON.stringify(clientes), arquivo,
          );
        } catch (erro) {
          falhou = true;
          console.error(`romaneio do pedido ${r.numero}: ${erro.message}`);
        }
      }
      if (!falhou) jaVarreu = true;
    } finally {
      await Promise.resolve(caixa.fechar()).catch(() => {});
    }
  }

  async function rodarUmaVez() {
    if (!abrirCaixa || emAndamento) return;
    emAndamento = true;
    try {
      await buscar();
    } catch (erro) {
      console.error(`romaneios do Gmail: ${erro.message}`);
    } finally {
      emAndamento = false;
    }
  }

  function iniciar() {
    if (timer || !abrirCaixa) return;
    void rodarUmaVez();
    timer = setInterval(() => void rodarUmaVez(), intervaloMs);
    timer.unref?.();
  }

  return { rodarUmaVez, iniciar };
}
