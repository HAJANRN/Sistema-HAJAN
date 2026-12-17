import { useEffect, useState } from 'react';
import { HardDrive } from 'lucide-react';
import { request } from '../api';

interface Uso {
  volume: { total: number; livre: number } | null;
  pastaDeDados: number;
  banco: number;
  wal: number;
  backups: { total: number; quantidade: number; lista: { nome: string; bytes: number; em: string }[] };
  outros: number;
  tabelas: { tabela: string; bytes: number; registros: number | null }[];
}

const tamanho = (bytes: number) => {
  if (bytes >= 1024 ** 3) return `${(bytes / 1024 ** 3).toFixed(2)} GB`;
  if (bytes >= 1024 ** 2) return `${(bytes / 1024 ** 2).toFixed(1)} MB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
};

/** Onde o disco do servidor está sendo gasto (só leitura): serve para decidir a limpeza. */
export function UsoDoDisco() {
  const [uso, setUso] = useState<Uso | null>(null);
  const [erro, setErro] = useState('');

  useEffect(() => {
    request<Uso>('/api/gestao/uso-do-disco')
      .then(setUso)
      .catch((causa) => setErro(causa instanceof Error ? causa.message : 'Não consegui medir o disco.'));
  }, []);

  if (erro) return <p className="session-error" role="alert">{erro}</p>;
  if (!uso) return <p className="hint">Medindo o disco…</p>;

  const usado = uso.volume ? uso.volume.total - uso.volume.livre : uso.pastaDeDados;
  const partes: [string, number][] = [
    ['Banco de dados', uso.banco + uso.wal],
    [`Backups (${uso.backups.quantidade})`, uso.backups.total],
    ['Outros arquivos', uso.outros],
  ];
  const base = Math.max(1, uso.pastaDeDados);

  return (
    <section className="uso-disco" aria-label="Uso do disco">
      <header>
        <HardDrive size={18} aria-hidden="true" />
        <div>
          <h3>Uso do disco</h3>
          <p>
            {uso.volume
              ? `${tamanho(usado)} de ${tamanho(uso.volume.total)} usados (${Math.round((usado / uso.volume.total) * 100)}%) · pasta de dados: ${tamanho(uso.pastaDeDados)}`
              : `Pasta de dados: ${tamanho(uso.pastaDeDados)}`}
          </p>
        </div>
      </header>
      <ul className="uso-disco-partes">
        {partes.map(([nome, bytes]) => (
          <li key={nome}>
            <span>{nome}</span>
            <strong>{tamanho(bytes)}</strong>
            <i style={{ width: `${Math.max(2, Math.round((bytes / base) * 100))}%` }} aria-hidden="true" />
          </li>
        ))}
      </ul>
      <details>
        <summary>Tabelas do banco (maiores primeiro)</summary>
        <table>
          <tbody>
            {uso.tabelas.map((t) => (
              <tr key={t.tabela}>
                <td>{t.tabela}</td>
                <td>{t.registros ?? '-'} registros</td>
                <td>{tamanho(t.bytes)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
      <details>
        <summary>Backups guardados</summary>
        <table>
          <tbody>
            {uso.backups.lista.map((b) => (
              <tr key={b.nome}>
                <td>{b.nome}</td>
                <td>{new Date(b.em).toLocaleString('pt-BR', { timeZone: 'America/Fortaleza', dateStyle: 'short', timeStyle: 'short' })}</td>
                <td>{tamanho(b.bytes)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </section>
  );
}
