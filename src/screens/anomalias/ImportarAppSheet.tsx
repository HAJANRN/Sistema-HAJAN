import { useState, type ChangeEvent } from 'react';
import { api, type ResumoImportacao } from '../../api';
import { usePodeGerir } from '../EditarCadastro';

const GRUPOS = [['criar', 'Criar'], ['completar', 'Completar'], ['ignorar', 'Ignorar']] as const;

/** Importa as CEs do AppSheet: escolhe o arquivo, confere a prévia e confirma. */
export function ImportarAppSheet({ aoMudar }: { aoMudar: () => void }) {
  const podeGerir = usePodeGerir();
  const [arquivo, setArquivo] = useState<File | null>(null);
  const [resumo, setResumo] = useState<ResumoImportacao | null>(null);
  const [aviso, setAviso] = useState('');
  const [ocupado, setOcupado] = useState(false);
  if (!podeGerir) return null;

  async function enviar(file: File, gravar: boolean) {
    setOcupado(true);
    setAviso('');
    try {
      const feito = await api.anomaliaImportarAppSheet(file, gravar);
      setResumo(feito);
      if (gravar) {
        setArquivo(null);
        setAviso(`Importadas: ${feito.criar.length} novas, ${feito.completar.length} completadas.`);
        aoMudar();
      }
    } catch (causa) {
      setResumo(null);
      setAviso(causa instanceof Error ? causa.message : 'não consegui importar');
    } finally {
      setOcupado(false);
    }
  }

  const escolher = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    setArquivo(file);
    void enviar(file, false);
  };

  return (
    <details className="card anom-ces">
      <summary>Importar do AppSheet</summary>
      <p>
        <input type="file" accept=".json,application/json" aria-label="Arquivo do AppSheet" disabled={ocupado} onChange={escolher} />
      </p>
      {aviso && <p role="status">{aviso}</p>}
      {resumo &&
        GRUPOS.map(([chave, rotulo]) => (
          <details key={chave}>
            <summary>
              {rotulo}: {resumo[chave].length}
            </summary>
            <ul>
              {resumo[chave].map((i, n) => (
                <li key={n}>
                  {[i.ce && `CE ${i.ce}`, `NF ${i.nf}`, i.cliente, i.motivo].filter(Boolean).join(' · ')}
                </li>
              ))}
            </ul>
          </details>
        ))}
      {arquivo && resumo && resumo.criar.length + resumo.completar.length > 0 && (
        <p>
          <button type="button" className="btn small" disabled={ocupado} onClick={() => void enviar(arquivo, true)}>
            Importar
          </button>
        </p>
      )}
    </details>
  );
}
