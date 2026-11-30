import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { combina } from '../filtros';

export interface OpcaoFiltro {
  valor: string;
  texto: string;
  contagem?: number;
}

interface Props {
  rotulo: string;
  /** Texto do campo vazio e da primeira opção, que limpa o filtro (ex.: "Todos os clientes"). */
  todos: string;
  ariaLabel: string;
  opcoes: OpcaoFiltro[];
  valor: string | null;
  onChange: (valor: string | null) => void;
  className?: string;
}

/** Quantas opções aparecem de uma vez: o resto fica acessível refinando a pesquisa. */
const LIMITE = 150;

/**
 * Filtro com pesquisa (combobox): mostra a opção escolhida e, ao digitar, lista só as opções que
 * contêm todas as palavras digitadas, sem diferenciar acento nem maiúscula. Setas escolhem, Enter
 * confirma, Esc fecha; o × limpa o filtro.
 */
export function FiltroPesquisavel({ rotulo, todos, ariaLabel, opcoes, valor, onChange, className }: Props) {
  const id = useId();
  const listaId = `${id}-lista`;
  const raiz = useRef<HTMLDivElement | null>(null);
  const campo = useRef<HTMLInputElement | null>(null);
  const [aberto, setAberto] = useState(false);
  const [pesquisa, setPesquisa] = useState('');
  const [destaque, setDestaque] = useState(0);

  const escolhida = useMemo(() => opcoes.find((opcao) => opcao.valor === valor) ?? null, [opcoes, valor]);

  const filtradas = useMemo(
    () => opcoes.filter((opcao) => combina(opcao.texto, pesquisa)),
    [opcoes, pesquisa],
  );
  const visiveis = filtradas.slice(0, LIMITE);
  // posição 0 é "todos"; as opções começam na 1
  const total = visiveis.length + 1;

  useEffect(() => {
    if (!aberto) return;
    const fora = (evento: MouseEvent) => {
      if (raiz.current && !raiz.current.contains(evento.target as Node)) fechar();
    };
    document.addEventListener('mousedown', fora);
    return () => document.removeEventListener('mousedown', fora);
  }, [aberto]);

  useEffect(() => {
    if (!aberto) return;
    document.getElementById(`${id}-op-${destaque}`)?.scrollIntoView({ block: 'nearest' });
  }, [aberto, destaque, id]);

  function abrir() {
    setPesquisa('');
    setDestaque(escolhida ? visiveisIndice(escolhida.valor) : 0);
    setAberto(true);
  }

  function fechar() {
    setAberto(false);
    setPesquisa('');
  }

  function visiveisIndice(alvo: string) {
    const indice = opcoes.findIndex((opcao) => opcao.valor === alvo);
    return indice >= 0 && indice < LIMITE ? indice + 1 : 0;
  }

  function escolher(posicao: number) {
    onChange(posicao === 0 ? null : (visiveis[posicao - 1]?.valor ?? null));
    fechar();
    campo.current?.blur();
  }

  function teclado(evento: React.KeyboardEvent<HTMLInputElement>) {
    if (evento.key === 'ArrowDown') {
      evento.preventDefault();
      if (!aberto) return abrir();
      setDestaque((atual) => Math.min(atual + 1, total - 1));
    } else if (evento.key === 'ArrowUp') {
      evento.preventDefault();
      setDestaque((atual) => Math.max(atual - 1, 0));
    } else if (evento.key === 'Enter') {
      if (!aberto) return;
      evento.preventDefault();
      escolher(destaque);
    } else if (evento.key === 'Escape') {
      if (aberto) {
        evento.preventDefault();
        fechar();
      }
    }
  }

  const textoCampo = aberto ? pesquisa : escolhida ? escolhida.texto : '';

  return (
    <div className={`filtro-pesquisa ${className ?? ''}`} ref={raiz}>
      <span className="filtro-pesquisa-rotulo">{rotulo}</span>
      <div className={`filtro-pesquisa-campo ${valor ? 'com-valor' : ''}`}>
        <input
          ref={campo}
          type="text"
          role="combobox"
          aria-label={ariaLabel}
          aria-expanded={aberto}
          aria-controls={listaId}
          aria-autocomplete="list"
          aria-activedescendant={aberto ? `${id}-op-${destaque}` : undefined}
          placeholder={aberto && escolhida ? escolhida.texto : todos}
          value={textoCampo}
          autoComplete="off"
          spellCheck={false}
          onFocus={abrir}
          onClick={() => !aberto && abrir()}
          onChange={(evento) => {
            setPesquisa(evento.target.value);
            setDestaque(evento.target.value.trim() ? 1 : 0);
            if (!aberto) setAberto(true);
          }}
          onKeyDown={teclado}
        />
        {valor && (
          <button
            type="button"
            className="filtro-pesquisa-limpar"
            aria-label={`Limpar filtro de ${rotulo.toLowerCase()}`}
            onMouseDown={(evento) => evento.preventDefault()}
            onClick={() => {
              onChange(null);
              fechar();
            }}
          >
            ×
          </button>
        )}
      </div>
      {aberto && (
        <ul className="filtro-pesquisa-lista" role="listbox" id={listaId} aria-label={ariaLabel}>
          <li
            id={`${id}-op-0`}
            role="option"
            aria-selected={valor === null}
            className={`${destaque === 0 ? 'destaque' : ''} filtro-pesquisa-todos`}
            onMouseDown={(evento) => evento.preventDefault()}
            onMouseEnter={() => setDestaque(0)}
            onClick={() => escolher(0)}
          >
            {todos}
          </li>
          {visiveis.map((opcao, indice) => (
            <li
              key={opcao.valor}
              id={`${id}-op-${indice + 1}`}
              role="option"
              aria-selected={opcao.valor === valor}
              className={destaque === indice + 1 ? 'destaque' : undefined}
              onMouseDown={(evento) => evento.preventDefault()}
              onMouseEnter={() => setDestaque(indice + 1)}
              onClick={() => escolher(indice + 1)}
            >
              <span className="filtro-pesquisa-texto">{opcao.texto}</span>
              {opcao.contagem !== undefined && <span className="filtro-pesquisa-conta">{opcao.contagem}</span>}
            </li>
          ))}
          {filtradas.length === 0 && <li className="filtro-pesquisa-vazio">Nada encontrado para “{pesquisa.trim()}”</li>}
          {filtradas.length > LIMITE && (
            <li className="filtro-pesquisa-vazio">
              Mostrando {LIMITE} de {filtradas.length}: digite mais para refinar
            </li>
          )}
        </ul>
      )}
    </div>
  );
}
