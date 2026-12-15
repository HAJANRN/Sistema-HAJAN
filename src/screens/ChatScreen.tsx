import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import {
  ArrowLeft,
  Check,
  CheckCheck,
  FileText,
  MessageCircle,
  Paperclip,
  Plus,
  Search,
  Send,
  X,
} from 'lucide-react';
import { api, type ConversaChat, type MensagemChat, type PessoaChat } from '../api';

const MAX_ANEXO = 15 * 1024 * 1024;
const nomePapel: Record<string, string> = {
  administracao: 'Administração',
  ti: 'TI',
  logistica: 'Logística',
  vendas: 'Vendas',
};

function iniciais(nome: string) {
  return nome
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((parte) => parte[0]?.toLocaleUpperCase('pt-BR') ?? '')
    .join('');
}

function horario(data: string) {
  return new Date(data).toLocaleString('pt-BR', {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function tamanho(bytes: number) {
  return bytes >= 1024 * 1024
    ? `${(bytes / (1024 * 1024)).toFixed(1)} MB`
    : `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

export function ChatScreen() {
  const [pessoas, setPessoas] = useState<PessoaChat[]>([]);
  const [conversas, setConversas] = useState<ConversaChat[]>([]);
  const [atual, setAtual] = useState<PessoaChat | null>(null);
  const [conversaId, setConversaId] = useState<number | null>(null);
  const [mensagens, setMensagens] = useState<MensagemChat[]>([]);
  const [digitando, setDigitando] = useState<string[]>([]);
  const [buscaPessoas, setBuscaPessoas] = useState('');
  const [buscaMensagens, setBuscaMensagens] = useState('');
  const [buscaAplicada, setBuscaAplicada] = useState('');
  const [rascunho, setRascunho] = useState('');
  const [anexo, setAnexo] = useState<File | null>(null);
  const [escolhendoPessoa, setEscolhendoPessoa] = useState(false);
  const [ocupado, setOcupado] = useState(false);
  const [online, setOnline] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const listaMensagens = useRef<HTMLDivElement>(null);
  const entradaAnexo = useRef<HTMLInputElement>(null);
  const selecionadaRef = useRef<number | null>(null);
  const buscaRef = useRef('');
  const timerDigitacao = useRef<number | null>(null);
  const ultimaDigitacao = useRef(0);
  const pedidoMensagens = useRef(0);

  const carregarConversas = useCallback(async () => {
    const resultado = await api.chatConversas();
    setConversas(resultado.conversas);
  }, []);

  const carregarTela = useCallback(async () => {
    try {
      const [diretorio, lista] = await Promise.all([api.chatPessoas(), api.chatConversas()]);
      setAtual(diretorio.atual);
      setPessoas(diretorio.pessoas);
      setConversas(lista.conversas);
      setErro(null);
    } catch (causa) {
      setErro(causa instanceof Error ? causa.message : 'Não consegui carregar o chat.');
    }
  }, []);

  const carregarMensagens = useCallback(async (id: number, busca = '') => {
    const pedido = ++pedidoMensagens.current;
    const resultado = await api.chatMensagens(id, busca);
    if (selecionadaRef.current === id && pedidoMensagens.current === pedido) {
      setMensagens(resultado.mensagens);
      setErro(null);
    }
  }, []);

  useEffect(() => {
    void carregarTela();
  }, [carregarTela]);

  useEffect(() => {
    selecionadaRef.current = conversaId;
    if (conversaId === null) {
      setMensagens([]);
      setDigitando([]);
      return;
    }
    let ativa = true;
    setBuscaMensagens('');
    setBuscaAplicada('');
    const carregar = async () => {
      try {
        await carregarMensagens(conversaId);
        const estadoDigitacao = await api.chatQuemDigita(conversaId);
        if (ativa) setDigitando(estadoDigitacao.pessoas);
      } catch (causa) {
        if (ativa) setErro(causa instanceof Error ? causa.message : 'Não consegui carregar as mensagens.');
      }
    };
    void carregar();
    return () => {
      ativa = false;
    };
  }, [conversaId, carregarMensagens]);

  useEffect(() => {
    buscaRef.current = buscaAplicada;
  }, [buscaAplicada]);

  useEffect(() => {
    const timer = window.setTimeout(() => setBuscaAplicada(buscaMensagens.trim()), 250);
    return () => window.clearTimeout(timer);
  }, [buscaMensagens]);

  useEffect(() => {
    if (conversaId === null) return;
    let ativa = true;
    const carregar = async () => {
      try {
        await carregarMensagens(conversaId, buscaAplicada);
      } catch (causa) {
        if (ativa) setErro(causa instanceof Error ? causa.message : 'Não consegui pesquisar as mensagens.');
      }
    };
    void carregar();
    return () => {
      ativa = false;
    };
  }, [conversaId, buscaAplicada, carregarMensagens]);

  useEffect(() => {
    const eventos = new EventSource('/api/chat/eventos');
    eventos.onopen = () => setOnline(true);
    eventos.onerror = () => setOnline(false);
    eventos.addEventListener('chat', () => {
      void carregarConversas().catch((causa: unknown) => {
        setErro(causa instanceof Error ? causa.message : 'Não consegui atualizar as conversas.');
      });
      const id = selecionadaRef.current;
      if (id !== null) {
        void carregarMensagens(id, buscaRef.current).catch((causa: unknown) => {
          setErro(causa instanceof Error ? causa.message : 'Não consegui atualizar as mensagens.');
        });
        void api.chatQuemDigita(id).then((estado) => setDigitando(estado.pessoas)).catch((causa: unknown) => {
          setErro(causa instanceof Error ? causa.message : 'Não consegui atualizar a digitação.');
        });
      }
    });
    const reserva = window.setInterval(() => {
      void carregarConversas().catch((causa: unknown) => {
        setErro(causa instanceof Error ? causa.message : 'Não consegui atualizar as conversas.');
      });
      const id = selecionadaRef.current;
      if (id !== null) {
        void carregarMensagens(id, buscaRef.current).catch((causa: unknown) => {
          setErro(causa instanceof Error ? causa.message : 'Não consegui atualizar as mensagens.');
        });
        void api.chatQuemDigita(id).then((estado) => setDigitando(estado.pessoas)).catch((causa: unknown) => {
          setErro(causa instanceof Error ? causa.message : 'Não consegui atualizar a digitação.');
        });
      }
    }, 10_000);
    return () => {
      eventos.close();
      window.clearInterval(reserva);
    };
  }, [carregarConversas, carregarMensagens]);

  useEffect(() => {
    listaMensagens.current?.scrollTo({ top: listaMensagens.current.scrollHeight, behavior: 'smooth' });
  }, [mensagens]);

  useEffect(
    () => () => {
      if (timerDigitacao.current !== null) window.clearTimeout(timerDigitacao.current);
    },
    [],
  );

  const conversaSelecionada = useMemo(
    () => conversas.find((conversa) => conversa.id === conversaId) ?? null,
    [conversas, conversaId],
  );
  const pessoasFiltradas = useMemo(() => {
    const termo = buscaPessoas.trim().toLocaleLowerCase('pt-BR');
    return pessoas.filter((pessoa) => `${pessoa.nome} ${nomePapel[pessoa.papel] ?? pessoa.papel}`.toLocaleLowerCase('pt-BR').includes(termo));
  }, [buscaPessoas, pessoas]);
  const naoLidas = conversas.reduce((total, conversa) => total + conversa.naoLidas, 0);

  const iniciarConversa = async (pessoa: PessoaChat) => {
    setOcupado(true);
    setErro(null);
    try {
      const resposta = await api.chatAbrirConversa(pessoa.id);
      setConversaId(resposta.id);
      setEscolhendoPessoa(false);
      await carregarConversas();
    } catch (causa) {
      setErro(causa instanceof Error ? causa.message : 'Não consegui iniciar a conversa.');
    } finally {
      setOcupado(false);
    }
  };

  const marcarDigitando = (texto: string) => {
    if (conversaId === null) return;
    const id = conversaId;
    if (texto && Date.now() - ultimaDigitacao.current > 1200) {
      ultimaDigitacao.current = Date.now();
      void api.chatDigitando(id, true).catch((causa: unknown) => {
        setErro(causa instanceof Error ? causa.message : 'Não consegui atualizar a digitação.');
      });
    }
    if (timerDigitacao.current !== null) window.clearTimeout(timerDigitacao.current);
    timerDigitacao.current = window.setTimeout(() => {
      void api.chatDigitando(id, false).catch((causa: unknown) => {
        setErro(causa instanceof Error ? causa.message : 'Não consegui atualizar a digitação.');
      });
    }, 1800);
  };

  const enviar = async (evento: FormEvent) => {
    evento.preventDefault();
    if (conversaId === null || (!rascunho.trim() && !anexo)) return;
    if (rascunho.length > 4000) {
      setErro('A mensagem pode ter até 4.000 caracteres.');
      return;
    }
    setOcupado(true);
    setErro(null);
    try {
      const resposta = anexo
        ? await api.chatEnviarAnexo(conversaId, anexo, rascunho.trim())
        : await api.chatEnviarMensagem(conversaId, rascunho);
      setMensagens((atuais) => [...atuais, resposta.mensagem]);
      setRascunho('');
      setAnexo(null);
      if (entradaAnexo.current) entradaAnexo.current.value = '';
      void api.chatDigitando(conversaId, false).catch((causa: unknown) => {
        setErro(causa instanceof Error ? causa.message : 'Não consegui atualizar a digitação.');
      });
      await carregarConversas();
    } catch (causa) {
      setErro(causa instanceof Error ? causa.message : 'Não consegui enviar a mensagem.');
    } finally {
      setOcupado(false);
    }
  };

  const selecionarAnexo = (arquivo: File | undefined) => {
    if (!arquivo) return;
    if (arquivo.size > MAX_ANEXO) {
      setErro('O arquivo deve ter no máximo 15 MB.');
      if (entradaAnexo.current) entradaAnexo.current.value = '';
      return;
    }
    setErro(null);
    setAnexo(arquivo);
  };

  return (
    <section className="chat-screen" aria-label="Chat entre usuários">
      {erro && <p className="chat-global-error" role="alert">{erro}</p>}
      <div className={`chat-layout${conversaId !== null ? ' conversa-aberta' : ''}`}>
        <aside className="chat-sidebar">
          <div className="chat-sidebar-head">
            <div>
              <span className="chat-eyebrow">MENSAGENS DIRETAS</span>
              <h2>Conversas</h2>
            </div>
            <button
              type="button"
              className="chat-nova"
              aria-label={escolhendoPessoa ? 'Fechar nova conversa' : 'Iniciar nova conversa'}
              title={escolhendoPessoa ? 'Fechar' : 'Nova conversa'}
              onClick={() => setEscolhendoPessoa((aberto) => !aberto)}
            >
              {escolhendoPessoa ? <X size={18} /> : <Plus size={19} />}
            </button>
          </div>
          <label className="chat-busca chat-busca-pessoas">
            <Search size={16} aria-hidden="true" />
            <input
              type="search"
              placeholder={escolhendoPessoa ? 'Buscar pessoa' : 'Buscar conversa'}
              value={buscaPessoas}
              onChange={(evento) => setBuscaPessoas(evento.target.value)}
              aria-label={escolhendoPessoa ? 'Buscar pessoa' : 'Buscar conversa'}
            />
          </label>

          {escolhendoPessoa ? (
            <div className="chat-people-list" aria-label="Pessoas disponíveis">
              <p className="chat-list-caption">Iniciar conversa com</p>
              {pessoasFiltradas.length === 0 ? (
                <p className="chat-list-empty">Nenhuma pessoa encontrada.</p>
              ) : (
                pessoasFiltradas.map((pessoa) => (
                  <button
                    type="button"
                    className="chat-person-option"
                    key={pessoa.id}
                    disabled={ocupado}
                    onClick={() => void iniciarConversa(pessoa)}
                  >
                    <span className="chat-avatar">{iniciais(pessoa.nome)}</span>
                    <span className="chat-person-copy">
                      <strong>{pessoa.nome}</strong>
                      <small>{nomePapel[pessoa.papel] ?? 'Equipe'}</small>
                    </span>
                    <MessageCircle size={16} aria-hidden="true" />
                  </button>
                ))
              )}
            </div>
          ) : (
            <div className="chat-conversation-list" aria-label="Lista de conversas">
              {conversas.length === 0 ? (
                <div className="chat-list-empty-state">
                  <span className="chat-empty-icon"><MessageCircle size={22} /></span>
                  <strong>Suas conversas aparecem aqui</strong>
                  <span>Comece uma conversa privada com alguém da equipe.</span>
                  <button type="button" className="btn small" onClick={() => setEscolhendoPessoa(true)}>
                    <Plus size={15} /> Nova conversa
                  </button>
                </div>
              ) : (
                conversas
                  .filter((conversa) =>
                    `${conversa.pessoa.nome} ${conversa.ultimaMensagem?.texto ?? ''}`
                      .toLocaleLowerCase('pt-BR')
                      .includes(buscaPessoas.trim().toLocaleLowerCase('pt-BR')),
                  )
                  .map((conversa) => (
                    <button
                      type="button"
                      key={conversa.id}
                      className={`chat-conversation${conversa.id === conversaId ? ' selecionada' : ''}`}
                      onClick={() => {
                        setConversaId(conversa.id);
                        setBuscaPessoas('');
                      }}
                    >
                      <span className="chat-avatar">{iniciais(conversa.pessoa.nome)}</span>
                      <span className="chat-conversation-copy">
                        <span className="chat-conversation-title">
                          <strong>{conversa.pessoa.nome}</strong>
                          {conversa.ultimaMensagem?.criadaEm && <time>{horario(conversa.ultimaMensagem.criadaEm)}</time>}
                        </span>
                        <span className="chat-conversation-preview">
                          {conversa.ultimaMensagem?.texto || 'Inicie a conversa'}
                        </span>
                      </span>
                      {conversa.naoLidas > 0 && (
                        <span className="chat-unread">{conversa.naoLidas > 99 ? '99+' : conversa.naoLidas}</span>
                      )}
                    </button>
                  ))
              )}
              {conversas.length > 0 && naoLidas > 0 && (
                <p className="chat-unread-summary">{naoLidas} mensagem{naoLidas === 1 ? '' : 's'} não lida{naoLidas === 1 ? '' : 's'}</p>
              )}
            </div>
          )}
          <div className="chat-sidebar-foot">
            <span className={`chat-live-dot${online ? ' online' : ''}`} />
            {online ? 'Conectado em tempo real' : 'Reconectando…'}
          </div>
        </aside>

        <div className="chat-main">
          {conversaSelecionada ? (
            <>
              <header className="chat-thread-head">
                <button
                  type="button"
                  className="chat-voltar"
                  aria-label="Voltar para conversas"
                  onClick={() => setConversaId(null)}
                >
                  <ArrowLeft size={18} />
                </button>
                <span className="chat-avatar chat-avatar-grande">{iniciais(conversaSelecionada.pessoa.nome)}</span>
                <div className="chat-thread-person">
                  <strong>{conversaSelecionada.pessoa.nome}</strong>
                  <span>{nomePapel[conversaSelecionada.pessoa.papel] ?? 'Equipe'}</span>
                </div>
                <label className="chat-busca chat-busca-mensagens">
                  <Search size={16} aria-hidden="true" />
                  <input
                    type="search"
                    placeholder="Buscar nesta conversa"
                    value={buscaMensagens}
                    onChange={(evento) => setBuscaMensagens(evento.target.value)}
                    aria-label="Buscar mensagens nesta conversa"
                  />
                  {buscaMensagens && (
                    <button type="button" aria-label="Limpar busca" onClick={() => setBuscaMensagens('')}>
                      <X size={14} />
                    </button>
                  )}
                </label>
              </header>

              <div className="chat-messages" ref={listaMensagens} aria-live="polite">
                {mensagens.length === 0 ? (
                  <div className="chat-thread-empty">
                    <span className="chat-empty-icon"><MessageCircle size={24} /></span>
                    <strong>{buscaAplicada ? 'Nenhuma mensagem encontrada' : 'Conversa privada'}</strong>
                    <span>{buscaAplicada ? 'Tente outra palavra.' : `Envie uma mensagem para ${conversaSelecionada.pessoa.nome}.`}</span>
                  </div>
                ) : (
                  mensagens.map((mensagem) => {
                    const minha = mensagem.remetenteId === atual?.id;
                    return (
                      <article key={mensagem.id} className={`chat-message${minha ? ' minha' : ''}`}>
                        <div className="chat-bubble">
                          {!minha && <span className="chat-sender">{mensagem.remetenteNome}</span>}
                          {mensagem.texto && <p>{mensagem.texto}</p>}
                          {mensagem.anexo && (
                            <a className="chat-attachment" href={mensagem.anexo.url} download>
                              <span className="chat-attachment-icon"><FileText size={17} /></span>
                              <span>
                                <strong>{mensagem.anexo.nome}</strong>
                                <small>{tamanho(mensagem.anexo.bytes)}</small>
                              </span>
                            </a>
                          )}
                          <span className="chat-message-meta">
                            <time>{horario(mensagem.criadaEm)}</time>
                            {minha && (
                              <span className={mensagem.lidaEm ? 'chat-read' : ''} title={mensagem.lidaEm ? 'Lida' : 'Enviada'}>
                                {mensagem.lidaEm ? <CheckCheck size={14} /> : <Check size={14} />}
                              </span>
                            )}
                          </span>
                        </div>
                      </article>
                    );
                  })
                )}
              </div>

              <div className="chat-typing" aria-live="polite">
                {digitando.length > 0 && <><span className="chat-typing-dots"><i /><i /><i /></span>{digitando.join(', ')} está digitando</>}
              </div>

              <form className="chat-composer" onSubmit={(evento) => void enviar(evento)}>
                {anexo && (
                  <div className="chat-file-chip">
                    <Paperclip size={14} />
                    <span>{anexo.name}</span>
                    <button
                      type="button"
                      aria-label="Remover anexo"
                      onClick={() => {
                        setAnexo(null);
                        if (entradaAnexo.current) entradaAnexo.current.value = '';
                      }}
                    >
                      <X size={14} />
                    </button>
                  </div>
                )}
                <div className="chat-composer-row">
                  <input
                    ref={entradaAnexo}
                    type="file"
                    className="chat-file-input"
                    aria-label="Anexar arquivo"
                    onChange={(evento) => selecionarAnexo(evento.target.files?.[0])}
                  />
                  <button
                    type="button"
                    className="chat-composer-icon"
                    aria-label="Anexar arquivo"
                    title="Anexar arquivo (máximo 15 MB)"
                    onClick={() => entradaAnexo.current?.click()}
                  >
                    <Paperclip size={19} />
                  </button>
                  <textarea
                    value={rascunho}
                    onChange={(evento) => {
                      setRascunho(evento.target.value);
                      marcarDigitando(evento.target.value);
                    }}
                    placeholder="Escreva uma mensagem…"
                    aria-label="Escreva uma mensagem"
                    rows={1}
                    maxLength={4000}
                    onKeyDown={(evento) => {
                      if (evento.key === 'Enter' && !evento.shiftKey) {
                        evento.preventDefault();
                        evento.currentTarget.form?.requestSubmit();
                      }
                    }}
                  />
                  <button
                    type="submit"
                    className="chat-send"
                    aria-label="Enviar mensagem"
                    disabled={ocupado || (!rascunho.trim() && !anexo)}
                  >
                    <Send size={17} />
                  </button>
                </div>
                <span className="chat-composer-hint">
                  Enter para enviar · Shift + Enter para pular linha
                  {rascunho.length > 3500 && <em>{rascunho.length}/4000</em>}
                </span>
              </form>
            </>
          ) : (
            <div className="chat-welcome">
              <span className="chat-welcome-icon"><MessageCircle size={30} /></span>
              <span className="chat-eyebrow">SISTEMAS HAJAN</span>
              <h2>Converse com sua equipe</h2>
              <p>Mensagens privadas, arquivos e atualizações em tempo real em um só lugar.</p>
              <button type="button" className="btn" onClick={() => setEscolhendoPessoa(true)}>
                <Plus size={16} /> Iniciar conversa
              </button>
              {naoLidas > 0 && <small>{naoLidas} mensagem{naoLidas === 1 ? '' : 's'} não lida{naoLidas === 1 ? '' : 's'}</small>}
            </div>
          )}
        </div>
      </div>
      {atual && <span className="chat-sr-only">Conectado como {atual.nome}</span>}
    </section>
  );
}
