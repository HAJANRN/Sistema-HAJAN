/**
 * Conexão com o Gmail por IMAP, SOMENTE LEITURA: caixa aberta com readOnly, só o envelope e a data de
 * recebimento são buscados (nada de corpo nem de marcações), então nenhuma mensagem vira "lida".
 * A senha de app nunca é registrada nem devolvida.
 */
const TEMPO_LIMITE_MS = 30_000;

function paraMensagem(item) {
  const remetente = item.envelope?.from?.[0];
  return {
    chave: item.envelope?.messageId || `uid-${item.uid}`,
    de: remetente?.address ?? '',
    assunto: item.envelope?.subject ?? '',
    recebidaEm: new Date(item.internalDate),
    // o Gmail escreve aqui se o remetente passou na checagem (DKIM/DMARC); vazio = não dá para confiar
    autenticacao: item.headers ? item.headers.toString('utf8') : '',
  };
}

export async function abrirCaixaImap({ usuario, senha }) {
  const { ImapFlow } = await import('imapflow');
  const cliente = new ImapFlow({
    host: 'imap.gmail.com',
    port: 993,
    secure: true,
    auth: { user: usuario, pass: senha },
    logger: false,
    connectionTimeout: TEMPO_LIMITE_MS,
    greetingTimeout: TEMPO_LIMITE_MS,
    socketTimeout: TEMPO_LIMITE_MS,
  });
  cliente.on('error', () => {});
  await cliente.connect();
  return {
    async buscarDesde(data) {
      const trava = await cliente.getMailboxLock('INBOX', { readOnly: true });
      try {
        const mensagens = [];
        for await (const item of cliente.fetch({ since: data }, { envelope: true, internalDate: true, headers: ['authentication-results'] })) {
          mensagens.push(paraMensagem(item));
        }
        return mensagens;
      } finally {
        trava.release();
      }
    },
    async fechar() {
      try {
        await cliente.logout();
      } finally {
        cliente.close();
      }
    },
  };
}
