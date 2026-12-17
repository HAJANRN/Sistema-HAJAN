import { useEffect, useState } from 'react';
import { api } from '../../api';

type CeLida = Awaited<ReturnType<typeof api.anomaliaCesLidas>>[number];

const dataBr = (iso: string) => new Date(iso).toLocaleDateString('pt-BR');

/** CEs que o sistema leu nos e-mails; "sem anomalia" = a NF do assunto não está nas notas do Drive. */
export function CesLidas({ aoAbrir }: { aoAbrir: (id: number) => void }) {
  const [lista, setLista] = useState<CeLida[] | null>(null);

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

  if (!lista?.length) return null;
  return (
    <section className="card anomalia-bloco" aria-labelledby="ces-lidas-titulo">
      <h2 id="ces-lidas-titulo">CEs lidas dos e-mails</h2>
      <p className="hint">Números de CE que o sistema leu no Gmail. Os sem anomalia precisam ser cadastrados à mão.</p>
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
            {lista.map((v) => (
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
    </section>
  );
}
