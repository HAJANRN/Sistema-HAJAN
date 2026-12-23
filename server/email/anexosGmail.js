/**
 * Busca no Gmail (só leitura) os anexos de preços, abatimentos e faturamento e os entrega ao sistema.
 * Rodada própria, separada do leitor de prorrogações: uma não derruba a outra. Toda tentativa fica em
 * `entradas_email`; erro é tentado de novo até TENTATIVAS_MAXIMAS e avisa uma vez; tipo que passa do
 * prazo sem chegar avisa uma vez por "falta" (de novo só depois que chegar um e atrasar outra vez).
 */
import { REGRAS, TAMANHO_MAXIMO, escolherAnexos } from './anexosRegras.js';
import { entregarAnexo } from '../cargas/anexosEntrega.js';
import { TENTATIVAS_MAXIMAS, estadoDasEntradas, jaTratada, limitarErro, registrarTentativa, ultimaDataQueEntrou } from './entradasEmail.js';
import { textoDoErro } from './leitorGmail.js';

const MS_POR_DIA = 24 * 60 * 60 * 1000;
const EQUIPES_DO_AVISO = ['administracao', 'ti'];
export const NOMES_DOS_TIPOS = {
  precos: 'Preços',
  ap: 'AP´s',
  titulos: 'Posição de títulos',
  ra: 'RA',
  faturamento: 'Faturamento',
};

export function criarBuscadorDeAnexos({
  db,
  usuario,
  senha = '',
  abrirCaixa,
  notificar,
  entregar = entregarAnexo,
  regras = REGRAS,
  precosRemetente = '',
  agora = () => new Date(),
  intervaloMs = 600_000,
  limiteDaRodadaMs = 120_000,
}) {
  const ligado = Boolean(usuario && abrirCaixa);
  let ultimaVerificacao = null;
  let ultimoErro = null;
  let timer = null;
  let emAndamento = false;

  const aviso = (titulo, mensagem, chave) =>
    notificar({ titulo, mensagem, chave, equipes: EQUIPES_DO_AVISO, rota: 'usuarios' });

  /** O arquivo em si deu problema (recusado ao entrar, grande demais): conta tentativa e, na última, avisa. */
  function recusar(candidato, erro) {
    const texto = limitarErro(textoDoErro(erro, senha));
    const entrada = { tipo: candidato.tipo, chave: candidato.chave, dataEmail: candidato.dataEmail };
    const { tentativas } = registrarTentativa(db, { ...entrada, resultado: 'erro', erro: texto }, agora());
    if (tentativas >= TENTATIVAS_MAXIMAS) {
      aviso(
        `${NOMES_DOS_TIPOS[candidato.tipo]}: o arquivo do e-mail foi recusado`,
        `${candidato.nome}\n${texto}`,
        `anexo-erro-${candidato.tipo}-${candidato.chave}`,
      );
    }
  }

  async function tratar(caixa, candidato, controle) {
    const entrada = { tipo: candidato.tipo, chave: candidato.chave, dataEmail: candidato.dataEmail };
    // o e-mail novo saiu da caixa e sobrou um antigo: o que já entrou é mais novo e fica
    const maisNovo = ultimaDataQueEntrou(db, candidato.tipo);
    if (maisNovo && candidato.dataEmail.getTime() < new Date(maisNovo).getTime()) {
      registrarTentativa(db, { ...entrada, resultado: 'ignorado', erro: null }, agora());
      return;
    }
    let arquivo;
    try {
      arquivo = await caixa.baixarAnexo({ uid: candidato.uid }, candidato.parte, TAMANHO_MAXIMO);
    } catch (erro) {
      // falha de conexão não é culpa do arquivo: sobe, a rodada falha e a próxima tenta de novo sem gastar tentativa
      if (erro?.message !== 'anexo maior que o limite') throw erro;
      recusar(candidato, erro);
      return;
    }
    if (controle.cancelada) return;
    try {
      const { resultado } = entregar(candidato.tipo, arquivo, { dataEmail: candidato.dataEmail, nome: candidato.nome });
      registrarTentativa(db, { ...entrada, resultado, erro: null }, agora());
    } catch (erro) {
      recusar(candidato, erro);
    }
  }

  function avisarAtrasos() {
    for (const linha of estadoDasEntradas(db, regras, agora())) {
      if (!linha.atrasado) continue;
      const nome = NOMES_DOS_TIPOS[linha.tipo] ?? linha.tipo;
      const titulo =
        linha.diasSemChegar === null ? `${nome}: nenhum arquivo chegou pelo e-mail ainda` : `${nome}: nenhum arquivo novo há ${linha.diasSemChegar} dias`;
      aviso(titulo, 'Confira se o e-mail da JBS chegou. A tela de Usuários mostra a última tentativa.', `anexo-atraso-${linha.tipo}-${linha.ultimoOk ?? 'nunca'}`);
    }
  }

  async function buscar(controle) {
    const caixa = await abrirCaixa();
    controle.caixa = caixa;
    try {
      const dias = Math.max(...regras.map((regra) => regra.dias));
      const mensagens = await caixa.anexosDesde(new Date(agora().getTime() - dias * MS_POR_DIA));
      const janela = new Map(regras.map((regra) => [regra.tipo, regra.dias]));
      const candidatos = escolherAnexos(mensagens, regras, { precosRemetente }).filter(
        (c) => agora().getTime() - c.dataEmail.getTime() <= janela.get(c.tipo) * MS_POR_DIA,
      );
      for (const candidato of candidatos) {
        if (controle.cancelada) break;
        if (!jaTratada(db, candidato.tipo, candidato.chave)) await tratar(caixa, candidato, controle);
      }
    } finally {
      await Promise.resolve(caixa.fechar()).catch(() => {});
    }
    avisarAtrasos();
  }

  async function rodarUmaVez() {
    if (!ligado || emAndamento) return;
    emAndamento = true;
    const controle = { caixa: null, cancelada: false };
    let cronometro;
    try {
      const estouro = new Promise((_, rejeitar) => {
        cronometro = setTimeout(() => {
          controle.cancelada = true;
          Promise.resolve(controle.caixa?.fechar?.()).catch(() => {});
          rejeitar(new Error('busca de anexos do Gmail excedeu o tempo'));
        }, limiteDaRodadaMs);
        cronometro.unref?.();
      });
      const rodada = buscar(controle);
      rodada.catch(() => {});
      await Promise.race([rodada, estouro]);
      if (ultimoErro) console.log('anexos do Gmail: recuperado');
      ultimoErro = null;
    } catch (erro) {
      const texto = textoDoErro(erro, senha);
      if (texto !== ultimoErro) console.error(`anexos do Gmail: ${texto}`);
      ultimoErro = texto;
    } finally {
      clearTimeout(cronometro);
      emAndamento = false;
    }
    ultimaVerificacao = agora().toISOString();
  }

  function iniciar() {
    if (timer || !ligado) return;
    void rodarUmaVez();
    timer = setInterval(() => void rodarUmaVez(), intervaloMs);
    timer.unref?.();
  }

  function parar() {
    if (timer) clearInterval(timer);
    timer = null;
  }

  return { rodarUmaVez, iniciar, parar, estado: () => ({ ligado, ultimaVerificacao, ultimoErro }) };
}
