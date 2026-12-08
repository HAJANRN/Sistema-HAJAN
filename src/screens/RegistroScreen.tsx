import { useCallback, useEffect, useRef, useState } from 'react';
import { api, type RegistroAtividade } from '../api';
import { NOME_EQUIPE } from '../acessos';

const INTERVALO_MS = 5000;
const MAX_NA_TELA = 1000;

const ACAO: Record<string, string> = { POST: 'Enviou', PUT: 'Salvou', PATCH: 'Alterou', DELETE: 'Apagou', GET: 'Abriu' };

const quando = (iso: string) =>
  new Date(iso).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' });

const nomeEquipe = (papel: string) => NOME_EQUIPE[papel as keyof typeof NOME_EQUIPE] ?? 'Sem login';

/** O que o caminho da API significa, em palavras. */
function descrever(item: RegistroAtividade): string {
  const c = item.caminho.replace(/^\/api/, '');
  if (c === '/entrada' || c === '/entrada-firebase') return item.status < 300 ? 'Entrou no sistema' : 'Tentou entrar (recusado)';
  if (c === '/saida') return 'Saiu do sistema';
  if (c === '/minha-senha') return 'Trocou a própria senha';
  return `${ACAO[item.metodo] ?? item.metodo} ${c}`;
}

/** Registro de atividade para a TI: o mais novo em cima, atualizando sozinho. */
export function RegistroScreen() {
  const [itens, setItens] = useState<RegistroAtividade[]>([]);
  const [equipe, setEquipe] = useState('');
  const [texto, setTexto] = useState('');
  const [pausado, setPausado] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [carregandoMais, setCarregandoMais] = useState(false);
  const ultimo = useRef(0);

  const filtro = { equipe, texto: texto.trim() };

  // Filtro mudou: recomeça a lista.
  useEffect(() => {
    let ativo = true;
    const tempo = window.setTimeout(async () => {
      try {
        const { itens: novos } = await api.registro({ equipe, texto: texto.trim() });
        if (!ativo) return;
        setItens(novos);
        ultimo.current = novos[0]?.id ?? 0;
        setErro(null);
      } catch (cause) {
        if (ativo) setErro(cause instanceof Error ? cause.message : 'Não consegui carregar o registro.');
      }
    }, 300);
    return () => {
      ativo = false;
      window.clearTimeout(tempo);
    };
  }, [equipe, texto]);

  const buscarNovos = useCallback(async () => {
    try {
      const { itens: novos } = await api.registro({ equipe, texto: texto.trim(), depois: ultimo.current });
      if (novos.length) {
        ultimo.current = novos[0].id;
        setItens((atual) => [...novos, ...atual].slice(0, MAX_NA_TELA));
      }
      setErro(null);
    } catch (cause) {
      setErro(cause instanceof Error ? cause.message : 'Não consegui atualizar o registro.');
    }
  }, [equipe, texto]);

  useEffect(() => {
    if (pausado) return;
    const relogio = window.setInterval(() => void buscarNovos(), INTERVALO_MS);
    return () => window.clearInterval(relogio);
  }, [pausado, buscarNovos]);

  const carregarMais = async () => {
    const maisAntigo = itens[itens.length - 1]?.id;
    if (!maisAntigo) return;
    setCarregandoMais(true);
    try {
      const { itens: antigos } = await api.registro({ ...filtro, antes: maisAntigo });
      setItens((atual) => [...atual, ...antigos]);
    } catch (cause) {
      setErro(cause instanceof Error ? cause.message : 'Não consegui carregar mais.');
    } finally {
      setCarregandoMais(false);
    }
  };

  return (
    <section className="registro">
      <div className="registro-filtros">
        <input type="search" placeholder="Buscar por usuário, tela ou IP" value={texto} onChange={(e) => setTexto(e.target.value)} />
        <select value={equipe} onChange={(e) => setEquipe(e.target.value)} aria-label="Equipe">
          <option value="">Todas as equipes</option>
          {Object.entries(NOME_EQUIPE).map(([valor, nome]) => (
            <option key={valor} value={valor}>
              {nome}
            </option>
          ))}
          <option value="operacao">Sem login</option>
        </select>
        <button type="button" className={`btn small${pausado ? '' : ' ghost'}`} onClick={() => setPausado((p) => !p)}>
          {pausado ? 'Retomar' : 'Pausar'}
        </button>
        <span className={`registro-vivo${pausado ? '' : ' ativo'}`}>{pausado ? 'Pausado' : 'Ao vivo'}</span>
      </div>

      {erro && (
        <p className="alert" role="alert">
          {erro}
        </p>
      )}

      <div className="card registro-lista">
        <table>
          <thead>
            <tr>
              <th>Quando</th>
              <th>Quem</th>
              <th>Equipe</th>
              <th>O que fez</th>
              <th>Resultado</th>
              <th>IP</th>
            </tr>
          </thead>
          <tbody>
            {itens.map((item) => (
              <tr key={item.id} className={item.status >= 400 ? 'falha' : ''}>
                <td className="mono">{quando(item.quando)}</td>
                <td>{item.quem}</td>
                <td>{nomeEquipe(item.papel)}</td>
                <td>{descrever(item)}</td>
                <td>
                  <span className={`registro-status ${item.status >= 400 ? 'erro' : 'ok'}`}>{item.status}</span>
                </td>
                <td className="mono">{item.ip ?? '—'}</td>
              </tr>
            ))}
            {itens.length === 0 && (
              <tr>
                <td colSpan={6} className="usuarios-vazio">
                  Nada registrado.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      {itens.length >= 200 && (
        <button type="button" className="btn ghost" onClick={() => void carregarMais()} disabled={carregandoMais}>
          {carregandoMais ? 'Carregando…' : 'Carregar mais antigos'}
        </button>
      )}
    </section>
  );
}
