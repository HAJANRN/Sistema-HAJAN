import { useCallback, useEffect, useState } from 'react';
import { Mail, RefreshCw } from 'lucide-react';
import { request } from '../api';

interface Tipo {
  tipo: string;
  nome: string;
  ultimoOk: string | null;
  ultimaTentativa: string | null;
  resultado: 'ok' | 'ignorado' | 'erro' | null;
  erro: string | null;
  diasSemChegar: number | null;
  atrasado: boolean;
}

interface Estado {
  ligado: boolean;
  ultimaVerificacao: string | null;
  ultimoErro: string | null;
  tipos: Tipo[];
}

const quando = (iso: string | null) =>
  iso ? new Date(iso).toLocaleString('pt-BR', { timeZone: 'America/Fortaleza', dateStyle: 'short', timeStyle: 'short' }) : '—';

const situacao = (t: Tipo) => {
  if (t.resultado === 'erro') return { texto: 'Recusado', classe: 'erro' };
  if (t.atrasado) return { texto: t.diasSemChegar === null ? 'Nunca chegou' : `Sem arquivo novo há ${t.diasSemChegar} dias`, classe: 'atraso' };
  return { texto: 'Em dia', classe: 'ok' };
};

/** Arquivos que o servidor busca sozinho no Gmail: o que chegou, o que falhou e o botão para verificar agora. */
export function EntradasEmail() {
  const [estado, setEstado] = useState<Estado | null>(null);
  const [erro, setErro] = useState('');
  const [verificando, setVerificando] = useState(false);

  const carregar = useCallback(
    () =>
      request<Estado>('/api/gestao/entradas-email')
        .then((corpo) => {
          setEstado(corpo);
          setErro('');
        })
        .catch((causa) => setErro(causa instanceof Error ? causa.message : 'Não consegui ler as entradas do e-mail.')),
    [],
  );

  useEffect(() => {
    void carregar();
  }, [carregar]);

  const verificar = async () => {
    setVerificando(true);
    try {
      setEstado(await request<Estado>('/api/gestao/entradas-email/verificar', { method: 'POST' }));
      setErro('');
    } catch (causa) {
      setErro(causa instanceof Error ? causa.message : 'Não consegui verificar o e-mail agora.');
    } finally {
      setVerificando(false);
    }
  };

  if (!estado) return erro ? <p className="session-error" role="alert">{erro}</p> : <p className="hint">Lendo as entradas do e-mail…</p>;

  return (
    <section className="entradas-email uso-disco" aria-label="Arquivos que chegam pelo e-mail">
      <header>
        <Mail size={18} aria-hidden="true" />
        <div>
          <h3>Arquivos do e-mail</h3>
          <p>
            {estado.ligado ? `Última verificação: ${quando(estado.ultimaVerificacao)}` : 'Desligado: faltam usuário e senha de app do Gmail no servidor.'}
          </p>
        </div>
        <button type="button" className="secondary" onClick={() => void verificar()} disabled={verificando || !estado.ligado}>
          <RefreshCw size={14} aria-hidden="true" /> {verificando ? 'Verificando…' : 'Verificar agora'}
        </button>
      </header>
      {estado.ultimoErro && <p className="session-error" role="alert">{estado.ultimoErro}</p>}
      {erro && <p className="session-error" role="alert">{erro}</p>}
      <table>
        <thead>
          <tr>
            <th>Arquivo</th>
            <th>Último que entrou</th>
            <th>Última tentativa</th>
            <th>Situação</th>
          </tr>
        </thead>
        <tbody>
          {estado.tipos.map((t) => {
            const s = situacao(t);
            return (
              <tr key={t.tipo}>
                <td>{t.nome}</td>
                <td>{quando(t.ultimoOk)}</td>
                <td>{quando(t.ultimaTentativa)}</td>
                <td>
                  <span className={`entrada-selo ${s.classe}`}>{s.texto}</span>
                  {t.resultado === 'erro' && t.erro && <small>{t.erro}</small>}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </section>
  );
}
