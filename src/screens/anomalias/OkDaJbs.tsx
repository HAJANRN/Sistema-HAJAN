import { useEffect, useState } from 'react';
import { api } from '../../api';
import type { Anomalia } from '../../anomalias/regras';

type Props = {
  anomalia: Anomalia;
  onSalva: (a: Anomalia) => void;
};

const MS_POR_HORA = 3_600_000;
const quando = (iso: string) => new Date(iso).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo', dateStyle: 'short', timeStyle: 'short' });

/** Ok da JBS na etapa "Aviso": mostra se chegou (o leitor do Gmail marca sozinho) e deixa marcar ou desfazer à mão. */
export function OkDaJbs({ anomalia, onSalva }: Props) {
  const [prazoHoras, setPrazoHoras] = useState<number | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState<string | null>(null);

  useEffect(() => {
    let ativo = true;
    api
      .anomaliaPrazos()
      .then((p) => ativo && setPrazoHoras(p.aviso ?? null))
      .catch(() => undefined);
    return () => {
      ativo = false;
    };
  }, []);

  if (anomalia.etapa !== 'aviso') return null;
  const ok = anomalia.ok_jbs_em?.trim() ?? '';
  const horas = (Date.now() - new Date(anomalia.criado_em).getTime()) / MS_POR_HORA;
  const vencido = !ok && prazoHoras !== null && prazoHoras > 0 && horas >= prazoHoras;

  async function gravar(valor: string) {
    setOcupado(true);
    setErro(null);
    try {
      onSalva(await api.anomaliaSalvar(anomalia.id, { ok_jbs_em: valor }));
    } catch (cause) {
      setErro(cause instanceof Error ? cause.message : 'não consegui gravar o ok da JBS');
    } finally {
      setOcupado(false);
    }
  }

  return (
    <div className="card anomalia-bloco" role="status">
      {ok ? (
        <p>
          <strong>Ok da JBS recebido</strong> em {quando(ok)}. Já pode fazer a CE.
        </p>
      ) : (
        <p>
          <strong>Aguardando o ok da JBS</strong>
          {prazoHoras ? ` (prazo de ${prazoHoras} h)` : ''}.{' '}
          {vencido ? 'Passou do prazo: pode mandar a CE com a observação de que o ok não chegou.' : 'A CE só sai depois do ok.'}
        </p>
      )}
      <button type="button" className="btn ghost small" disabled={ocupado} onClick={() => void gravar(ok ? '' : new Date().toISOString())}>
        {ok ? 'Desfazer ok' : 'Marcar ok recebido'}
      </button>
      {erro && (
        <p className="alert" role="alert">
          {erro}
        </p>
      )}
    </div>
  );
}
