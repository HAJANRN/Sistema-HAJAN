/** Clientes que só recebem em data marcada. Sem imports: o servidor (Node) importa este mesmo arquivo. */
export const APELIDOS_AGENDAMENTO = [
  'MAR VERMELHO',
  'SUPERCOP',
  'RAB',
  'R A B',
  'REDE MAIS',
  'JL MEDEIROS',
  'J L MEDEIROS',
  'SUPERSHOW',
  'CEREALISTA',
  'AGIL',
  'MIRASSOL',
  'SHOW DE PRECO',
  'SBC',
];

const TIPOS_COM_AGENDAMENTO = ['CXS', 'CHQ', 'SPG'];

const normalizar = (texto: string) =>
  texto
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, ' ')
    .trim();

/** Caixaria, charque e SPG: o cliente está na lista (palavras inteiras, sem acento nem pontuação). ESC nunca. */
export function exigeAgendamento(tipo: string, nomeDoCliente: string | null | undefined): boolean {
  if (!TIPOS_COM_AGENDAMENTO.includes(tipo)) return false;
  const nome = normalizar(String(nomeDoCliente ?? ''));
  if (!nome || /^ESC( |$)/.test(nome)) return false;
  const cercado = ` ${nome} `;
  return APELIDOS_AGENDAMENTO.some((apelido) => cercado.includes(` ${apelido} `));
}
