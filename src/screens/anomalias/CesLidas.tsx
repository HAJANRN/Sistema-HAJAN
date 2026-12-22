import { useEffect, useState } from 'react';
import { api, type VarreduraCes } from '../../api';
import { usePodeGerir } from '../EditarCadastro';

type CeLida = Awaited<ReturnType<typeof api.anomaliaCesLidas>>[number];

const dataBr = (iso: string) => new Date(iso).toLocaleDateString('pt-BR');

/** CEs que o sistema leu nos e-mails; "sem anomalia" = a NF do assunto não está nas notas do Drive. */
export function CesLidas({ aoAbrir, aoMudar }: { aoAbrir: (id: number) => void; aoMudar: () => void }) {
  const [lista, setLista] = useState<CeLida[] | null>(null);
  const podeGerir = usePodeGerir();
  const [varredura, setVarredura] = useState<VarreduraCes | null>(null);
  const [falhou, setFalhou] = useState('');

  useEffect(() => {
    let ativo = true;
    api
      .anomaliaCesLidas()
      .then((v) => ativo && setLista(v))
      .catch(() => ativo && setLista([]));
    return () => {
      ativo = false;
    };
  }, []);

  // enquanto a varredura roda, a tela confere o andamento e recarrega a lista no fim
  useEffect(() => {
    if (!varredura?.rodando) return undefined;
    const timer = setInterval(() => {
      api
        .anomaliaVarreduraCes()
        .then((v) => {
          setVarredura(v);
          if (!v.rodando) {
            void api.anomaliaCesLidas().then(setLista);
            aoMudar();
          }
        })
        .catch(() => setFalhou('Não consegui conferir a varredura.'));
    }, 4000);
    return () => clearInterval(timer);
  }, [varredura?.rodando]);

  const iniciar = () => {
    setFalhou('');
    api.anomaliaIniciarVarreduraCes().then(setVarredura).catch((erro: Error) => setFalhou(erro.message));
  };

  if (!lista?.length && !podeGerir) return null;
  return (
    <details className="card anom-ces">
      <summary>CEs lidas dos e-mails{lista?.length ? ` (${lista.length})` : ''}</summary>
      {podeGerir && (
        <p>
          <button type="button" className="btn small" disabled={varredura?.rodando} onClick={iniciar}>
            {varredura?.rodando ? 'Lendo os e-mails…' : 'Ler CEs dos últimos 60 dias'}
          </button>{' '}
          {varredura && !varredura.rodando && varredura.terminouEm && !varredura.erro && (
            <span role="status">
              {varredura.lidas} e-mails lidos · {varredura.avancadas} anomalias avançadas pelo RA e pelo AP
            </span>
          )}
          {(varredura?.erro || falhou) && <span role="alert">{varredura?.erro || falhou}</span>}
        </p>
      )}
      {Boolean(lista?.length) && (
      <div className="tabela-rolagem">
        <table className="anomalia-itens">
          <thead>
            <tr>
              <th>CE</th>
              <th>Lida em</th>
              <th>Anomalia</th>
              <th>E-mail</th>
            </tr>
          </thead>
          <tbody>
            {(lista ?? []).map((v) => (
              <tr key={v.ce}>
                <td>{v.ce}</td>
                <td>{dataBr(v.vistoEm)}</td>
                <td>
                  {v.anomalias.length === 0
                    ? `sem anomalia${v.motivo ? ` — ${v.motivo}` : ''}`
                    : v.anomalias.map((a) => (
                        <button key={a.id} type="button" className="btn ghost small" onClick={() => aoAbrir(a.id)}>
                          NF {a.nf}
                        </button>
                      ))}
                </td>
                <td>{v.assunto}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      )}
    </details>
  );
}
