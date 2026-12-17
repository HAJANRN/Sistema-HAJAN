/**
 * Conexão com o Gmail por IMAP, SOMENTE LEITURA: caixa aberta com readOnly. A busca traz só o envelope, a data,
 * a estrutura e o cabeçalho de autenticação; o corpo HTML só é baixado (com PEEK, até 600 KB) de e-mails de
 * anomalia que precisam dele. Nenhuma mensagem vira "lida".
 * A senha de app nunca é registrada nem devolvida.
 */
const TEMPO_LIMITE_MS = 30_000;

/** Parte HTML do e-mail (a primeira text/html da estrutura) e o conjunto de caracteres dela. */
function parteHtmlDe(no) {
  if (!no) return null;
  if (String(no.type).toLowerCase() === 'text/html') return { parte: no.part ?? '1', charset: no.parameters?.charset ?? 'utf-8' };
  for (const filho of no.childNodes ?? []) {
    const achada = parteHtmlDe(filho);
    if (achada) return achada;
  }
  return null;
}

const LIMITE_DO_CORPO = 600_000;

async function textoDoStream(stream, charset) {
  const pedacos = [];
  for await (const pedaco of stream) pedacos.push(pedaco);
  const bytes = Buffer.concat(pedacos);
  try {
    return new TextDecoder(charset).decode(bytes);
  } catch {
    return bytes.toString('utf8');
  }
}

function paraMensagem(item) {
  const remetente = item.envelope?.from?.[0];
  return {
    chave: item.envelope?.messageId || `uid-${item.uid}`,
    de: remetente?.address ?? '',
    assunto: item.envelope?.subject ?? '',
    recebidaEm: new Date(item.internalDate),
    uid: item.uid,
    parteHtml: parteHtmlDe(item.bodyStructure),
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
        for await (const item of cliente.fetch({ since: data }, { uid: true, envelope: true, internalDate: true, bodyStructure: true, headers: ['authentication-results'] })) {
          mensagens.push(paraMensagem(item));
        }
        return mensagens;
      } finally {
        trava.release();
      }
    },
    /** Corpo HTML de uma mensagem (até 600 KB), sem marcar como lida; null se não tiver parte HTML. */
    async lerCorpo(mensagem) {
      if (!mensagem.uid || !mensagem.parteHtml) return null;
      const trava = await cliente.getMailboxLock('INBOX', { readOnly: true });
      try {
        const { content } = await cliente.download(String(mensagem.uid), mensagem.parteHtml.parte, { uid: true, maxBytes: LIMITE_DO_CORPO });
        return await textoDoStream(content, mensagem.parteHtml.charset);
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
