/** Monta o e-mail que acompanha o pedido do carro de peças (PÇS) enviado à Friboi. */

export interface DadosEmailCarro {
  numero: string;
  /** "PÇS", "CXS" ou "PÇS/CXS", como no resumo do pedido gravado. */
  categorias: string;
  /** Nome do PDF gravado: "Pedido Hajan PÇS nº 2657 (Embarque RED 05.12.26).pdf". */
  arquivo: string;
  /** Data ISO do embarque. */
  dataEmbarque: string;
  veiculo: string;
  entregas: number;
  /** Unidade de embarque, usada quando o nome do arquivo não traz a sigla. */
  sigla?: string;
  /** Uma linha por parada, na ordem do carro. */
  previsao?: PrevisaoDeEntrega[];
}

export interface PrevisaoDeEntrega {
  cliente: string;
  cidade: string;
  /** Data ISO prevista. */
  data: string;
  /** null quando o pedido não traz o peso. */
  kg: number | null;
}

const DIAS = ['Domingo', 'Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta', 'Sábado'];

const tituloDoDia = (iso: string) => `${DIAS[new Date(`${iso}T00:00:00Z`).getUTCDay()]}, ${iso.slice(8, 10)}/${iso.slice(5, 7)}`;

/** Um bloco por dia, com as paradas numeradas na ordem do carro. */
function linhasDaPrevisao(previsao: PrevisaoDeEntrega[]) {
  if (!previsao.length) return [];
  const linhas = ['Previsão de entrega'];
  previsao.forEach((p, i) => {
    if (p.data !== previsao[i - 1]?.data) linhas.push('', tituloDoDia(p.data));
    const peso = p.kg ? `${p.kg.toLocaleString('pt-BR', { maximumFractionDigits: 0 })} kg` : '';
    linhas.push(`${i + 1}ª - ${[p.cliente, p.cidade, peso].filter(Boolean).join(' - ')}`);
  });
  return [...linhas, ''];
}

/** Código de vendedor da Hajan na JBS (o mesmo impresso no PDF do pedido). */
const VENDEDOR_HAJAN = '1677169';

const ASSINATURA = ['Atenciosamente,', '', 'Hajan Esc Silvio Azevedo', 'Rep. Frigorífico Friboi (Grupo JBS)'];

const INSTRUCOES = [
  'Entregar ao motorista R$ 40,00 por tonelada para pagamento da descarga.',
  'Arrumar bem as peças, sem arrastar no lastro do caminhão e sem encostar na parede do baú.',
  'Enviar todas as peças ensacadas.',
  'Incluir as travas no sistema BOI: Dianteiro acima de 55 kg e P. Agulha acima de 15 kg.',
];

function dataCurta(iso: string): string {
  const achado = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  return achado ? `${achado[3]}/${achado[2]}/${achado[1].slice(2)}` : iso;
}

function siglaDe(dados: DadosEmailCarro): string {
  const doArquivo = /\(Embarque\s+(\S+)\s/i.exec(dados.arquivo)?.[1];
  return doArquivo || dados.sigla?.trim() || '';
}

const nomeVeiculo = (veiculo: string) => (/bi-?truck/i.test(veiculo) ? 'Bitruck' : veiculo);

function faixaEntregas(total: number): string {
  return total > 1 ? `1ª a ${total}ª entrega` : '1ª entrega';
}

export function montarEmailCarro(dados: DadosEmailCarro): { assunto: string; corpo: string } {
  const sigla = siglaDe(dados);
  const embarque = [sigla, dataCurta(dados.dataEmbarque)].filter(Boolean);
  const pedido = `Pedido Hajan ${dados.categorias} nº ${dados.numero}`;
  const assunto = `Vendedor ${VENDEDOR_HAJAN} - ${pedido} Embarque ${embarque.join(' ')}`;
  const entregas = `${dados.entregas} ${dados.entregas === 1 ? 'entrega' : 'entregas'}`;

  const corpo = [
    'Prezados(as),',
    '',
    `Segue em anexo o ${pedido} para embarque ${embarque.join(' ')}:`,
    dados.arquivo,
    '',
    'Dados do pedido',
    `- Pedido: ${dados.categorias} nº ${dados.numero}`,
    `- Embarque: ${embarque.join(' - ')}`,
    `- Veículo: ${nomeVeiculo(dados.veiculo)} com ${entregas}`,
    '',
    ...linhasDaPrevisao(dados.previsao ?? []),
    `Instruções de carregamento (${faixaEntregas(dados.entregas)})`,
    ...INSTRUCOES.map((linha) => `- ${linha}`),
    '',
    'Por favor, enviem o PDF da Instrução de Embarque para conferência e confirmem o recebimento deste e-mail.',
    '',
    ...ASSINATURA,
  ].join('\n');

  return { assunto, corpo };
}

const LINHA_DA_TEMPERATURA = '- Temperatura do carro:';

/** Põe, troca ou tira a linha da temperatura sem mexer no resto do texto, que pode ter sido editado. */
export function comTemperatura(corpo: string, temperatura: string): string {
  const linhas = corpo.split('\n').filter((l) => !l.startsWith(LINHA_DA_TEMPERATURA));
  const valor = temperatura.trim();
  if (!valor) return linhas.join('\n');
  const veiculo = linhas.findIndex((l) => l.startsWith('- Veículo:'));
  const instrucoes = linhas.findIndex((l) => l.startsWith('Instruções de carregamento'));
  const onde = veiculo >= 0 ? veiculo + 1 : instrucoes >= 0 ? instrucoes : linhas.length;
  return [...linhas.slice(0, onde), `${LINHA_DA_TEMPERATURA} ${valor}`, ...linhas.slice(onde)].join('\n');
}

/** Link que abre a janela de novo e-mail do Gmail já preenchida. */
export function linkGmail(email: { para: string; cc: string; assunto: string; corpo: string }): string {
  const lista = (texto: string) =>
    texto
      .split(/[;,\n]+/)
      .map((e) => e.trim())
      .filter(Boolean)
      .join(',');
  const partes = [
    'view=cm',
    'fs=1',
    `to=${encodeURIComponent(lista(email.para))}`,
    `cc=${encodeURIComponent(lista(email.cc))}`,
    `su=${encodeURIComponent(email.assunto)}`,
    `body=${encodeURIComponent(email.corpo)}`,
  ];
  return `https://mail.google.com/mail/?${partes.join('&')}`;
}
