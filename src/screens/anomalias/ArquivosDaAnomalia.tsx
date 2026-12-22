import { useEffect, useState, type ChangeEvent } from 'react';
import { api, attachmentUrl, type AnomaliaArquivo } from '../../api';
import type { Attachment } from '../../types';

const tamanho = (bytes: number) =>
  bytes >= 1_048_576 ? `${(bytes / 1_048_576).toFixed(1).replace('.', ',')} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`;

const ACEITOS = '.pdf,.jpg,.jpeg,.png,.webp,.heic,.xls,.xlsx,.csv,.doc,.docx,.txt,.xml,.msg,.eml,.zip';

/** Arquivos da CE: os enviados aqui e os da entrega de Cargas de onde a anomalia nasceu. */
export function ArquivosDaAnomalia({ id, onNomes }: { id: number; onNomes: (nomes: string[]) => void }) {
  const [deCargas, setDeCargas] = useState<Attachment[]>([]);
  const [proprios, setProprios] = useState<AnomaliaArquivo[]>([]);
  const [aviso, setAviso] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);
  const [versao, setVersao] = useState(0);

  useEffect(() => {
    let vivo = true;
    api
      .anomaliaArquivos(id)
      .then((r) => {
        if (!vivo) return;
        setDeCargas(r.arquivos);
        setProprios(r.proprios);
        // o resumo em PDF é interno: não vai para a JBS
        onNomes([...r.arquivos.filter((a) => a.kind !== 'resumo'), ...r.proprios].map((a) => a.name));
      })
      .catch(() => vivo && setAviso('Não consegui carregar os arquivos.'));
    return () => {
      vivo = false;
    };
  }, [id, versao, onNomes]);

  async function enviar(event: ChangeEvent<HTMLInputElement>) {
    const escolhidos = Array.from(event.target.files ?? []);
    event.target.value = '';
    setEnviando(true);
    setAviso(null);
    const falhas: string[] = [];
    for (const file of escolhidos) {
      try {
        await api.anomaliaAnexar(id, file);
      } catch (cause) {
        falhas.push(`${file.name}: ${cause instanceof Error ? cause.message : 'não enviou'}`);
      }
    }
    setAviso(falhas.length ? falhas.join(' · ') : null);
    setEnviando(false);
    setVersao((v) => v + 1);
  }

  async function excluir(item: AnomaliaArquivo) {
    if (!window.confirm(`Excluir "${item.name}" desta anomalia?`)) return;
    setAviso(null);
    try {
      await api.anomaliaExcluirArquivo(id, item.id);
    } catch (cause) {
      setAviso(cause instanceof Error ? cause.message : 'não consegui excluir o arquivo');
    }
    setVersao((v) => v + 1);
  }

  return (
    <div className="attachments">
      <span className="field-label">Arquivos</span>
      <div className="attach-actions">
        <label className="btn ghost small file-btn">
          {enviando ? 'Enviando…' : 'Anexar arquivos'}
          <input type="file" multiple accept={ACEITOS} disabled={enviando} onChange={(e) => void enviar(e)} />
        </label>
      </div>
      {aviso && <p className="attach-error" role="alert">{aviso}</p>}
      <ul className="anomalia-arquivos">
        {deCargas.map((a) => (
          <li key={a.id}>
            <a href={attachmentUrl(a.id)} target="_blank" rel="noreferrer">
              {a.name}
            </a>
            <small>{a.kind === 'resumo' ? 'Resumo' : 'de Cargas'}</small>
          </li>
        ))}
        {proprios.map((a) => (
          <li key={a.id}>
            <a href={`/api/anomalias/${id}/arquivos/${a.id}`} target="_blank" rel="noreferrer">
              {a.name}
            </a>
            <small>{tamanho(a.bytes)}</small>
            <button type="button" className="link-btn" onClick={() => void excluir(a)}>
              excluir
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
