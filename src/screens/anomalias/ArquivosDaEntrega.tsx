import { useEffect, useState } from 'react';
import { api, attachmentUrl } from '../../api';
import type { Attachment } from '../../types';

const tamanho = (bytes: number) =>
  bytes >= 1_048_576 ? `${(bytes / 1_048_576).toFixed(1).replace('.', ',')} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`;

/** Arquivos da entrega de Cargas de onde a anomalia nasceu; some quando a anomalia não veio de uma entrega. */
export function ArquivosDaEntrega({ id }: { id: number }) {
  const [arquivos, setArquivos] = useState<Attachment[]>([]);

  useEffect(() => {
    let vivo = true;
    api
      .anomaliaArquivos(id)
      .then((r) => vivo && setArquivos(r.arquivos))
      .catch(() => vivo && setArquivos([]));
    return () => {
      vivo = false;
    };
  }, [id]);

  if (arquivos.length === 0) return null;
  return (
    <section className="card anomalia-bloco" aria-labelledby="anomalia-arquivos-titulo">
      <h3 id="anomalia-arquivos-titulo">Arquivos da entrega</h3>
      <ul className="anomalia-arquivos">
        {arquivos.map((a) => (
          <li key={a.id}>
            <a href={attachmentUrl(a.id)} target="_blank" rel="noreferrer">
              {a.name}
            </a>
            <small>{a.kind === 'resumo' ? 'Resumo' : tamanho(a.bytes)}</small>
          </li>
        ))}
      </ul>
    </section>
  );
}
