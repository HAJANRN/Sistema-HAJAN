import { useEffect, useRef, useState } from 'react';
import { api, type AnomaliaNotaBusca } from '../../api';
import { camposFaltando } from '../../anomalias/fila';
import { daNota, deAnomalia, fichaVazia, numeroParaCalculo, paraEnvio, primeiroNumeroInvalido, rascunho, type FichaForm } from '../../anomalias/formulario';
import { dataHoraBr, emAndamento, ROTULO_ETAPA } from '../../anomalias/rotulos';
import { diferencaAprovado, ETAPAS, percentualQuebra, proximaEtapa, quebraTolerada, TIPOS, type Anomalia } from '../../anomalias/regras';
import { fmtMoney } from '../../utils';
import { ArquivosDaEntrega } from './ArquivosDaEntrega';
import { CancelarDialogo } from './CancelarDialogo';
import { CeAnomalia, type CePendente } from './CeAnomalia';
import { OkDaJbs } from './OkDaJbs';

interface Props {
  /** null abre a ficha em branco para uma nova anomalia. */
  id: number | null;
  onVoltar: () => void;
  /** Avisa a lista que algo foi gravado, para recarregar. */
  onMudou: () => void;
  rotuloVoltar?: string;
  /** Abre já na parte da CE. */
  irParaCe?: boolean;
}

const MIN_BUSCA_NF = 2;
const ROTULO_CAMPO: Partial<Record<keyof FichaForm, string>> = {
  ce: 'CE',
  ra: 'RA',
  ap: 'AP',
  valor_pedido: 'Valor pedido',
  valor_aprovado: 'Valor aprovado',
  vencimento_titulo: 'Vencimento do título',
};
const mensagem = (cause: unknown, padrao: string) => (cause instanceof Error ? cause.message : padrao);

/** Ficha de uma anomalia: dados, cálculos ao vivo, linha do tempo e ações de etapa. */
export function FichaAnomalia({ id, onVoltar, onMudou, rotuloVoltar, irParaCe }: Props) {
  const [atual, setAtual] = useState<Anomalia | null>(null);
  const [form, setForm] = useState<FichaForm>(fichaVazia);
  const [carregando, setCarregando] = useState(id !== null);
  const [erro, setErro] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const [cancelando, setCancelando] = useState(false);
  const [sugestoes, setSugestoes] = useState<AnomaliaNotaBusca[]>([]);
  const [nfEscolhida, setNfEscolhida] = useState('');

  /** CE e RA também estão na ficha: copia só esses dois para não desfazer edições em aberto. */
  function ceGravada(salva: Anomalia) {
    setAtual(salva);
    setForm((f) => ({ ...f, ce: salva.ce, ra: salva.ra }));
    onMudou();
  }

  useEffect(() => {
    if (id === null) return;
    let ativo = true;
    api
      .anomalia(id)
      .then((a) => {
        if (!ativo) return;
        setAtual(a);
        setForm(deAnomalia(a));
        setCarregando(false);
      })
      .catch((cause) => {
        if (!ativo) return;
        setErro(mensagem(cause, 'não consegui abrir a anomalia'));
        setCarregando(false);
      });
    return () => {
      ativo = false;
    };
  }, [id]);

  const blocoCe = useRef<HTMLDivElement>(null);
  const cePendente = useRef<CePendente | null>(null);
  const carregada = atual !== null;
  useEffect(() => {
    if (irParaCe && carregada) blocoCe.current?.scrollIntoView({ block: 'start' });
  }, [irParaCe, carregada]);

  // Sugestões de NF só na criação; digitação livre continua valendo.
  useEffect(() => {
    const busca = form.nf.trim();
    if (atual || busca.length < MIN_BUSCA_NF || busca === nfEscolhida) {
      setSugestoes([]);
      return;
    }
    const controle = new AbortController();
    const espera = window.setTimeout(() => {
      api
        .anomaliaNotas(busca, controle.signal)
        .then((notas) => {
          if (!controle.signal.aborted) setSugestoes(notas);
        })
        .catch(() => {
          if (!controle.signal.aborted) setSugestoes([]);
        });
    }, 250);
    return () => {
      window.clearTimeout(espera);
      controle.abort();
    };
  }, [form.nf, atual, nfEscolhida]);

  const mudar = (campo: keyof FichaForm, valor: string) => setForm((f) => ({ ...f, [campo]: valor }));
  const faltando = atual ? camposFaltando(atual.etapa, form) : [];
  const focar = (nome: keyof FichaForm) => {
    const alvo = document.querySelector<HTMLInputElement>(`.anomalia-ficha [name="${nome}"]`);
    alvo?.scrollIntoView({ block: 'center' });
    alvo?.focus({ preventScroll: true });
  };
  const campo = (nome: keyof FichaForm) => ({
    name: nome,
    className: faltando.includes(nome) ? 'anom-agora' : undefined,
    value: form[nome],
    onChange: (event: React.ChangeEvent<HTMLInputElement>) => mudar(nome, event.target.value),
  });

  const escolherNota = (nota: AnomaliaNotaBusca) => {
    setNfEscolhida(nota.numero);
    setSugestoes([]);
    setForm((f) => ({
      ...f,
      nf: nota.numero,
      chave_nf: nota.chave,
      cliente: nota.destinatario ?? f.cliente,
      planta: nota.inst_filial ?? f.planta,
      placa: nota.placa ?? f.placa,
      ...daNota(nota),
    }));
  };

  const aplicar = (a: Anomalia) => {
    setAtual(a);
    setForm(deAnomalia(a));
    onMudou();
  };

  const salvar = async (comCe = false): Promise<Anomalia | null> => {
    if (!atual && !form.chave_nf) {
      setErro('Escolha a NF na lista de notas do banco.');
      return null;
    }
    const invalido = primeiroNumeroInvalido(form);
    if (invalido) {
      setErro(invalido);
      return null;
    }
    setErro(null);
    try {
      if (!atual) return await api.anomaliaCriar(paraEnvio(form, true));
      const envio = paraEnvio(form, false);
      const ce = cePendente.current;
      // a CE editada (ou a que vai ser enviada) vai no mesmo pedido; CE e RA mexidos em cima valem sobre a sugestão de baixo
      if (ce && (ce.editado || comCe)) {
        const emCima = { ...(form.ce !== atual.ce ? { ce: form.ce } : {}), ...(form.ra !== atual.ra ? { ra: form.ra } : {}) };
        Object.assign(envio, ce.dados, emCima);
      }
      const { ceRepetida = [], ...salva } = await api.anomaliaSalvar(atual.id, envio);
      if (ceRepetida.length) setErro(`Atenção: o número ${salva.ce} já está na NF ${ceRepetida.join(', ')}.`);
      return salva;
    } catch (cause) {
      setErro(mensagem(cause, 'não consegui salvar a anomalia'));
      return null;
    }
  };

  const aoSalvar = async (event: React.FormEvent) => {
    event.preventDefault();
    if (ocupado) return;
    setOcupado(true);
    setAviso(null);
    const salva = await salvar();
    if (salva) {
      aplicar(salva);
      setAviso('Anomalia salva.');
    }
    setOcupado(false);
  };

  const avancar = async () => {
    if (!atual || ocupado) return;
    setOcupado(true);
    setAviso(null);
    const salva = await salvar(atual.etapa === 'aviso');
    if (salva) {
      try {
        aplicar(await api.anomaliaAvancar(salva.id));
        setAviso('Etapa avançada.');
      } catch (cause) {
        aplicar(salva);
        setErro(mensagem(cause, 'não consegui avançar a etapa'));
      }
    }
    setOcupado(false);
  };

  const cancelar = async (motivo: string): Promise<string | null> => {
    if (!atual) return 'Salve a anomalia antes de cancelar.';
    try {
      aplicar(await api.anomaliaCancelar(atual.id, motivo));
      setCancelando(false);
      setAviso('Anomalia cancelada.');
      return null;
    } catch (cause) {
      return mensagem(cause, 'não consegui cancelar a anomalia');
    }
  };

  if (carregando) return <p className="hint">Carregando anomalia…</p>;

  if (id !== null && !atual) {
    return (
      <div className="card">
        <p className="alert" role="alert">
          {erro ?? 'não consegui abrir a anomalia'}
        </p>
        <div className="emissor-acoes">
          <button type="button" className="btn ghost" onClick={onVoltar}>
            {rotuloVoltar ?? 'Voltar para a lista'}
          </button>
        </div>
      </div>
    );
  }

  const pct = percentualQuebra(numeroParaCalculo(form.peso_faturado) ?? 0, numeroParaCalculo(form.peso_faltante) ?? 0);
  const faltante = numeroParaCalculo(form.peso_faltante);
  const pctCalculado = numeroParaCalculo(form.peso_faturado) !== null && faltante !== null ? pct : null;
  // Arredonda em 2 casas, mas abaixo de 1% nunca mostra "1%" ao lado de "tolerado (abaixo de 1%)".
  const pctValido =
    pctCalculado === null
      ? null
      : pctCalculado < 1
        ? Math.min(Math.round(pctCalculado * 100) / 100, 0.99)
        : Math.round(pctCalculado * 100) / 100;
  const diferenca = diferencaAprovado(rascunho(form, atual));
  const proxima = atual ? proximaEtapa(atual.etapa) : null;

  return (
    <>
    <form className="vendas-form anomalia-ficha" onSubmit={(event) => void aoSalvar(event)}>
      <div className="card vendas-titulo">
        <h2>{atual ? `Anomalia da NF ${atual.nf}` : 'Nova anomalia'}</h2>
        {atual && <span className={`anomalia-selo etapa-${atual.etapa}`}>{ROTULO_ETAPA[atual.etapa]}</span>}
      </div>

      {atual && (
        <ol className="anom-passos" aria-label="Linha do tempo">
          {ETAPAS.map((etapa) => (
            <li key={etapa} className={atual.datas[etapa] ? 'feita' : ''} aria-current={atual.etapa === etapa ? 'step' : undefined}>
              <span>{ROTULO_ETAPA[etapa]}</span>
              <time>{dataHoraBr(atual.datas[etapa]) || '—'}</time>
            </li>
          ))}
        </ol>
      )}
      {faltando.length > 0 && (
        <p className="anom-falta">
          Falta preencher:
          {faltando.map((nome) => (
            <button key={nome} type="button" onClick={() => focar(nome)}>
              {ROTULO_CAMPO[nome]}
            </button>
          ))}
        </p>
      )}
      {atual?.etapa === 'cancelada' && (
        <p className="hint anomalia-motivo" role="status">
          Cancelada. Motivo: {atual.motivo_cancelamento}
        </p>
      )}

      {atual && <OkDaJbs key={`${atual.id}-${atual.ok_jbs_em ?? ''}`} anomalia={atual} onSalva={ceGravada} />}

      {erro && (
        <p className="alert" role="alert">
          {erro}
        </p>
      )}
      {aviso && (
        <p className="hint vendas-aviso" role="status">
          {aviso}
        </p>
      )}

      <fieldset className="card anomalia-bloco" disabled={ocupado}>
        <legend>Nota fiscal</legend>
        <div className="anomalia-grade">
          <div className="anomalia-nf">
            <label htmlFor="anomalia-nf-campo">NF (número)</label>
            <input
              id="anomalia-nf-campo"
              value={form.nf}
              onChange={(event) => {
                const digitado = event.target.value;
                // Editou o número depois de escolher uma nota: a chave antiga não vale mais.
                setForm((f) => ({ ...f, nf: digitado, chave_nf: digitado === nfEscolhida ? f.chave_nf : '' }));
              }}
              required autoComplete="off" readOnly={Boolean(atual)} />
            {sugestoes.length > 0 && (
              <ul className="anomalia-sugestoes" aria-label="Notas encontradas">
                {sugestoes.map((nota) => (
                  <li key={nota.chave}>
                    <button type="button" className="btn ghost small" onClick={() => escolherNota(nota)}>
                      NF {nota.numero} — {nota.destinatario ?? 'sem destinatário'}
                      {nota.valor !== null ? ` — ${fmtMoney(nota.valor)}` : ''}
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
          <label>
            <span>Cliente</span>
            <input value={form.cliente} readOnly placeholder="vem da NF escolhida" />
          </label>
          <label>
            <span>Tipo de anomalia</span>
            <select value={form.tipo} onChange={(event) => mudar('tipo', event.target.value)}>
              {TIPOS.map((t) => (
                <option key={t.valor} value={t.valor}>
                  {t.rotulo}
                </option>
              ))}
            </select>
          </label>
        </div>
      </fieldset>

      <fieldset className="card anomalia-bloco" disabled={ocupado}>
        <legend>Pesos e valores</legend>
        <div className="anomalia-grade">
          <label>
            <span>Peso faturado (kg)</span>
            <input {...campo('peso_faturado')} inputMode="decimal" />
          </label>
          <label>
            <span>Peso faltante (kg)</span>
            <input {...campo('peso_faltante')} inputMode="decimal" />
          </label>
          <p className="anomalia-calculo" aria-live="polite">
            <span>% de quebra</span>
            <strong>{pctValido === null ? '—' : `${pctValido.toLocaleString('pt-BR', { maximumFractionDigits: 2 })}%`}</strong>
            {quebraTolerada(pctValido) && <em className="anomalia-tolerado">tolerado (abaixo de 1%)</em>}
          </p>
          <label>
            <span>Valor faturado (R$)</span>
            <input {...campo('valor_faturado')} inputMode="decimal" />
          </label>
          <label>
            <span>Valor pedido (R$)</span>
            <input {...campo('valor_pedido')} inputMode="decimal" />
          </label>
          <label>
            <span>Valor aprovado (R$)</span>
            <input {...campo('valor_aprovado')} inputMode="decimal" />
          </label>
          <p className="anomalia-calculo" aria-live="polite">
            <span>Diferença (aprovado − pedido)</span>
            <strong>{diferenca === null ? '—' : fmtMoney(diferenca)}</strong>
          </p>
        </div>
      </fieldset>

      <fieldset className="card anomalia-bloco" disabled={ocupado}>
        <legend>Documentos e título</legend>
        <div className="anomalia-grade">
          <label>
            <span>CE</span>
            <input {...campo('ce')} />
          </label>
          <label>
            <span>RA</span>
            <input {...campo('ra')} />
          </label>
          <label>
            <span>AP</span>
            <input {...campo('ap')} />
          </label>
          <label>
            <span>Vencimento do título</span>
            <input type="date" {...campo('vencimento_titulo')} />
          </label>
        </div>
      </fieldset>

      <details className="card anom-entrega" open={atual !== null}>
        <summary>Entrega e observações</summary>
        <fieldset disabled={ocupado}>
        <div className="anomalia-grade">
          <label>
            <span>Planta</span>
            <input {...campo('planta')} />
          </label>
          <label>
            <span>Placa</span>
            <input {...campo('placa')} />
          </label>
          <label>
            <span>Motorista</span>
            <input {...campo('motorista')} />
          </label>
          <label>
            <span>Rota</span>
            <input {...campo('rota')} />
          </label>
        </div>
        <label className="anomalia-obs">
          <span>Observações</span>
          <textarea value={form.observacoes} onChange={(event) => mudar('observacoes', event.target.value)} rows={3} />
        </label>
        </fieldset>
      </details>

      {atual && <ArquivosDaEntrega key={`arquivos-${atual.id}`} id={atual.id} />}

      {atual && (
        <div ref={blocoCe} className="anom-bloco-ce">
          <CeAnomalia key={atual.id} anomalia={atual} onSalva={ceGravada} pendente={cePendente} />
        </div>
      )}

      <div className="emissor-acoes">
        <button type="submit" className={`btn${atual && proxima && !faltando.length ? ' ghost' : ''}`} disabled={ocupado}>
          {ocupado ? 'Gravando…' : atual ? 'Salvar alterações' : 'Criar anomalia'}
        </button>
        {atual && proxima && (
          <button type="button" className={`btn${faltando.length ? ' ghost' : ''}`} onClick={() => void avancar()} disabled={ocupado}>
            Avançar para {ROTULO_ETAPA[proxima]}
          </button>
        )}
        {atual && emAndamento(atual) && (
          <button type="button" className="btn ghost" onClick={() => setCancelando(true)} disabled={ocupado}>
            Cancelar anomalia
          </button>
        )}
        <button type="button" className="btn ghost" onClick={onVoltar}>
          {rotuloVoltar ?? 'Voltar para a lista'}
        </button>
      </div>

    </form>
    {cancelando && <CancelarDialogo onConfirmar={cancelar} onFechar={() => setCancelando(false)} />}
    </>
  );
}
