import { useEffect, useState, type FormEvent } from 'react';
import { api, type AnomaliaPrazos } from '../../api';
import { ETAPAS, type Etapa } from '../../anomalias/regras';
import { ROTULO_ETAPA } from '../../anomalias/rotulos';

/** Etapas que têm prazo (a etapa final não tem para onde avançar). */
const ETAPAS_COM_PRAZO: Etapa[] = ETAPAS.filter((e) => e !== 'boleto_enviado' && e !== 'encerrada');
const mensagem = (cause: unknown, padrao: string) => (cause instanceof Error ? cause.message : padrao);

type Campos = Record<string, string>;

const paraCampos = (p: AnomaliaPrazos): Campos => {
  const campos: Campos = { alerta_titulo_dias: String(p.alerta_titulo_dias) };
  for (const e of ETAPAS_COM_PRAZO) campos[e] = p[e] == null ? '' : String(p[e]);
  return campos;
};

/** Converte o texto digitado em número >= 0 (vazio = null); undefined quando inválido. */
const lerNumero = (texto: string): number | null | undefined => {
  const t = texto.trim().replace(',', '.');
  if (t === '') return null;
  const n = Number(t);
  return Number.isFinite(n) && n >= 0 ? n : undefined;
};

/** Edição dos prazos por etapa (horas) e dos dias de alerta do título. */
export function PrazosAnomalias({ onSalvo }: { onSalvo: (p: AnomaliaPrazos) => void }) {
  const [campos, setCampos] = useState<Campos | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);
  const [salvando, setSalvando] = useState(false);

  useEffect(() => {
    api
      .anomaliaPrazos()
      .then((p) => setCampos(paraCampos(p)))
      .catch((cause) => setErro(mensagem(cause, 'não consegui carregar os prazos')));
  }, []);

  const alterar = (chave: string, valor: string) => {
    setCampos((atual) => (atual ? { ...atual, [chave]: valor } : atual));
    setOk(null);
  };

  const salvar = async (event: FormEvent) => {
    event.preventDefault();
    if (!campos) return;
    const envio: Record<string, number | null> = {};
    for (const chave of [...ETAPAS_COM_PRAZO, 'alerta_titulo_dias']) {
      const n = lerNumero(campos[chave] ?? '');
      if (n === undefined) {
        setErro('Informe apenas números iguais ou maiores que zero.');
        return;
      }
      if (n === null && chave === 'alerta_titulo_dias') {
        setErro('Informe os dias do alerta de título.');
        return;
      }
      envio[chave] = n;
    }
    setSalvando(true);
    setErro(null);
    try {
      const salvo = await api.anomaliaPrazosSalvar(envio as Partial<AnomaliaPrazos>);
      setCampos(paraCampos(salvo));
      onSalvo(salvo);
      setOk('Prazos salvos.');
    } catch (cause) {
      setErro(mensagem(cause, 'não consegui salvar os prazos'));
    } finally {
      setSalvando(false);
    }
  };

  if (!campos) return erro ? <p className="alert" role="alert">{erro}</p> : <p className="hint">Carregando prazos…</p>;

  return (
    <form className="card anomalia-ficha anomalia-prazos" onSubmit={(event) => void salvar(event)}>
      <h3>Prazos por etapa</h3>
      <p className="hint">Horas que a anomalia pode ficar em cada etapa. Deixe vazio para não ter prazo.</p>
      <div className="anomalia-grade">
        {ETAPAS_COM_PRAZO.map((e) => (
          <label key={e}>
            <span>{ROTULO_ETAPA[e]} (horas)</span>
            <input
              type="number"
              min="0"
              step="any"
              inputMode="decimal"
              placeholder="sem prazo"
              value={campos[e]}
              onChange={(event) => alterar(e, event.target.value)}
            />
          </label>
        ))}
        <label>
          <span>Dias do alerta de título</span>
          <input
            type="number"
            min="0"
            step="any"
            inputMode="decimal"
            value={campos.alerta_titulo_dias}
            onChange={(event) => alterar('alerta_titulo_dias', event.target.value)}
          />
        </label>
      </div>
      {erro && <p className="alert" role="alert">{erro}</p>}
      {ok && <p className="hint" role="status">{ok}</p>}
      <div>
        <button type="submit" className="btn" disabled={salvando}>
          {salvando ? 'Salvando…' : 'Salvar prazos'}
        </button>
      </div>
    </form>
  );
}
