const URL_ROTAS = 'https://routes.googleapis.com/directions/v2:computeRoutes';
const MAX_INTERMEDIARIOS = 25;
const STATUS_FATAIS = [401, 403, 429];
const SEMANA_MS = 7 * 86_400_000;

/** `fatal`: chave, cota ou pedido inválido — repetir não adianta. */
export class ErroGoogle extends Error {
  constructor(mensagem, status = 0, fatal = false) {
    super(mensagem);
    this.name = 'ErroGoogle';
    this.status = status;
    this.fatal = fatal;
  }
}

/** `AAAA-MM-DDTHH:MM` local; se já passou, mesma hora e dia da semana, na próxima ocorrência futura. */
export function saidaFutura(saida, agora) {
  let data = new Date(`${saida}:00`);
  while (data.getTime() <= agora.getTime()) data = new Date(data.getTime() + SEMANA_MS);
  return data;
}

const endereco = (ponto) => `${ponto.cidade}, ${ponto.uf}, Brasil`;

async function consultar(pontos, partida, { chave, buscar }) {
  const corpo = {
    origin: { address: endereco(pontos[0]) },
    destination: { address: endereco(pontos[pontos.length - 1]) },
    intermediates: pontos.slice(1, -1).map((ponto) => ({ address: endereco(ponto) })),
    travelMode: 'DRIVE',
    routingPreference: 'TRAFFIC_AWARE',
    departureTime: partida.toISOString(),
  };
  if (corpo.intermediates.length === 0) delete corpo.intermediates;
  let resposta;
  try {
    resposta = await buscar(URL_ROTAS, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Goog-Api-Key': chave, 'X-Goog-FieldMask': 'routes.legs.duration,routes.legs.distanceMeters' },
      body: JSON.stringify(corpo),
    });
  } catch (erro) {
    throw new ErroGoogle(`Google Routes indisponível: ${erro.message}`);
  }
  if (!resposta.ok) {
    const detalhe = await resposta.json().then((j) => j?.error?.message).catch(() => null);
    throw new ErroGoogle(`Google Routes HTTP ${resposta.status}${detalhe ? `: ${detalhe}` : ''}`, resposta.status, STATUS_FATAIS.includes(resposta.status));
  }
  const trechos = (await resposta.json())?.routes?.[0]?.legs ?? [];
  const medidos = trechos.map((trecho) => ({
    segundos: Number.parseInt(String(trecho.duration ?? ''), 10),
    metros: Number(trecho.distanceMeters ?? 0),
  }));
  if (medidos.length !== pontos.length - 1 || medidos.some((t) => !Number.isFinite(t.segundos) || !Number.isFinite(t.metros))) {
    throw new ErroGoogle('Google Routes devolveu trechos incompletos');
  }
  return medidos;
}

/** Duração (segundos) e distância (metros) de cada trecho: origem→1ª parada, 1ª→2ª… Divide em consultas encadeadas se passar do limite do Google. */
export async function temposDosTrechos({ origem, paradas, saida }, { chave, buscar = fetch, agora = () => new Date() }) {
  if (!chave) throw new ErroGoogle('chave do Google Maps não configurada', 0, true);
  const pontos = [origem, ...paradas];
  const partidaInicial = saidaFutura(saida, agora());
  const tempos = [];
  let inicio = 0;
  let decorrido = 0;
  while (inicio < pontos.length - 1) {
    const fim = Math.min(inicio + MAX_INTERMEDIARIOS + 1, pontos.length - 1);
    const partida = new Date(partidaInicial.getTime() + decorrido * 1000);
    const medidos = await consultar(pontos.slice(inicio, fim + 1), partida, { chave, buscar });
    tempos.push(...medidos);
    decorrido += medidos.reduce((soma, t) => soma + t.segundos, 0);
    inicio = fim;
  }
  return tempos;
}
