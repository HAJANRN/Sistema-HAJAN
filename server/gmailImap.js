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

/** Anexos de uma mensagem: partes com nome de arquivo e disposição "attachment" (imagem embutida não conta). */
export function anexosDe(no, achados = []) {
  if (!no) return achados;
  const nome = no.dispositionParameters?.filename ?? no.parameters?.name;
  if (String(no.disposition).toLowerCase() === 'attachment' && nome) {
    achados.push({ parte: no.part ?? '1', nome: String(nome), tamanho: Number(no.size) || 0 });
  }
  for (const filho of no.childNodes ?? []) anexosDe(filho, achados);
  return achados;
}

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
    anexos: anexosDe(item.bodyStructure),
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
    /** Só as mensagens que têm anexo (a busca é a mesma de `buscarDesde`: nada é baixado nem marcado). */
    async anexosDesde(data) {
      return (await this.buscarDesde(data)).filter((mensagem) => mensagem.anexos.length > 0);
    },
    /** Baixa um anexo sem marcar a mensagem como lida; recusa o que passar de `maxBytes`. */
    async baixarAnexo(mensagem, parte, maxBytes) {
      const trava = await cliente.getMailboxLock('INBOX', { readOnly: true });
      try {
        const { content } = await cliente.download(String(mensagem.uid), parte, { uid: true, maxBytes: maxBytes + 1 });
        const pedacos = [];
        for await (const pedaco of content) pedacos.push(pedaco);
        const bytes = Buffer.concat(pedacos);
        if (bytes.length > maxBytes) throw new Error('anexo maior que o limite');
        return bytes;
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
